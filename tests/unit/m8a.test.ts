/**
 * M8a: the network beyond what the recordings of real machines cover (those are in
 * neonos-network.test.ts): sessions that move from machine to machine, connections that break,
 * routes at work, saving, Tab, tips, the sandbox's practice network, and who has the commands.
 */
import { describe, expect, it } from 'vitest';
import { buildMachine } from '../../src/sim/image';
import { fixedClock, REGISTRY, Session, Shell } from '../../src/sim/index';
import { NetStack } from '../../src/sim/network/network';
import { formatCidr, inNet, parseCidr, parseIp } from '../../src/sim/network/ipv4';
import { fingerprint, keyIn, playKey, privateKeyFile, sha256 } from '../../src/sim/network/keys';
import { hasPage } from '../../src/sim/commands/manpages';
import { connectPractice } from '../../src/content/practice';
import { NULL_OPS } from '../../src/content/hideout/null-ops';
import { STATIONS } from '../../src/content/stations';
import { reactiveTip } from '../../src/game/tutorial';

const ACT4 = ['hostname', 'ip', 'ping', 'ssh', 'scp', 'ssh-keygen'];
const sandbox = () => {
  const clock = fixedClock(Date.UTC(2089, 10, 6));
  const m = buildMachine(NULL_OPS, clock);
  const net = connectPractice(m, clock);
  m.installed = null;
  m.sudoers = [{ who: 'operator', as: ['ALL'], run: ['ALL'] }];
  const shell = new Shell(new Session(m, 1000));
  const run = (line: string) => {
    const r = shell.execute(line);
    const text = (s: string) => r.events.filter((e) => e.stream === s).map((e) => e.text).join('');
    return { out: text('out'), err: text('err'), exit: r.exit, effects: r.effects };
  };
  const host = (n: string) => net.hosts().find((h) => h.hostname === n)!;
  const at = () => { const p = shell.session.prompt(); return `${p.user}@${p.host}:${p.path}`; };
  return { m, net, shell, run, host, at };
};

describe('addresses', () => {
  it('reads and writes them', () => {
    expect(parseIp('10.8.0.10')).toBe(0x0a08000a);
    for (const bad of ['10.8.0', '10.8.0.256', '10.8.0.x', '', '1.2.3.4.5', '10.8.0.-1']) expect(parseIp(bad), bad).toBeNull();
    expect(formatCidr(parseCidr('255.255.255.255/32')!)).toBe('255.255.255.255/32');
    for (const bad of ['10.8.0.1/33', '10.8.0.1/', '10.8.0.1/24/1', '/24']) expect(parseCidr(bad), bad).toBeNull();
    expect(inNet(parseIp('10.8.255.1')!, parseCidr('10.8.0.0/16')!)).toBe(true);
    expect(inNet(parseIp('200.1.1.1')!, parseCidr('0.0.0.0/0')!)).toBe(true);
    expect(inNet(parseIp('10.9.0.1')!, parseCidr('10.8.0.0/16')!)).toBe(false);
  });
});

describe('play keys', () => {
  it('SHA-256 is SHA-256', () => {
    const hex = (s: string) => [...sha256(new TextEncoder().encode(s))].map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex('a'.repeat(119))).toBe('31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb');
  });
  it('a private key file says which public key it belongs to, and can’t be mistaken for a real one', () => {
    const k = `${playKey('x')} me@here`;
    expect(playKey('x')).toBe(playKey('x'));
    expect(playKey('x')).not.toBe(playKey('y'));
    expect(keyIn(privateKeyFile(k))).toEqual({ key: playKey('x'), comment: 'me@here', secret: true });
    expect(privateKeyFile(k)).not.toMatch(/OPENSSH|RSA/);
    expect(fingerprint(k)).toMatch(/^SHA256:[A-Za-z0-9+/]{43}$/);
  });
});

