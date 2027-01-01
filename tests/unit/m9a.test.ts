/**
 * M9a: what the recordings of real machines can't cover (those are in neonos-scripts, -processes, -services and
 * -nano): a terminal that waits, unfinished commands, Ctrl+C, background jobs, services through saves, the
 * sandbox's practice machine, tips, and who has the commands of the last act.
 */
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { HIDEOUT_START, NULL_OPS } from '../../src/content/hideout/null-ops';
import { connectPractice, practiceImage } from '../../src/content/practice';
import { STATIONS } from '../../src/content/stations';
import { commandsIn } from '../../src/game/codex';
import { parseSave, serializeSave } from '../../src/game/save';
import { reactiveTip, stallTip } from '../../src/game/tutorial';
import { hasPage } from '../../src/sim/commands/manpages';
import { fixedClock, REGISTRY, Session, Shell, type RunResult } from '../../src/sim/index';
import { buildMachine } from '../../src/sim/image';

const ACT5 = [...REGISTRY.values()].filter((c) => c.act === 5).map((c) => c.name);
const text = (r: RunResult, stream?: 'out' | 'err') => r.events.filter((e) => !stream || e.stream === stream).map((e) => e.text).join('');

/** The sandbox as the game opens it, with a clock that only moves when told to. */
function sandbox() {
  const clock = fixedClock(HIDEOUT_START);
  const m = buildMachine(practiceImage(NULL_OPS), clock);
  connectPractice(m, clock);
  const shell = new Shell(new Session(m, 1000));
  const type = (line: string) => shell.move({ do: 'run', line });
  const answer = (t: string | null) => shell.move({ do: 'answer', text: t });
  const after = (s: number) => {
    clock.advance(s * 1000);
    return shell.move({ do: 'wake' });
  };
  /** A whole line without waiting for anything. */
  const run = (line: string) => {
    const r = shell.execute(line, { hurry: true });
    return { out: text(r, 'out'), err: text(r, 'err'), exit: r.exit };
  };
  return { clock, m, shell, type, answer, after, run };
}

