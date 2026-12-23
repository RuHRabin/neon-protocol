/**
 * The Network District act's tools: hostname, ip and ping, over the simulated network
 * (src/sim/network). Output matches iproute2 6.1, iputils 20240117 and hostname 3.23, checked against
 * real machines on a private network: tests/unit/fixtures/network.json.
 *
 * Deliberate differences (docs/COMMANDS.md): ping without -c stops after four packets, because a
 * NeonOS terminal can't be interrupted; replies arrive all at once, and their times are the
 * simulated network's; no IPv6.
 */
import type { CommandContext, CommandSpec } from './types';
import { helpText } from './manpages';
import { formatCidr, formatIp, parseCidr, parseIp, type Cidr } from '../network/ipv4';
import { nameOf, resolveHost } from '../network/hosts';
import type { Iface, NetError, NetStack, Route } from '../network/network';

const NO_CARD = 'this machine has no network card\n';

// ------------------------------------------------------------------------------ hostname

export const hostname: CommandSpec = {
  name: 'hostname',
  builtin: false,
  summary: 'show this machine’s name (or its addresses)',
  usage: 'hostname [-s | -f | -i | -I]',
  act: 4,
  run(ctx) {
    const m = ctx.sh.machine;
    let want = '';
    for (const a of ctx.argv.slice(1)) {
      if (a === '--help' || a === '-h') {
        ctx.out(helpText('hostname'));
        return 0;
      }
      if (!a.startsWith('-')) {
        ctx.err(ctx.sh.uid === 0 ? 'hostname: NeonOS machines keep their names: everything else in the city knows them by it\n' : 'hostname: you must be root to change the host name\n');
        return 1;
      }
      const c = a.replace(/^-+/, '');
      const long: Record<string, string> = { short: 's', fqdn: 'f', long: 'f', 'ip-address': 'i', 'all-ip-addresses': 'I' };
      const short = a.startsWith('--') ? long[c] : c;
      if (!short || !/^[sfiI]$/.test(short)) {
        ctx.err(a.startsWith('--') ? `hostname: unrecognized option '${a}'\n` : `hostname: invalid option -- '${c[0] ?? ''}'\n`);
        ctx.out(helpText('hostname'));
        return 255;
      }
      want = short;
    }
    if (want === 'I') {
      const all = (m.net?.ifaces ?? []).filter((i) => i.up).flatMap((i) => i.addrs.map((a) => `${formatIp(a.ip)} `));
      ctx.out(`${all.join('')}\n`);
    } else if (want === 'i' || want === 'f') {
      const r = resolveHost(m, m.hostname);
      if (!r) {
        ctx.err('hostname: Name or service not known\n');
        return 1;
      }
      ctx.out(`${want === 'i' ? formatIp(r.ip) : r.name}\n`);
    } else {
      ctx.out(`${want === 's' ? m.hostname.split('.')[0] : m.hostname}\n`);
    }
    return 0;
  },
};

// ------------------------------------------------------------------------------ ip

/** A complaint that ends the command. */
class Stop extends Error {
  constructor(readonly text: string, readonly exit: number) {
    super(text);
  }
}

const DENIED = new Stop('RTNETLINK answers: Operation not permitted\n', 2);
const NETLINK: Record<NetError, string> = {
  exists: 'RTNETLINK answers: File exists\n',
  'no-such': 'RTNETLINK answers: No such process\n',
  'bad-gateway': 'Error: Nexthop has invalid gateway.\n',
  'bad-prefix': 'Error: Invalid prefix for given prefix length.\n',
  'addr-exists': 'Error: ipv4: Address already assigned.\n',
  'addr-missing': 'Error: ipv4: Address not found.\n',
  down: 'Error: Device for nexthop is not up.\n',
};

/** ip takes any beginning of a word: a, addr, address. The first in the list that fits wins. */
const pick = (word: string, words: readonly string[]) => words.find((w) => w.startsWith(word));

const OBJECTS = ['address', 'route', 'rule', 'neighbour', 'neighbor', 'link', 'maddress', 'monitor', 'netns', 'tunnel', 'vrf', 'help'];

interface IpCtx {
  ctx: CommandContext;
  net: NetStack;
  brief: boolean;
  inet: boolean;
}

