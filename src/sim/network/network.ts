/**
 * The simulated network between NeonOS machines: cables ("segments"), interfaces, addresses and
 * routes. Everything is a lookup in this data. Nothing here can open a real connection: there is no
 * code path to one, and tests/unit/sim-isolation.test.ts keeps it that way.
 *
 * It follows Linux where players can see the difference (tools/fixtures/gen-network.mjs records
 * real machines): the longest matching route wins, a packet needs a way BACK as well as a way
 * there, and a router that knows no way says so.
 */
import type { Machine } from '../machine';
import { formatCidr, formatIp, inNet, networkOf, parseCidr, parseIp, type Cidr } from './ipv4';

export interface Iface {
  name: string;
  mac: string;
  /** The cable it is plugged into: interfaces on the same segment reach each other directly. */
  segment: string;
  up: boolean;
  /** Has it ever been up? (ip shows "noop" until then.) */
  used: boolean;
  addrs: Cidr[];
}

export interface Route {
  to: Cidr;
  via: number | null;
  dev: string;
  /** kernel: added by itself with an address; boot: added by a person or at start-up. */
  proto: 'kernel' | 'boot';
  src?: number;
  metric: number;
}

export interface IfaceSpec {
  name: string;
  mac: string;
  segment: string;
  /** "10.8.0.4/24" */
  addr?: string;
  up?: boolean;
}

export interface NetSpec {
  interfaces: IfaceSpec[];
  /** Routes set at start-up, e.g. { to: 'default', via: '10.8.0.1', dev: 'eth0' }. */
  routes?: { to: string; via?: string; dev: string }[];
  /** Passes other machines' packets on (a router). */
  forwarding?: boolean;
  /** Ports with a service listening; 22 is ssh. */
  ports?: number[];
}

/** What a save file keeps: only what a player can change. */
export interface NetSnapshot {
  ifaces: { name: string; up: boolean; used: boolean; addrs: string[] }[];
  routes: { to: string; via: string | null; dev: string; proto: 'kernel' | 'boot'; src: string | null; metric: number }[];
  /** Who has answered this machine, and when (ms). */
  heard?: [ip: string, at: number][];
}

export type NetError = 'exists' | 'no-such' | 'bad-gateway' | 'bad-prefix' | 'addr-exists' | 'addr-missing' | 'down';

export interface Hop {
  local: boolean;
  dev: string;
  via: number | null;
  src: number;
}

const DEFAULT: Cidr = { ip: 0, len: 0 };
export const LOOPBACK = parseIp('127.0.0.1')!;

/** One machine's side of the network: what `ip` shows and changes. */
export class NetStack {
  readonly ifaces: Iface[];
  routes: Route[] = [];
  readonly forwarding: boolean;
  readonly ports: ReadonlySet<number>;
  /** Addresses that have answered this machine, and when last (as a neighbour table remembers them). */
  readonly heard = new Map<number, number>();

  constructor(spec: NetSpec) {
    this.forwarding = spec.forwarding ?? false;
    this.ports = new Set(spec.ports ?? []);
    this.ifaces = spec.interfaces.map((i) => ({ name: i.name, mac: i.mac, segment: i.segment, up: false, used: false, addrs: i.addr ? [need(parseCidr(i.addr), i.addr)] : [] }));
    for (const i of spec.interfaces) if (i.up ?? true) this.setUp(i.name, true);
    for (const r of spec.routes ?? []) {
      const err = this.addRoute({ to: r.to === 'default' ? DEFAULT : need(parseCidr(r.to), r.to), via: r.via ? need(parseIp(r.via), r.via) : null, dev: r.dev, metric: 0 });
      if (err) throw new Error(`network: bad route ${r.to}: ${err}`);
    }
  }

  iface(name: string): Iface | undefined {
    return this.ifaces.find((i) => i.name === name);
  }

  /** Is this one of the machine's own addresses? */
  owns(ip: number): boolean {
    return ip >>> 24 === 127 || this.ifaces.some((i) => i.addrs.some((a) => a.ip === ip));
  }

  setUp(name: string, up: boolean): void {
    const i = this.iface(name)!;
    if (i.up === up) return;
    i.up = up;
    if (up) {
      i.used = true;
      for (const a of i.addrs) this.kernelRoute(i, a);
    } else {
      this.routes = this.routes.filter((r) => r.dev !== name);
    }
  }

  private kernelRoute(i: Iface, a: Cidr): void {
    if (a.len === 32 || this.secondary(i, a)) return;
    this.routes.push({ to: { ip: networkOf(a.ip, a.len), len: a.len }, via: null, dev: i.name, proto: 'kernel', src: a.ip, metric: 0 });
  }

  /** A second address in a network the interface is already in. */
  secondary(i: Iface, a: Cidr): boolean {
    const first = i.addrs.find((b) => b.len === a.len && inNet(b.ip, a));
    return first !== undefined && first.ip !== a.ip;
  }