describe('a terminal that waits', () => {
  it('sleep waits for its time, and says nothing until then', () => {
    const { type, after, shell } = sandbox();
    expect(type('sleep 2; echo up').waiting?.kind).toBe('sleep');
    expect(shell.busy).toBe(true);
    expect(after(1)).toMatchObject({ events: [], waiting: { kind: 'sleep' } });
    const r = after(1);
    expect(text(r)).toBe('up\n');
    expect(r.waiting).toBeUndefined();
    expect(shell.busy).toBe(false);
  });

  it('read asks, takes the answer, and Ctrl+D is the end of the input', () => {
    const { type, answer } = sandbox();
    const r = type('read -p "Name: " n; echo "[$n] $?"');
    expect(text(r)).toBe('Name: ');
    expect(r.waiting).toEqual({ kind: 'line' });
    expect(text(answer('ada'))).toBe('[ada] 0\n');
    type('read n; echo "[$n] $?"');
    expect(text(answer(null))).toBe('[] 1\n');
  });

  it('read -t gives up in time, -n is content with a few characters, -s says that nothing should be shown', () => {
    const { type, answer, after } = sandbox();
    expect(type('read -t 2 -p "Quick: " n; echo "[$n] $?"').waiting).toMatchObject({ kind: 'line', until: HIDEOUT_START + 2000 });
    expect(after(1).waiting?.kind).toBe('line');
    expect(text(after(1))).toBe('[] 142\n');
    type('read -t 2 n; echo "[$n] $?"');
    expect(text(answer('ada'))).toBe('[ada] 0\n');
    expect(type('read -n 1 k; echo "[$k]"').waiting).toEqual({ kind: 'line', max: 1 });
    expect(text(answer('y'))).toBe('[y]\n');
    expect(type('read -s k').waiting).toEqual({ kind: 'line', secret: true });
    answer('x');
    expect(text(type('read -t 0 k; echo $?'))).toBe('1\n');
    expect(text(type('read -t soon k; echo $?'))).toBe('bash: read: soon: invalid timeout specification\n1\n');
  });

  it('cat without a file reads the keyboard; grep and while read do too', () => {
    const { type, answer } = sandbox();
    type('cat > poem.txt');
    answer('one');
    answer('two');
    expect(answer(null).exit).toBe(0);
    expect(text(type('cat poem.txt'))).toBe('one\ntwo\n');
    type('grep o');
    expect(answer('tree').waiting?.kind).toBe('line');
    answer('two');
    expect(text(answer(null))).toContain('w');
    type('while read l; do echo "> $l"; done');
    expect(text(answer('x'))).toBe('> x\n');
    expect(answer(null).waiting).toBeUndefined();
  });

  it('a command goes on over several lines until it is complete', () => {
    const { type, shell } = sandbox();
    expect(type('for i in a b; do').more).toBe(true);
    expect(shell.unfinished).toBe(true);
    expect(type('  echo $i').more).toBe(true);
    const r = type('done');
    expect(r.more).toBeUndefined();
    expect(text(r)).toBe('a\nb\n');
    expect(shell.session.history.at(-1)).toBe('for i in a b; do echo $i; done');
    expect(type("echo 'one").more).toBe(true);
    expect(text(type("two'"))).toBe('one\ntwo\n');
    expect(type('echo a &&').more).toBe(true);
    expect(text(type('echo b'))).toBe('a\nb\n');
    expect(type('cat << END').more).toBe(true);
    expect(type('text').more).toBe(true);
    expect(text(type('END'))).toBe('text\n');
    expect(type('echo a \\').more).toBe(true);
    expect(text(type('b'))).toBe('a b\n');
  });

  it('Ctrl+C stops what runs, forgets what was begun, and leaves 130', () => {
    const { type, shell, after } = sandbox();
    type('for i in 1 2; do sleep 9; echo no; done; echo never');
    expect(shell.move({ do: 'stop' })).toMatchObject({ exit: 130 });
    expect(shell.session.lastExit).toBe(130);
    expect(after(20).events).toEqual([]);
    type('if true; then');
    shell.interrupt();
    expect(shell.unfinished).toBe(false);
    expect(text(type('echo ok'))).toBe('ok\n');
  });

  it('a loop that never ends lets the screen breathe, and keeps what it did when it is stopped', () => {
    const { type, shell, after } = sandbox();
    expect(type('i=0; while true; do i=$((i + 1)); done').waiting?.kind).toBe('tick');
    const before = Number(shell.session.env.get('i'));
    for (let k = 0; k < 5; k++) expect(after(0).waiting?.kind).toBe('tick');
    expect(Number(shell.session.env.get('i'))).toBeGreaterThan(before);
    shell.interrupt();
    expect(Number(text(type('echo $i')))).toBeGreaterThan(before);
  });

  it('without a prompt (checks, tests) a loop that never ends still ends', () => {
    const { shell } = sandbox();
    expect(shell.execute('while true; do true; done').waiting?.kind).toBe('tick');
  });

  it('leaving the terminal ends what runs in it', () => {
    const { type, shell } = sandbox();
    type('sleep 100');
    shell.hangUp();
    expect(shell.busy).toBe(false);
    expect(text(type('ps -C sleep -o pid,tty'))).not.toMatch(/tty1/);
  });

  it('works across machines: a question asked over ssh', () => {
    const { type, answer, shell } = sandbox();
    type('ssh board');
    expect(shell.hops).toBe(1);
    expect(text(type('read -p "? " x; echo "$x on $HOSTNAME"'))).toBe('? ');
    expect(text(answer('me'))).toBe('me on board\n');
    type('exit');
    expect(shell.hops).toBe(0);
  });

  it('kill -9 $$ ends the shell itself', () => {
    const { type } = sandbox();
    expect(type('kill $$').effects).toEqual([]); // a shell doesn't listen to TERM
    expect(type('kill -9 $$').effects).toContain('leave');
  });
});