export const ip: CommandSpec = {
  name: 'ip',
  builtin: false,
  summary: 'show or change interfaces, addresses and routes',
  usage: 'ip [-br] { addr | link | route } [COMMAND]',
  act: 4,
  run(ctx) {
    const args = ctx.argv.slice(1);
    let brief = false;
    let inet = false;
    while (args[0]?.startsWith('-')) {
      const o = args.shift()!;
      if (/^--?br(i|ie|ief)?$/.test(o)) brief = true;
      else if (o === '-4') inet = true;
      else if (/^--?c(olor)?(=\w+)?$/.test(o)) continue;
      else if (/^--?h(elp)?$/.test(o)) {
        ctx.out(helpText('ip'));
        return 0;
      } else {
        ctx.err(`Option "${o}" is unknown, try "ip -help".\n`);
        return 255;
      }
    }
    const word = args.shift();
    const object = word === undefined ? 'help' : pick(word, OBJECTS);
    if (object === 'help') {
      ctx[word === undefined ? 'err' : 'out'](helpText('ip'));
      return word === undefined ? 255 : 0;
    }
    if (!object) {
      ctx.err(`Object "${word}" is unknown, try "ip help".\n`);
      return 1;
    }
    if (!['address', 'route', 'link'].includes(object)) {
      ctx.err(`ip: NeonOS doesn't simulate "ip ${object}"\n`);
      return 1;
    }
    if (!ctx.sh.machine.net) {
      ctx.err(`ip: ${NO_CARD}`);
      return 1;
    }
    const c: IpCtx = { ctx, net: ctx.sh.machine.net, brief, inet };
    try {
      if (object === 'address') ipAddr(c, args);
      else if (object === 'link') ipLink(c, args);
      else ipRoute(c, args);
      return 0;
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      ctx.err(e.text);
      return e.exit;
    }
  },
};

const badPrefix = (s: string) => new Stop(`Error: any valid prefix is expected rather than "${s}".\n`, 1);
const noDevice = (s: string) => new Stop(`Cannot find device "${s}"\n`, 1);
const incomplete = new Stop('Command line is not complete. Try option "help"\n', 255);

/** The interfaces a show command is about, lo included. */
function chosen({ net }: IpCtx, args: string[]): { lo: boolean; ifaces: Iface[] } {
  let up = false;
  let dev: string | null = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === 'up') up = true;
    else if (args[i] === 'dev') {
      const next = args[++i];
      if (next === undefined) throw incomplete;
      dev = next;
    } else dev = args[i]!;
  }
  if (dev !== null && dev !== 'lo' && !net.iface(dev)) throw new Stop(`Device "${dev}" does not exist.\n`, 1);
  return { lo: dev === null || dev === 'lo', ifaces: net.ifaces.filter((i) => (dev === null || i.name === dev) && (!up || i.up)) };
}

function showLinks(c: IpCtx, args: string[], addrs: boolean): void {
  const { lo, ifaces } = chosen(c, args);
  const mode = addrs ? '' : 'mode DEFAULT ';
  const LO: Cidr = { ip: parseIp('127.0.0.1')!, len: 8 };
  const all = [
    ...(lo ? [{ n: 1, name: 'lo', flags: 'LOOPBACK,UP,LOWER_UP', mtu: 65536, qdisc: 'noqueue', state: 'UNKNOWN', link: 'link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00', addrs: [{ a: LO, scope: 'host' }] }] : []),
    ...ifaces.map((i) => ({
      n: c.net.ifaces.indexOf(i) + 2, name: i.name, flags: `BROADCAST,MULTICAST${i.up ? ',UP,LOWER_UP' : ''}`, mtu: 1500,
      qdisc: i.used ? 'noqueue' : 'noop', state: i.up ? 'UP' : 'DOWN', link: `link/ether ${i.mac} brd ff:ff:ff:ff:ff:ff`,
      addrs: i.addrs.map((a) => ({ a, scope: c.net.secondary(i, a) ? 'global secondary' : 'global' })),
    })),
  ];
  for (const l of all) {
    if (c.brief) {
      const rest = addrs ? l.addrs.map((x) => `${formatCidr(x.a)} `).join('') : `${/ (\S+) brd/.exec(l.link)![1]} <${l.flags}> `;
      c.ctx.out(`${l.name.padEnd(16)} ${l.state.padEnd(14)} ${rest}\n`);
      continue;
    }
    c.ctx.out(`${l.n}: ${l.name}: <${l.flags}> mtu ${l.mtu} qdisc ${l.qdisc} state ${l.state} ${mode}group default qlen 1000\n`);
    if (!c.inet) c.ctx.out(`    ${l.link}\n`);
    if (addrs) for (const x of l.addrs) c.ctx.out(`    inet ${formatCidr(x.a)} scope ${x.scope} ${l.name}\n       valid_lft forever preferred_lft forever\n`);
  }
}