  addAddr(name: string, a: Cidr): NetError | null {
    const i = this.iface(name)!;
    if (i.addrs.some((b) => b.ip === a.ip && b.len === a.len)) return 'addr-exists';
    i.addrs.push(a);
    if (i.up) this.kernelRoute(i, a);
    return null;
  }

  delAddr(name: string, a: Cidr): NetError | null {
    const i = this.iface(name)!;
    if (!i.addrs.some((b) => b.ip === a.ip && b.len === a.len)) return 'addr-missing';
    // as in Linux, a first address takes the others of its network with it
    const secondary = this.secondary(i, a);
    i.addrs = i.addrs.filter((b) => !(b.len === a.len && (b.ip === a.ip || (!secondary && inNet(b.ip, a)))));
    this.routes = this.routes.filter((r) => r.dev !== name || (i.addrs.length > 0 && r.src !== a.ip && (r.via === null || i.addrs.some((b) => inNet(r.via!, b)))));
    return null;
  }

  /** `dev` null: worked out from the gateway. */
  addRoute(r: { to: Cidr; via: number | null; dev: string | null; metric: number }, replace = false): NetError | null {
    if (networkOf(r.to.ip, r.to.len) !== r.to.ip) return 'bad-prefix';
    let dev = r.dev;
    if (r.via !== null) {
      const on = this.ifaces.find((i) => i.up && (dev === null || i.name === dev) && i.addrs.some((a) => a.len < 32 && inNet(r.via!, a)));
      if (!on) return 'bad-gateway';
      dev = on.name;
    }
    if (dev === null) return 'no-such';
    if (!this.iface(dev)!.up) return 'down';
    const same = (x: Route) => x.to.ip === r.to.ip && x.to.len === r.to.len && x.metric === r.metric;
    if (this.routes.some(same)) {
      if (!replace) return 'exists';
      this.routes = this.routes.filter((x) => !same(x));
    }
    this.routes.push({ to: r.to, via: r.via, dev, proto: 'boot', metric: r.metric });
    return null;
  }

  delRoute(r: { to: Cidr; via: number | null; dev: string | null }): NetError | null {
    const at = this.routes.findIndex((x) => x.to.ip === r.to.ip && x.to.len === r.to.len && (r.via === null || x.via === r.via) && (r.dev === null || x.dev === r.dev));
    if (at < 0) return 'no-such';
    this.routes.splice(at, 1);
    return null;
  }

  /** The table as `ip route` lists it. */
  sortedRoutes(): Route[] {
    return [...this.routes].sort((a, b) => a.to.ip - b.to.ip || a.to.len - b.to.len || a.metric - b.metric);
  }

  /** Which way a packet leaves; null: this machine knows no way there. */
  lookup(dst: number): Hop | null {
    if (this.owns(dst)) return { local: true, dev: 'lo', via: null, src: dst };
    const best = this.routes.filter((r) => inNet(dst, r.to)).sort((a, b) => b.to.len - a.to.len || a.metric - b.metric)[0];
    if (!best) return null;
    const addrs = this.iface(best.dev)!.addrs;
    const next = best.via ?? dst;
    const src = best.src ?? (addrs.find((a) => inNet(next, a)) ?? addrs[0])?.ip;
    return src === undefined ? null : { local: false, dev: best.dev, via: best.via, src };
  }

  snapshot(): NetSnapshot {
    return {
      ifaces: this.ifaces.map((i) => ({ name: i.name, up: i.up, used: i.used, addrs: i.addrs.map(formatCidr) })),
      routes: this.routes.map((r) => ({ to: formatCidr(r.to), via: r.via === null ? null : formatIp(r.via), dev: r.dev, proto: r.proto, src: r.src === undefined ? null : formatIp(r.src), metric: r.metric })),
      ...(this.heard.size ? { heard: [...this.heard].map(([ip, at]): [string, number] => [formatIp(ip), at]) } : {}),
    };
  }

  /** From a save. All or nothing: a damaged snapshot throws and changes nothing. */
  restore(s: unknown): void {
    const o = s as NetSnapshot;
    if (!Array.isArray(o?.ifaces) || !Array.isArray(o.routes)) throw new Error('bad network snapshot');
    const ifaces = o.ifaces.map((x) => {
      if (!this.iface(x.name) || typeof x.up !== 'boolean' || !Array.isArray(x.addrs)) throw new Error('bad network snapshot');
      return { name: x.name, up: x.up, used: x.used === true || x.up, addrs: x.addrs.map((a) => need(parseCidr(String(a)), a)) };
    });
    const routes = o.routes.map((r): Route => {
      if (!this.iface(r.dev) || (r.proto !== 'kernel' && r.proto !== 'boot') || !Number.isInteger(r.metric)) throw new Error('bad network snapshot');
      return {
        to: need(parseCidr(r.to), r.to), via: r.via === null ? null : need(parseIp(r.via), r.via), dev: r.dev, proto: r.proto, metric: r.metric,
        ...(r.src === null ? {} : { src: need(parseIp(r.src), r.src) }),
      };
    });
    const heard = (Array.isArray(o.heard) ? o.heard : []).map(([ip, at]): [number, number] => {
      if (typeof at !== 'number' || !Number.isFinite(at)) throw new Error('bad network snapshot');
      return [need(parseIp(String(ip)), ip), at];
    });
    this.heard.clear();
    for (const [ip, at] of heard) this.heard.set(ip, at);
    for (const x of ifaces) Object.assign(this.iface(x.name)!, x);
    this.routes = routes;
  }
}