describe('moving between machines', () => {
  it('ssh moves the prompt, exit brings it back; each machine keeps its own files', () => {
    const { run, at, shell, host } = sandbox();
    const r = run('ssh board');
    expect(r).toMatchObject({ exit: 0, err: "Warning: Permanently added 'board' (ED25519) to the list of known hosts.\n" });
    expect(r.out).toMatch(/^board: the practice notice board/);
    expect([at(), shell.hops]).toEqual(['operator@board:~', 1]);
    expect(run('cd notices; ls').out).toMatch(/lost-cat\.txt +noodles\.txt/);
    run('echo hello > /home/operator/here.txt');
    expect(host('board').vfs.exists('/home/operator/here.txt')).toBe(true);
    expect(run('exit').out).toBe('logout\nConnection to board closed.\n');
    expect([at(), shell.hops]).toEqual(['operator@null-ops:~', 0]);
    expect(run('ls here.txt').exit).toBe(2);
  });
  it('goes several machines deep; history belongs to each session', () => {
    const { run, at, shell } = sandbox();
    run('ssh gate');
    expect(run('ssh board').exit).toBe(255); // gate has no key of its own
    expect(at()).toBe('operator@gate:~');
    expect(shell.session.history).toEqual(['ssh board']);
    run('exit');
    expect(shell.session.history).toEqual(['ssh gate']);
  });
  it('the rest of the line waits for you, with the session’s own exit status', () => {
    const { run, at } = sandbox();
    run('ssh -q board && echo fine || echo "came back with $?"; hostname');
    expect(at()).toBe('operator@board:~');
    expect(run('exit 3').out).toBe('logout\nConnection to board closed.\ncame back with 3\nnull-ops\n');
    run('ssh board; ssh gate');
    expect(run('exit').out).toMatch(/^gate:/m);
    expect(at()).toBe('operator@gate:~');
    expect(run('hostname; exit; hostname').out).toBe('gate\nlogout\nConnection to gate closed.\n');
    expect(at()).toBe('operator@null-ops:~');
  });
  it('exit at the terminal’s own prompt leaves it; wrong use keeps you there', () => {
    const { run } = sandbox();
    expect(run('exit').effects).toEqual(['leave']);
    expect(run('exit 1 2; echo never')).toMatchObject({ exit: 1, out: '', effects: [] });
    expect(run('exit | cat; echo still').out).toBe('still\n');
  });
  it('exit stops a script anywhere in a line', () => {
    const { run, m } = sandbox();
    m.vfs.writeFile('/home/operator/s.sh', 'echo a; exit 7; echo b\necho c\n');
    m.vfs.setAttrs('/home/operator/s.sh', { mode: 0o755 });
    expect(run('./s.sh; echo $?').out).toBe('a\n7\n');
  });
  it('needs a prompt to open a session: scripts and pipes are told so', () => {
    const { run, shell } = sandbox();
    expect(run('ssh board | cat').err).toMatch(/say what to run: ssh board COMMAND/);
    expect(run('sudo -u operator ssh board')).toMatchObject({ exit: 255 });
    expect(shell.hops).toBe(0);
  });
  it('a cut connection breaks on the next line, which is not run', () => {
    const { run, at, host } = sandbox();
    run('ssh board');
    host('gate').net!.setUp('eth1', false);
    const r = run('echo gone > /home/operator/x');
    expect(r).toMatchObject({ exit: 255, err: 'client_loop: send disconnect: Broken pipe\n' });
    expect(at()).toBe('operator@null-ops:~');
    expect(host('board').vfs.exists('/home/operator/x')).toBe(false);
    expect(run('ssh board').err).toMatch(/No route to host|Network is unreachable/);
  });
});

describe('the practice network', () => {
  it('shows one of each situation', () => {
    const { run } = sandbox();
    expect(run('ping -c 1 board').out).toMatch(/ttl=63 time=[34]\.\d\d ms[\s\S]* 0% packet loss/);
    expect(run('ping -c 1 kiosk').exit).toBe(0);
    expect(run('ssh kiosk').err).toBe('ssh: connect to host kiosk port 22: Connection refused\n');
    expect(run('ping -c 1 lantern').out).toMatch(/From null-ops \(10\.8\.0\.10\) icmp_seq=1 Destination Host Unreachable|From 10\.8\.0\.10 icmp_seq=1 Destination Host Unreachable/);
    expect(run('ping -c 1 yard-cam').out).toMatch(/From gate \(10\.8\.0\.1\) icmp_seq=1 Destination Net Unreachable/);
    expect(run('ip link set eth1 up').err).toMatch(/not permitted/);
    expect(run('sudo ip link set eth1 up; ping -c 1 yard-cam').out).toMatch(/ttl=64/);
    expect(run('ssh yard-cam ls').out).toBe('frame-001.txt\n');
    expect(run('ssh keeper@board').err).toMatch(/keeper@board: Permission denied \(publickey\)/);
    expect(run('scp -q board:logs/visits.log .; grep -c gate visits.log').out).toBe('2\n');
  });
  it('a packet needs a way back too', () => {
    const { run, host } = sandbox();
    host('board').net!.delRoute({ to: { ip: 0, len: 0 }, via: null, dev: null });
    expect(run('ping -c 2 -W 1 board').out).toMatch(/2 packets transmitted, 0 received, 100% packet loss/);
    expect(run('ssh board').err).toMatch(/Connection timed out/);
  });
  it('ping without -c stops by itself', () => {
    expect(sandbox().run('ping gate').out).toMatch(/icmp_seq=4[^\n]*\n\^C\n--- gate ping statistics ---\n4 packets/);
  });
  it('machines in a loop of routers don’t hang the game', () => {
    const { run, host, m } = sandbox();
    host('gate').net!.addRoute({ to: { ip: 0, len: 0 }, via: parseIp('10.8.0.10')!, dev: null, metric: 0 });
    Object.assign(m.net!, { forwarding: true });
    expect(run('ping -c 1 -W 1 99.1.1.1').out).toMatch(/100% packet loss/);
  });
  it('ssh commands inside each other come to an end', () => {
    const { run, host } = sandbox();
    host('board').vfs.writeFile('/home/operator/again.sh', './again.sh\n');
    host('board').vfs.setAttrs('/home/operator/again.sh', { mode: 0o755 });
    expect(run('ssh board ./again.sh').err).toMatch(/too many scripts/);
  });
});