function rootOnly(c: IpCtx): void {
  if (c.ctx.sh.uid !== 0) throw DENIED;
}

function check(e: NetError | null): void {
  if (e) throw new Stop(NETLINK[e], 2);
}

function ipAddr(c: IpCtx, args: string[]): void {
  const cmd = args.shift() ?? 'show';
  const what = pick(cmd, ['add', 'delete', 'show', 'list', 'lst', 'help']);
  if (what === 'show' || what === 'list' || what === 'lst') return showLinks(c, args, true);
  if (what === 'help') return c.ctx.out(helpText('ip'));
  if (!what) throw new Stop(`Command "${cmd}" is unknown, try "ip address help".\n`, 255);
  let addr: Cidr | null = null;
  let dev: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === 'dev') {
      dev = args[++i];
      if (dev === undefined) throw incomplete;
    } else {
      addr = parseCidr(args[i]!);
      if (!addr) throw badPrefix(args[i]!);
    }
  }
  if (dev === undefined) throw new Stop('Not enough information: "dev" argument is required.\n', 1);
  if (dev === 'lo') throw new Stop('ip: NeonOS leaves lo as it is\n', 1);
  if (!c.net.iface(dev)) throw noDevice(dev);
  rootOnly(c);
  if (!addr) throw incomplete;
  check(what === 'add' ? c.net.addAddr(dev, addr) : c.net.delAddr(dev, addr));
}

function ipLink(c: IpCtx, args: string[]): void {
  const cmd = args.shift() ?? 'show';
  const what = pick(cmd, ['add', 'set', 'delete', 'show', 'list', 'lst', 'help']);
  if (what === 'show' || what === 'list' || what === 'lst') return showLinks(c, args, false);
  if (what === 'help') return c.ctx.out(helpText('ip'));
  if (!what) throw new Stop(`Command "${cmd}" is unknown, try "ip link help".\n`, 255);
  if (what !== 'set') throw new Stop(`ip: NeonOS can't ${what} interfaces, only set them up or down\n`, 1);
  let dev: string | undefined;
  let up: boolean | null = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === 'up' || a === 'down') up = a === 'up';
    else if (a === 'dev') {
      dev = args[++i];
      if (dev === undefined) throw incomplete;
    } else if (dev !== undefined) throw new Stop(`Error: either "dev" is duplicate, or "${a}" is a garbage.\n`, 255);
    else dev = a;
  }
  if (dev === undefined) throw new Stop('Not enough information: "dev" argument is required.\n', 255);
  if (dev === 'lo') throw new Stop('ip: NeonOS leaves lo as it is\n', 1);
  if (!c.net.iface(dev)) throw noDevice(dev);
  rootOnly(c);
  if (up !== null) c.net.setUp(dev, up);
}

function showRoute(r: Route, hideDev: boolean): string {
  const to = r.to.len === 0 ? 'default' : r.to.len === 32 ? formatIp(r.to.ip) : formatCidr(r.to);
  return [
    to,
    r.via === null ? '' : `via ${formatIp(r.via)}`,
    hideDev ? '' : `dev ${r.dev}`,
    r.proto === 'kernel' ? 'proto kernel' : '',
    r.via === null ? 'scope link' : '',
    r.src === undefined ? '' : `src ${formatIp(r.src)}`,
    r.metric ? `metric ${r.metric}` : '',
  ].filter(Boolean).join(' ') + ' \n';
}