function need<T>(v: T | null, what: string): T {
  if (v === null) throw new Error(`network: "${what}" is not an address`);
  return v;
}

/** What happened to one packet. */
export type Delivery =
  | { ok: true; machine: Machine; /** Time to live left on arrival. */ ttl: number; /** One way, ms. */ ms: number }
  /** no-route: the sender itself knows no way. net/host/ttl: `from` says why it stopped. silent: nobody answers. */
  | { ok: false; why: 'no-route' | 'net' | 'host' | 'ttl' | 'silent'; from?: number; local?: boolean };

export class Network {
  private readonly machines: Machine[] = [];

  /** `latency`: one-way milliseconds of each segment (default 0.2). */
  constructor(private readonly latency: Readonly<Record<string, number>> = {}) {}

  /** Plugs a machine in. */
  connect(m: Machine, spec: NetSpec): void {
    if (m.net) throw new Error(`network: ${m.hostname} is already connected`);
    m.net = new NetStack(spec);
    m.network = this;
    this.machines.push(m);
  }

  hosts(): readonly Machine[] {
    return this.machines;
  }

  /** Who answers for an address on a segment? */
  private neighbour(segment: string, ip: number, not: Machine): { machine: Machine; iface: Iface } | null {
    for (const machine of this.machines) {
      if (machine === not) continue;
      const iface = machine.net!.ifaces.find((i) => i.up && i.segment === segment);
      if (iface && machine.net!.owns(ip) && ip >>> 24 !== 127) return { machine, iface };
    }
    return null;
  }

  /** Carries one packet from machine to machine, one way. */
  send(from: Machine, dst: number, ttl = 64): Delivery {
    const src = from.net?.lookup(dst)?.src;
    if (src === undefined) return { ok: false, why: 'no-route' };
    let at = from;
    let ms = 0;
    let cameIn: number | undefined;
    for (let hops = 0; hops < 64; hops++) {
      const net = at.net!;
      if (net.owns(dst)) return { ok: true, machine: at, ttl, ms };
      if (at !== from) {
        // passing through a router
        if (!net.forwarding) return { ok: false, why: 'silent' };
        if (--ttl <= 0) return this.complain(at, src, 'ttl', cameIn);
      }
      const hop = net.lookup(dst);
      if (!hop) return this.complain(at, src, 'net', cameIn);
      const segment = net.iface(hop.dev)!.segment;
      const next = this.neighbour(segment, hop.via ?? dst, at);
      if (!next) return at === from ? { ok: false, why: 'host', from: hop.src, local: true } : this.complain(at, src, 'host', cameIn);
      ms += this.latency[segment] ?? 0.2;
      cameIn = next.iface.addrs[0]?.ip;
      at = next.machine;
    }
    return { ok: false, why: 'silent' };
  }

  /** A router's message about a lost packet has to find the way back too. */
  private complain(router: Machine, to: number, why: 'net' | 'host' | 'ttl', from: number | undefined): Delivery {
    return from !== undefined && this.send(router, to).ok ? { ok: false, why, from } : { ok: false, why: 'silent' };
  }

  /** There and back, as ping needs. `ttl` in the answer is what the reply arrives with. */
  roundTrip(from: Machine, dst: number, ttl = 64): Delivery {
    const there = this.send(from, dst, ttl);
    if (!there.ok) return there;
    const src = from.net!.lookup(dst)!.src;
    const back = there.machine === from ? there : this.send(there.machine, src);
    if (!back.ok || back.machine !== from) return { ok: false, why: 'silent' };
    if (there.machine !== from) from.net!.heard.set(dst, from.clock.now());
    return { ok: true, machine: there.machine, ttl: back.ttl, ms: there.ms + back.ms };
  }

  /** Opens a (simulated) connection to a port. */
  dial(from: Machine, dst: number, port: number): { machine: Machine } | { error: string } {
    const r = this.roundTrip(from, dst);
    if (r.ok) return r.machine.net!.ports.has(port) ? { machine: r.machine } : { error: 'Connection refused' };
    if (r.why === 'no-route' || r.why === 'net') return { error: 'Network is unreachable' };
    return { error: r.why === 'host' ? 'No route to host' : 'Connection timed out' };
  }
}