describe('programs that fill the screen', () => {
  it('nano writes a script, and it runs', () => {
    const { type, shell, m } = sandbox();
    const r = type('nano new.sh');
    if (r.waiting?.kind !== 'screen') throw new Error('no screen');
    const { app } = r.waiting;
    app.resize(80, 20);
    const key = (k: string, ctrl = false) => app.key({ key: k, ctrl, alt: false, shift: false });
    for (const c of 'echo hi') key(c);
    expect(app.lines()[0]).toContain('new.sh *');
    expect(m.vfs.exists('/home/operator/new.sh')).toBe(false);
    key('o', true);
    key('Enter');
    expect(m.vfs.readFile('/home/operator/new.sh')).toBe('echo hi\n');
    key('x', true);
    expect(app.done).toBe(true);
    expect(shell.move({ do: 'wake' }).exit).toBe(0);
    expect(text(type('bash new.sh'))).toBe('hi\n');
  });

  it('top shows the busiest first, and q leaves', () => {
    const { type, shell } = sandbox();
    const r = type('top');
    if (r.waiting?.kind !== 'screen') throw new Error('no screen');
    const { app } = r.waiting;
    app.resize(100, 24);
    expect(app.lines()[7]).toMatch(/\bmoth\b/);
    expect(app.every).toBeGreaterThan(0);
    app.key({ key: 'q', ctrl: false, alt: false, shift: false });
    expect(shell.move({ do: 'wake' }).waiting).toBeUndefined();
  });
});

describe('background jobs', () => {
  it('print when they have something to say, and are announced as done at the next prompt', () => {
    const { type, shell, clock } = sandbox();
    expect(text(type('(sleep 1; echo behind) &'))).toMatch(/^\[1\] \d+\n$/);
    expect(shell.news()).toBeNull();
    expect(text(type('jobs'))).toMatch(/^\[1\]\+ {2}Running/);
    clock.advance(1500);
    expect(text(shell.news()!)).toBe('behind\n');
    expect(shell.news()).toBeNull();
    expect(text(shell.news(true)!)).toMatch(/^\[1\]\+ {2}Done/);
    expect(text(type('jobs'))).toBe('');
  });

  it('wait waits for them, kill %1 ends one', () => {
    const { type, after } = sandbox();
    type('sleep 3 &');
    expect(type('wait; echo all').waiting).toBeDefined();
    expect(text(after(4))).toContain('all\n');
    type('sleep 50 &');
    type('kill %1');
    expect(text(type('jobs'))).not.toMatch(/Running/);
  });
});

describe('the practice machine', () => {
  it('has a kettle that failed, and the reason is in the journal', () => {
    const { run } = sandbox();
    expect(run('systemctl is-failed kettle').out).toBe('failed\n');
    expect(run('sudo journalctl -u kettle').out).toMatch(/water=no/);
    expect(run('systemctl start kettle').err).toMatch(/Interactive authentication required/);
    run("echo 'water=yes' > practice/kettle.conf");
    run('sudo systemctl start kettle');
    expect(run('systemctl is-active kettle').out).toBe('active\n');
  });

  it('has a moth that comes back when it is killed, and stays away when its service is stopped', () => {
    const { run, clock, m } = sandbox();
    const pid = () => run('pgrep moth').out.trim();
    const first = pid();
    expect(run('pkill moth').err).toMatch(/Operation not permitted/);
    run('sudo pkill moth');
    expect(pid()).toBe('');
    clock.advance(2500);
    m.tick();
    expect(pid()).toMatch(/^\d+$/);
    expect(pid()).not.toBe(first);
    run('sudo systemctl stop moth');
    clock.advance(10_000);
    m.tick();
    expect(pid()).toBe('');
  });

  it('ps and top agree about who keeps the processor busy, and a service that sleeps is calm', () => {
    const { run } = sandbox();
    const cpu = (name: string) => Number(run(`ps -C ${name} -o %cpu=`).out);
    expect(cpu('moth')).toBeGreaterThan(80);
    expect(cpu('lanterns.sh')).toBeLessThan(1);
    expect(run('ps aux').out).toMatch(/\?\s+S\s+\S+\s+\S+ sleep 60/); // no terminal
  });

  it('its scripts work: a question, a number, a guessing game', () => {
    const { run, type, answer } = sandbox();
    run('cd practice');
    expect(run('./count.sh 2').out).toBe('1\n2\ndone\n');
    type('./hello.sh');
    expect(text(answer('Ada'))).toBe('Hello, Ada. You are on null-ops.\n');
    type('./guess.sh');
    let low = 1;
    let high = 20;
    for (let k = 0; k < 6; k++) {
      const g = Math.floor((low + high) / 2);
      const said = text(answer(String(g)));
      if (/^Yes/.test(said)) return;
      if (/^Higher/.test(said)) low = g + 1;
      else high = g - 1;
    }
    throw new Error('not guessed');
  });
});