function ipRoute(c: IpCtx, args: string[]): void {
  const cmd = args.shift() ?? 'show';
  const what = pick(cmd, ['list', 'show', 'lst', 'get', 'add', 'replace', 'delete', 'help']);
  if (!what) throw new Stop(`Command "${cmd}" is unknown, try "ip route help".\n`, 255);
  if (what === 'help') return c.ctx.out(helpText('ip'));
  const target = (s: string): Cidr => {
    const t = s === 'default' ? { ip: 0, len: 0 } : parseCidr(s);
    if (!t) throw badPrefix(s);
    return t;
  };

  if (what === 'get') {
    if (!args[0]) throw new Stop('need at least a destination address\n', 1);
    const dst = parseIp(args[0]);
    if (dst === null) throw badPrefix(args[0]);
    const hop = c.net.lookup(dst);
    if (!hop) throw new Stop('RTNETLINK answers: Network is unreachable\n', 2);
    c.ctx.out(`${hop.local ? 'local ' : ''}${formatIp(dst)} ${hop.via === null ? '' : `via ${formatIp(hop.via)} `}dev ${hop.dev} src ${formatIp(hop.src)} uid ${c.ctx.sh.uid} \n    cache ${hop.local ? '<local> ' : ''}\n`);
    return;
  }

  let to: Cidr | null = null;
  let via: number | null = null;
  let dev: string | null = null;
  let metric = 0;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === 'via' || a === 'dev' || a === 'metric') {
      const v = args[++i];
      if (v === undefined) throw incomplete;
      if (a === 'dev') dev = v;
      else if (a === 'metric') {
        if (!/^\d{1,9}$/.test(v)) throw new Stop(`Error: argument "${v}" is wrong: "metric" value is invalid\n\n`, 255);
        metric = Number(v);
      } else {
        via = parseIp(v);
        if (via === null) throw new Stop(`Error: any valid address is expected rather than "${v}".\n`, 1);
      }
    } else if (a !== 'to') to = target(a);
  }
  if (what === 'show' || what === 'list' || what === 'lst') {
    if (dev !== null && dev !== 'lo' && !c.net.iface(dev)) throw noDevice(dev);
    for (const r of c.net.sortedRoutes()) {
      if ((dev === null || r.dev === dev) && (to === null || (r.to.ip === to.ip && r.to.len === to.len)) && (via === null || r.via === via)) c.ctx.out(showRoute(r, dev !== null));
    }
    return;
  }
  if (to === null) throw new Stop(`Usage: ip route ${what} { default | NETWORK/LENGTH } via GATEWAY [dev INTERFACE]\n`, 255);
  if (dev !== null && !c.net.iface(dev)) throw noDevice(dev);
  rootOnly(c);
  check(what === 'delete' ? c.net.delRoute({ to, via, dev }) : c.net.addRoute({ to, via, dev, metric }, what === 'replace'));
}

// ------------------------------------------------------------------------------ ping

/** Packets sent when no -c says how many. */
const UNTIL_STOPPED = 4;
const MAX_COUNT = 100;
/** Seconds before Linux gives up looking for a machine on its own cable. */
const ARP_WAIT = 3;