describe('keeping the network in a save', () => {
  const spec = { interfaces: [{ name: 'eth0', mac: '02:00:00:00:00:01', segment: 's', addr: '10.1.0.2/24' }, { name: 'eth1', mac: '02:00:00:00:00:02', segment: 't', up: false }], routes: [{ to: 'default', via: '10.1.0.1', dev: 'eth0' }] };
  it('round-trips through JSON', () => {
    const a = new NetStack(spec);
    a.setUp('eth1', true);
    a.addAddr('eth1', parseCidr('10.2.0.2/16')!);
    a.delRoute({ to: { ip: 0, len: 0 }, via: null, dev: null });
    const b = new NetStack(spec);
    b.restore(JSON.parse(JSON.stringify(a.snapshot())));
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(b.lookup(parseIp('10.2.9.9')!)).toEqual(a.lookup(parseIp('10.2.9.9')!));
  });
  it('a damaged one is refused and changes nothing', () => {
    const a = new NetStack(spec);
    const before = JSON.stringify(a.snapshot());
    const good = a.snapshot();
    for (const bad of [null, {}, { ...good, routes: 3 }, { ...good, ifaces: [{ name: 'eth9', up: true, addrs: [] }] }, { ...good, ifaces: [{ name: 'eth0', up: true, addrs: ['10.1.0.999/24'] }] }, { ...good, routes: [{ to: 'x', via: null, dev: 'eth0', proto: 'boot', src: null, metric: 0 }] }]) {
      expect(() => a.restore(bad)).toThrow();
      expect(JSON.stringify(a.snapshot())).toBe(before);
    }
  });
});

describe('around the commands', () => {
  it('only the Network District\u2019s machines have them, and the towers\u2019 after them; exit works everywhere', () => {
    for (const image of [NULL_OPS, ...Object.values(STATIONS).map((s) => s.image)]) {
      const m = buildMachine(image, fixedClock(0));
      const names = new Shell(new Session(m, 1000)).commandNames();
      const district = Object.values(STATIONS).some((s) => s.image === image && s.net) || image.hostname.startsWith('nx-');
      for (const c of ACT4) expect(names.includes(c), `${image.hostname} ${c}`).toBe(district);
      expect(names).toContain('exit');
    }
  });
  it('each has a manual page and --help', () => {
    const { run } = sandbox();
    for (const c of [...ACT4, 'exit']) {
      expect(REGISTRY.has(c) && hasPage(c), c).toBe(true);
      if (c !== 'exit') expect(run(`${c} --help`), c).toMatchObject({ exit: 0, err: '' });
    }
  });
  it('without a network card they say so', () => {
    const m = buildMachine(NULL_OPS, fixedClock(0));
    m.installed = null;
    const shell = new Shell(new Session(m, 1000));
    m.vfs.writeFile('/etc/hosts', '10.0.0.1 x\n');
    for (const [l, e] of [['ip a', /no network card/], ['ping x', /no network card/], ['ssh x', /Network is unreachable/], ['hostname -I', /^$/]] as const) {
      expect(shell.execute(l).events.filter((x) => x.stream === 'err').map((x) => x.text).join(''), l).toMatch(e);
    }
  });
  it('Tab completes machine names', () => {
    const { shell } = sandbox();
    const tab = (l: string) => shell.complete(l, l.length).text;
    expect([tab('ssh bo'), tab('ping ga'), tab('ssh operator@ya'), tab('scp README.txt ki')]).toEqual(['board ', 'gate ', 'operator@yard-cam ', 'kiosk:']);
    expect(tab('scp READ')).toBe('README.txt ');
    expect(tab('cat bo')).toBe('bo');
  });
  it('ECHO explains the usual errors', () => {
    const { run, m } = sandbox();
    const tip = (line: string) => reactiveTip({ line, ...(({ exit, err }) => ({ exit, stderr: err }))(run(line)), permissions: true });
    expect(tip('ssh nowhere')).toMatch(/No machine has that name/);
    expect(tip('ssh kiosk')).toMatch(/nothing on it is listening/);
    expect(tip('ssh lantern')).toMatch(/Nobody answers/);
    expect(tip('ssh yard-cam')).toMatch(/ip route/);
    expect(tip('ip link set eth1 up')).toMatch(/root’s job/);
    expect(tip('ssh keeper@board')).toMatch(/no key of yours/);
    m.vfs.setAttrs('/home/operator/.ssh/id_ed25519', { mode: 0o644 });
    expect(tip('ssh board')).toMatch(/chmod 600/);
    expect(tip('ssh board')).not.toMatch(/ls -l shows the owner/);
  });
  it('/dev/null swallows what is sent to it', () => {
    const { run } = sandbox();
    expect(run('ls /nope 2>/dev/null; echo hi > /dev/null; cat < /dev/null; echo done')).toMatchObject({ out: 'done\n', err: '' });
  });
});