describe('services and saves', () => {
  const HOST = 'x9-test-01';
  const image = { ...practiceImage(NULL_OPS), hostname: HOST };
  const withStation = (f: () => void) => {
    const all = STATIONS as Record<string, unknown>;
    all[HOST] = { image, title: 'test', banner: () => '' };
    try {
      f();
    } finally {
      delete all[HOST];
    }
  };
  const at = { x: 0, z: 0, yaw: 0 };

  it('a machine nobody touched is not saved', () => {
    withStation(() => {
      const g = GameSession.fresh();
      g.station(HOST);
      expect(Object.keys(g.toSave(at, []).machines)).toEqual(['null-ops']);
    });
  });

  it('what runs, what is enabled, what failed and the journal come back', () => {
    withStation(() => {
      let t = 0;
      const g = GameSession.fresh(() => t);
      g.runOn(HOST, 'sudo systemctl stop moth');
      g.runOn(HOST, 'sudo systemctl disable moth');
      g.runOn(HOST, 'sudo systemctl start kettle');
      t += 70_000;
      g.tick(600);
      const g2 = GameSession.fromSave(parseSave(serializeSave(g.toSave(at, []))), () => t);
      const ask = (s: GameSession, line: string) => text(s.runOn(HOST, line).result, 'out');
      for (const line of ['systemctl is-active moth lanterns kettle', 'systemctl is-enabled moth lanterns', 'pgrep -l lanterns', 'sudo journalctl -u kettle -u moth -u lanterns']) expect(ask(g2, line), line).toBe(ask(g, line));
      expect(ask(g2, 'systemctl is-active moth lanterns kettle')).toBe('inactive\nactive\nfailed\n');
      t += 60_000;
      g2.tick(600);
      expect(ask(g2, 'sudo journalctl -u lanterns').split('\n').length).toBeGreaterThan(ask(g, 'sudo journalctl -u lanterns --until "2089-11-05 02:15:00"').split('\n').length);
    });
  });

  it('a damaged one is refused, and an older save without any still loads', () => {
    withStation(() => {
      const g = GameSession.fresh();
      g.runOn(HOST, 'sudo systemctl stop moth');
      const save = JSON.parse(serializeSave(g.toSave(at, [])));
      save.machines[HOST].services = { enabled: 'all' };
      expect(() => GameSession.fromSave(parseSave(JSON.stringify(save)))).toThrow(/services/);
      delete save.machines[HOST].services;
      expect(text(GameSession.fromSave(parseSave(JSON.stringify(save))).runOn(HOST, 'systemctl is-active moth').result)).toBe('active\n');
    });
  });
});