export const ping: CommandSpec = {
  name: 'ping',
  builtin: false,
  summary: 'ask another machine if it is there',
  usage: 'ping [OPTION]... DESTINATION',
  act: 4,
  run(ctx) {
    const usage = (why: string, exit = 2) => {
      ctx.err(`ping: ${why}\n`);
      if (exit === 2) ctx.err(`\nUsage\n  ping [-c COUNT] [-i SECONDS] [-W SECONDS] [-t TTL] [-s SIZE] [-nq] DESTINATION\n\nFor more, type: man ping\n`);
      return exit;
    };
    const num: Record<string, number | undefined> = {};
    const flags = new Set<string>();
    const names: string[] = [];
    const args = ctx.argv.slice(1);
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      if (a === '--help' || a === '-h') {
        ctx.out(helpText('ping'));
        return 0;
      }
      if (!a.startsWith('-') || a === '-') {
        names.push(a);
        continue;
      }
      for (let j = 1; j < a.length; j++) {
        const o = a[j]!;
        if ('nq4'.includes(o)) flags.add(o);
        else if ('ciWts'.includes(o)) {
          const v = j + 1 < a.length ? a.slice(j + 1) : args[++i];
          if (v === undefined) return usage(`option requires an argument -- '${o}'`);
          const [lo, hi, max] = o === 'c' ? [1, Infinity, '9223372036854775807'] : o === 't' ? [0, 255, '255'] : o === 's' ? [0, 127992, '127992'] : [0, 2147483, '2147483'];
          const x = Number(v);
          if (!(o === 'i' || o === 'W' ? /^\d*\.?\d+$/ : /^\d+$/).test(v)) return usage(`invalid argument: '${v}'`, 1);
          if (x < (lo as number) || x > (hi as number)) return usage(`invalid argument: '${v}': out of range: ${lo} <= value <= ${max}`, 1);
          num[o] = x;
          break;
        } else if ('aAbBCdDfLOrRUv6eFIlmMpPQSTw'.includes(o)) return usage(`NeonOS doesn't simulate -${o}`, 1);
        else return usage(`invalid option -- '${o}'`);
      }
    }
    if (names.length === 0) return usage('usage error: Destination address required', 1);
    if (names.length > 1) return usage('one machine at a time', 1);
    const m = ctx.sh.machine;
    if (!m.net || !m.network) return usage(NO_CARD.trimEnd(), 2);
    const dst = resolveHost(m, names[0]!);
    if (!dst) {
      ctx.err(`ping: ${names[0]}: Name or service not known\n`);
      return 2;
    }
    if (!m.net.lookup(dst.ip)) {
      ctx.err('ping: connect: Network is unreachable\n');
      return 2;
    }
    const size = num.s ?? 56;
    const interval = num.i ?? 1;
    const addr = formatIp(dst.ip);
    ctx.out(`PING ${dst.name} (${addr}) ${size}(${size + 28}) bytes of data.\n`);
    if (interval < 0.002 && ctx.sh.uid !== 0) {
      ctx.err('ping: cannot flood, minimal interval for user must be >= 2 ms, use -i 0.002 (or higher)\n');
      return 2;
    }
    const count = Math.min(num.c ?? UNTIL_STOPPED, MAX_COUNT);
    const quiet = flags.has('q');
    /** "far (10.20.0.7)", or only the address when it was typed as one or names are off. */
    const who = (ip: number) => {
      const name = dst.numeric || flags.has('n') ? null : ip === dst.ip ? dst.name : nameOf(m, ip);
      return name ? `${name} (${formatIp(ip)})` : formatIp(ip);
    };
    const rtts: number[] = [];
    let errors = 0;
    let pipe = 0;
    const end = (count - 1) * interval + (num.W ?? 10);
    for (let i = 0; i < count; i++) {
      const r = m.network.roundTrip(m, dst.ip, num.t || 64);
      if (r.ok) {
        const us = microseconds(r.ms, dst.ip, i);
        rtts.push(us);
        if (!quiet) ctx.out(`${size + 8} bytes from ${who(dst.ip)}: icmp_seq=${i + 1} ttl=${r.ttl} time=${shownTime(us)} ms\n`);
        continue;
      }
      if (r.why === 'silent' || r.why === 'no-route') continue;
      if (r.local) {
        // the machine asks its own cable first, and only says so when nobody has answered for a while
        if ((Math.floor((i * interval) / ARP_WAIT) + 1) * ARP_WAIT >= end) continue;
        pipe = Math.min(count, Math.ceil(ARP_WAIT / interval));
      }
      errors++;
      const why = r.why === 'ttl' ? 'Time to live exceeded' : r.why === 'host' ? 'Destination Host Unreachable' : 'Destination Net Unreachable';
      if (!quiet) ctx.out(`From ${who(r.from!)} icmp_seq=${i + 1} ${why}\n`);
    }
    if (num.c === undefined) ctx.out('^C');
    const lost = Math.round(((count - rtts.length) / count) * 100000) / 1000;
    const time = count === 1 ? 0 : Math.round((count - 1) * interval * 1000 + rtts.length + 3);
    ctx.out(`\n--- ${dst.name} ping statistics ---\n${count} packets transmitted, ${rtts.length} received, ${errors ? `+${errors} errors, ` : ''}${lost}% packet loss, time ${time}ms\n`);
    if (rtts.length) {
      const avg = rtts.reduce((a, b) => a + b, 0) / rtts.length;
      const mdev = Math.sqrt(Math.max(0, rtts.reduce((a, b) => a + b * b, 0) / rtts.length - avg * avg));
      ctx.out(`rtt min/avg/max/mdev = ${[Math.min(...rtts), avg, Math.max(...rtts), mdev].map((x) => (x / 1000).toFixed(3)).join('/')} ms\n`);
    } else ctx.out(pipe > 1 ? `pipe ${pipe}\n` : '\n');
    return rtts.length ? 0 : 1;
  },
};

/** A believable time: the way's own length plus a little, always the same for the same packet. */
function microseconds(ms: number, ip: number, seq: number): number {
  const wobble = (Math.imul(ip ^ (seq * 2654435761), 1597334677) >>> 16) / 65536;
  return Math.max(1, Math.round(ms === 0 ? 24 + wobble * 30 : ms * 1000 * (1 + wobble * 0.18)));
}

/** iputils shows about three digits, whatever the size. */
function shownTime(us: number): string {
  if (us >= 100000) return String(Math.floor(us / 1000));
  return (us / 1000).toFixed(us >= 10000 ? 1 : us >= 1000 ? 2 : 3);
}