describe('the game around a command that waits', () => {
  it('counts a command once, when it has ended well', () => {
    const g = GameSession.fresh(() => 0);
    expect(g.moveOn('null-ops', { do: 'run', line: 'for i in 1 2; do' }).result.more).toBe(true);
    g.moveOn('null-ops', { do: 'run', line: 'pwd; read x' });
    expect(g.moveOn('null-ops', { do: 'run', line: 'done' }).result.waiting?.kind).toBe('line');
    expect(g.uses.get('pwd')).toBeUndefined();
    g.moveOn('null-ops', { do: 'answer', text: 'a' });
    g.moveOn('null-ops', { do: 'answer', text: 'b' });
    expect(g.uses.get('pwd')).toBe(1);
    g.moveOn('null-ops', { do: 'run', line: 'ls; read x' });
    g.moveOn('null-ops', { do: 'stop' });
    expect(g.uses.get('ls')).toBeUndefined();
  });

  it('finds the commands inside a script typed at the prompt', () => {
    const known = new Set(REGISTRY.keys());
    expect(commandsIn('if grep -q x f; then echo a; else cat f; fi', known)).toEqual(['grep', 'echo', 'cat']);
    expect(commandsIn('for f in ls pwd; do\n  mv $f x\ndone', known)).toEqual(['mv']);
    expect(commandsIn('while ! sudo ls; do sleep 1; done', known)).toEqual(['sudo', 'ls', 'sleep']);
  });

  it('tips explain the new errors', () => {
    const { run } = sandbox();
    const tip = (line: string) => {
      const r = run(line);
      return reactiveTip({ line, exit: r.exit, stderr: r.err, permissions: true });
    };
    expect(tip('systemctl stop moth')).toMatch(/sudo/);
    expect(tip('systemctl status nothing')).toMatch(/No service has that name/);
    expect(tip('kill 99999')).toMatch(/ps aux/);
    expect(tip('kill 1')).toMatch(/someone else/);
    expect(tip('kill moth')).toMatch(/pgrep/);
    expect(tip('[ -f README.txt')).toMatch(/closing \]/);
    expect(tip('[-f README.txt ]')).toMatch(/space after/);
    expect(tip('[ $nope = x ]')).toMatch(/quotes/);
    expect(tip('[ a -lt 3 ]')).toMatch(/compare numbers/);
    expect(tip('if true; then echo a')).toMatch(/closing word/);
    expect(tip('for i in 1 2; echo $i; done')).toMatch(/can’t stand/);
    expect(tip('LS; pwd')).toMatch(/lower case/);
    run('echo "nosuch x" > a.sh');
    expect(tip('bash a.sh')).toMatch(/isn’t a command/);
  });
});

describe('no prompt, and why', () => {
  it('ECHO says what a beginner can do', () => {
    expect(stallTip('input', 'cat')).toMatch(/^Nothing is wrong: cat .*Ctrl\+C/);
    expect(stallTip('unfinished', "echo 'it")).toMatch(/a single quote.*missing '/);
    expect(stallTip('unfinished', 'echo "it\'s')).toMatch(/a double quote.*missing "/);
    expect(stallTip('unfinished', "echo it\\'s && ")).toMatch(/isn’t finished: the shell waits/);
    expect(stallTip('unfinished', 'if true; then')).toMatch(/Go on typing/);
  });
});

describe('who has the commands of the last act', () => {
  it('every one has a man page and a place in help', () => {
    expect(ACT5.length).toBeGreaterThan(30);
    for (const c of ACT5) expect(hasPage(c), c).toBe(true);
    const { shell } = sandbox();
    for (const c of ACT5) expect(shell.commandNames(), c).toContain(c);
  });

  it('no machine of the acts before lists them, or has their programs', () => {
    const g = GameSession.fresh();
    for (const host of ['null-ops', ...Object.keys(STATIONS).filter((h) => !h.startsWith('nx-'))]) { // nx-…: the last act's own (M9b)
      const { shell } = g.on(host);
      expect(shell.commandNames().filter((n) => ACT5.includes(n)), host).toEqual([]);
      for (const c of ['ps', 'top', 'nano', 'systemctl', 'journalctl', 'sleep']) expect(g.runOn(host, c).result.exit, `${host} ${c}`).toBe(127);
      expect(text(g.runOn(host, 'help').result), host).not.toMatch(/systemctl|journalctl|\bwait\b/);
    }
  });

  it('what belongs to the shell works everywhere, as in bash', () => {
    const g = GameSession.fresh();
    expect(text(g.runOn('null-ops', 'for i in 1 2; do echo $i; done').result)).toBe('1\n2\n');
    expect(text(g.runOn('null-ops', 'true && echo yes').result)).toBe('yes\n');
  });
});
