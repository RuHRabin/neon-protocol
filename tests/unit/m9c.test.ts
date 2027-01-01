/**
 * M9c: the Mainframe's five operations and the end of the game, played through GameSession with real commands and real
 * keys in nano: the intended way, other correct ways, wrong attempts that must not count, what happens when the player
 * breaks what the mission needs (on the core that is root), saves made in the middle and saves from before these
 * operations existed. Then the world's reactions and the ending.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { WORLD_ACTIONS } from '../../src/app/mission-flow';
import { ACTS, ALL_MISSIONS, actOf } from '../../src/content/acts';
import { epilogue } from '../../src/content/epilogue';
import { describeMainframe, MF_INTERACTABLES } from '../../src/content/mainframe/interactables';
import { MF_LORE } from '../../src/content/mainframe/lore';
import { CORE_FILES, DOOR_SH, FAREWELL, MF_TERMINALS, ROWS_CONF, WAITING, WARDENS, WREN_HOME } from '../../src/content/mainframe/machines';
import { MAINFRAME_MISSIONS } from '../../src/content/mainframe/missions/index';
import { asksIn, isActive, isEnabled, isOver } from '../../src/content/mainframe/missions/story-files';
import { CORE_ANSWERS, CORE_DOOR, saidToWarden } from '../../src/content/mainframe/missions/not-any-more';
import { LETTER } from '../../src/content/mainframe/missions/reserved';
import { rankFor } from '../../src/game/missions/engine';
import { parseSave, SAVE_BUDGET_BYTES, serializeSave } from '../../src/game/save';
import { hush, HUSH_SECONDS, MORNING_EVENTS, morningState, quietRoom, REST, ROOMS } from '../../src/world/locations/mainframe/reactions';
import { boardRows, BOARD } from '../../src/world/locations/mainframe/signs';

const IDS = ['mainframe-01-escort', 'mainframe-02-comes-back', 'mainframe-03-reserved', 'mainframe-04-ask-them-in', 'mainframe-05-not-any-more'];
const FLAGS = ['eye-closed', 'tree-watered', 'row-seven', 'first-machine', 'wire-in', 'warden-quiet', 'core-open', 'came-in', 'tower-morning'];
const DIR = 'public/models/mainframe/';
const meta = JSON.parse(readFileSync(`${DIR}mainframe-meta.json`, 'utf8'));
const report = JSON.parse(readFileSync(`${DIR}mainframe-report.json`, 'utf8'));
/** One of the objective's last hints that is more than one line to type: what to do, and where. Every command must stand in the hint. */
type Step = string | { keys: string[]; file: string } | { flag: string };
const go = (n: number, key: string) => Array.from({ length: n }, () => key);
const LAST: Record<string, { host?: string; steps: Step[] }> = {
  setting: { host: 'nx-ops', steps: [{ file: ROWS_CONF, keys: [...go(8, 'ArrowDown'), 'End', ...go(3, 'Backspace'), ...'on', '^o', 'Enter', '^x'] }] },
  restart: { host: 'nx-ops', steps: ['sudo systemctl restart rows'] },
  letter: { host: 'nx-ops', steps: [`cat ${LETTER}`] },
  knock: { steps: [`${WREN_HOME}/wren.sh`, '<rabin'] },
  change: { steps: [{ file: `${WREN_HOME}/door.sh`, keys: [...go(7, 'ArrowDown'), '^k', ...'answer="come in, $name. it is raining."', 'Enter', '^o', 'Enter', '^x'] }] },
  wire: { steps: [{ flag: 'wire-in' }] },
  picker: { steps: ['ssh core', 'sudo systemctl disable --now restarts'] },
  warden: { steps: ['sudo systemctl disable --now warden'] },
  door: { steps: ['exit', `scp ${WREN_HOME}/door.sh core:/srv/wren/`] },
  wren: { steps: ['ssh core', 'sudo systemctl enable wren; sudo systemctl restart wren; journalctl -u wren -n 20'] },
  in: { steps: [{ flag: 'came-in' }] },
};

/** A player: types, waits as long as it takes, answers questions and presses keys in nano. */
class Player {
  t = 1_000_000;
  g = GameSession.fresh(() => this.t);
  say: string[] = [];

  /** Runs a line to its end. Lines beginning with "<" answer a question before it. */
  on(host: string, ...lines: string[]): string {
    let out = '';
    for (let i = 0; i < lines.length; i++) {
      this.wait(1);
      out = '';
      let m = this.g.moveOn(host, { do: 'run', line: lines[i]! });
      const note = () => {
        out += m.result.events.map((e) => e.text).join('');
        if (m.echo) this.say.push(m.echo);
      };
      note();
      for (let k = 0; k < 400 && m.result.waiting; k++) {
        const w = m.result.waiting;
        if (w.kind === 'line') {
          expect(lines[i + 1]?.[0], `${lines[i]} asks`).toBe('<');
          m = this.g.moveOn(host, { do: 'answer', text: lines[++i]!.slice(1) });
        } else if (w.kind === 'screen') m = this.g.moveOn(host, { do: 'stop' });
        else {
          this.wait(0.25);
          m = this.g.moveOn(host, { do: 'wake' });
        }
        note();
      }
      expect(m.result.waiting, lines[i]).toBeUndefined();
    }
    return out;
  }

  nano(host: string, file: string, keys: readonly string[]): void {
    this.wait(1);
    const w = this.g.moveOn(host, { do: 'run', line: `nano ${file}` }).result.waiting;
    if (w?.kind !== 'screen') throw new Error('nano did not open');
    for (const k of keys) w.app.key(/^\^./.test(k) ? { key: k[1]!, ctrl: true } : { key: k });
    const m = this.g.moveOn(host, { do: 'wake' });
    expect(m.result.waiting).toBeUndefined();
    if (m.echo) this.say.push(m.echo);
  }

  wait(seconds: number): void {
    this.t += seconds * 1000;
    this.g.tick(500);
  }

  /** What is in a file, as the game sees it. */
  file(host: string, path: string): string | null {
    const { vfs } = this.g.station(host).machine;
    return vfs.exists(path) ? vfs.readFile(path, undefined, { peek: true }) : null;
  }

  m(host: string) {
    return this.g.station(host).machine;
  }

  /** Does what the last hint of the objective says. */
  follow(id: string, objective: number): void {
    const def = this.g.def(id)!;
    const o = def.objectives[objective]!;
    const hint = o.hints[2];
    const known = LAST[o.id];
    if (!known) {
      expect(hint, `${id}/${o.id}`).toMatch(/^Type: {2}/);
      this.on(def.machine, hint.slice(7));
      return;
    }
    for (const s of known.steps) {
      if (typeof s === 'string') {
        if (!s.startsWith('<')) expect(hint, `${id}/${o.id}`).toContain(s);
      } else if ('file' in s) {
        expect(hint).toContain(`nano ${s.file}`);
        this.nano(known.host ?? def.machine, s.file, s.keys);
      } else {
        expect(Object.values(WORLD_ACTIONS)).toContain(s.flag);
        this.g.setFlag(s.flag);
      }
    }
    const lines = known.steps.filter((s): s is string => typeof s === 'string');
    if (lines.length) this.on(known.host ?? def.machine, ...lines);
  }

  solve(id: string, from = 0): void {
    const n = this.g.def(id)!.objectives.length;
    for (let i = from; i < n; i++) {
      this.follow(id, i);
      const p = this.g.missions.get(id)!;
      if (i < n - 1) expect(p.current, `${id}: objective ${i + 1}, ${this.g.def(id)!.objectives[i]!.id}`).toBe(i + 1);
    }
    expect(this.g.missions.get(id)!.status, id).toBe('complete');
  }

  save(): string {
    return serializeSave(this.g.toSave({ x: 0, z: -12, yaw: 0 }, ['door_mf_gate']));
  }

  reload(): void {
    this.g = GameSession.fromSave(parseSave(this.save()), () => this.t);
  }

  get cur(): number {
    return this.g.active()?.p.current ?? -1;
  }
}

/** The acts before are over; everything of this act before `id` was really played with the last hints; `id` has begun. */
function at(id: string): Player {
  const p = new Player();
  for (const a of [0, 1, 2, 3]) p.g.finishAct(a);
  for (const m of MAINFRAME_MISSIONS) {
    expect(p.g.nextAvailable()?.id).toBe(m.id);
    p.wait(1);
    p.g.start(m.id);
    if (m.id === id) break;
    p.solve(m.id);
  }
  return p;
}

describe('the Mainframe act', () => {
  it('five operations in order, each with cards, three hints and a reaction; ids unique', () => {
    expect(MAINFRAME_MISSIONS.map((m) => m.id)).toEqual(IDS);
    for (const m of MAINFRAME_MISSIONS) {
      expect(FLAGS).toContain(m.worldReaction);
      for (const o of m.objectives) {
        expect(m.teach[o.id], `${m.id}/${o.id}`).toBeTruthy();
        expect(o.hints).toHaveLength(3);
      }
      expect(Object.keys(m.teach)).toHaveLength(m.objectives.length);
    }
    expect(new Set(ALL_MISSIONS.map((m) => m.id)).size).toBe(25);
    expect(actOf(IDS[2]!).id).toBe('mainframe');
    expect(ACTS.at(-1)!.missions).toBe(MAINFRAME_MISSIONS);
  });
  it('following only the last hints plays the whole act, keys in nano included; the save stays small and reloads', () => {
    const p = at(IDS[4]!);
    p.solve(IDS[4]!);
    expect(p.say).toEqual([]);
    expect(p.g.nextAvailable()).toBeNull();
    for (const f of FLAGS) expect(p.g.world.has(f), f).toBe(true);
    expect(p.g.xp).toBe(MAINFRAME_MISSIONS.reduce((a, m) => a + m.xp.base + m.xp.bonus, 0));
    expect(Buffer.byteLength(p.save())).toBeLessThan(SAVE_BUDGET_BYTES);
    p.reload();
    expect(p.g.done().size).toBe(25);
    expect(isActive(p.m('nx-core'), 'wren')).toBe(true);
    expect(isOver(p.m('nx-core'), 'warden')).toBe(true);
    p.wait(120);
    expect(isOver(p.m('nx-core'), 'warden'), 'two minutes later').toBe(true);
    expect(p.on('nx-07', 'ssh core cat /etc/motd')).toMatch(/hello\. come in/);
  });
  it('no objective is done before the player does something, and putting a file back is not reading it', () => {
    for (const id of IDS) {
      const p = at(id);
      p.on(p.g.def(id)!.machine, 'pwd', 'ls -l');
      p.wait(300);
      p.on(p.g.def(id)!.machine, 'pwd');
      expect(p.cur, id).toBe(0);
    }
  });
  it('every operation can be saved, left and picked up again at every step', () => {
    for (const id of IDS) {
      const p = at(id);
      const n = p.g.def(id)!.objectives.length;
      for (let i = 0; i < n; i++) {
        p.reload();
        expect(p.cur, `${id}, step ${i + 1}`).toBe(i);
        // a new terminal is at home again, on its own machine
        if (['warden', 'wren'].includes(p.g.def(id)!.objectives[i]!.id)) p.on('nx-07', 'ssh core');
        if (p.g.def(id)!.objectives[i]!.id === 'door') p.on('nx-07', 'ssh core');
        p.follow(id, i);
      }
      expect(p.g.missions.get(id)!.status, id).toBe('complete');
    }
  });
  it('the highest rank can be reached now, and not before this act', () => {
    const best = (list: typeof ALL_MISSIONS) => list.reduce((a, m) => a + m.xp.base + m.xp.bonus, 0);
    expect(rankFor(best(ALL_MISSIONS)).title).toBe('Architect');
    expect(rankFor(best(ALL_MISSIONS)).next).toBeNull();
    expect(rankFor(best(ALL_MISSIONS) - best(MAINFRAME_MISSIONS)).title).not.toBe('Architect');
    // whoever gets to the end has it, with every hint used; nobody has it after the act's first operation
    expect(rankFor(ALL_MISSIONS.reduce((a, m) => a + m.xp.base, 0)).title).toBe('Architect');
    expect(rankFor(best(ALL_MISSIONS) - best(MAINFRAME_MISSIONS) + best(MAINFRAME_MISSIONS.slice(0, 1))).title).not.toBe('Architect');
  });
  it('nothing in the story is dated after its first night, 5 November 2089', () => {
    const text = JSON.stringify([MAINFRAME_MISSIONS, Object.values(MF_TERMINALS).map((t) => t.image.entries), MF_INTERACTABLES, MF_LORE, epilogue(null)]);
    expect(text).not.toMatch(/\b([6-9]|[12]\d|30) (Nov|November)\b|2089-11-(0[6-9]|[123])/);
  });
});

describe('1: The Escort', () => {
  const start = () => at(IDS[0]!);
  it('the escort is the busiest, belongs to you, and is deaf to a request', () => {
    const p = start();
    const rows = p.on('nx-front', 'ps aux').split('\n').slice(1).filter(Boolean).map((l) => l.split(/ +/));
    const top = rows.sort((a, b) => Number(b[2]) - Number(a[2]))[0]!;
    expect(top[0]).toBe('caretak+');
    expect(p.on('nx-front', `pgrep escort`).trim()).toBe(top[1]);
    p.on('nx-front', 'echo The Escort > busiest.txt');
    expect(p.cur).toBe(1);
    p.on('nx-front', `kill ${top[1]}`);
    expect(p.cur).toBe(2);
    expect(p.on('nx-front', 'pgrep escort').trim()).toBe(top[1]);
    expect(p.on('nx-front', 'journalctl -u escort')).toMatch(/asked to go\. declined/);
    p.on('nx-front', `kill -9 ${top[1]}`);
    expect(p.cur).toBe(3);
    p.wait(60);
    expect(p.on('nx-front', 'pgrep escort')).toBe(''); // nobody brings this one back
  });
  it('the wrong name, or a wrong signal, is no answer; going straight for 9 is allowed', () => {
    const p = start();
    p.on('nx-front', 'echo egg-timer > busiest.txt');
    expect(p.cur).toBe(0);
    p.on('nx-front', 'echo escort > busiest.txt', 'pkill turnstiles', 'kill -0 $(pgrep escort)', 'kill -STOP $(pgrep escort)');
    expect(p.cur).toBe(1);
    p.on('nx-front', 'kill -KILL $(pgrep escort)');
    expect(p.cur).toBe(3);
  });
  it('the report cannot be lost', () => {
    const p = start();
    p.on('nx-front', 'echo escort > busiest.txt', 'pkill -9 escort', 'rm -rf /srv/front/trail.txt', 'cat /srv/front/trail.txt');
    expect(p.g.done().has(IDS[0]!)).toBe(true);
  });
});

describe('2: It Comes Back', () => {
  const start = () => at(IDS[1]!);
  it('ended with a signal it is back a second later; one of the two orders alone is not enough', () => {
    const p = start();
    p.on('nx-ops', 'kill -9 $(pgrep coffee.sh)', 'sleep 2');
    expect(p.cur).toBe(1);
    expect(isActive(p.m('nx-ops'), 'coffee')).toBe(true);
    expect(p.on('nx-ops', 'systemctl status coffee')).toMatch(/coffee\.service;/);
    p.on('nx-ops', 'grep Restart /etc/systemd/system/coffee.service');
    expect(p.cur).toBe(2);
    p.on('nx-ops', 'sudo systemctl stop coffee');
    expect(p.cur).toBe(2);
    p.on('nx-ops', 'sudo systemctl start coffee', 'sudo systemctl disable coffee');
    expect(p.cur).toBe(2);
    p.on('nx-ops', 'sudo systemctl stop coffee.service');
    expect(p.cur).toBe(3);
    p.on('nx-ops', 'sudo systemctl start watering');
    expect(p.cur).toBe(3);
    p.on('nx-ops', 'sudo systemctl enable watering');
    expect(p.g.done().has(IDS[1]!)).toBe(true);
  });
  it('the watering refuses while the coffee machine runs, and says why', () => {
    const p = start();
    p.on('nx-ops', 'sudo systemctl enable --now watering');
    p.wait(1);
    expect(isActive(p.m('nx-ops'), 'watering')).toBe(false);
    expect(p.on('nx-ops', 'journalctl -u watering -n 3')).toMatch(/the coffee machine has all of it/);
  });
  it('without coffee.sh it goes on all the same: the program is put back', () => {
    const p = start();
    p.on('nx-ops', 'rm -f /srv/ops/coffee.sh /srv/ops/watering.sh');
    expect(p.say.join()).toMatch(/coffee\.sh/);
    p.solve(IDS[1]!);
  });
  it('only the four services nobody wanted are yours', () => {
    const p = start();
    for (const s of ['sshd', 'warden']) expect(p.on('nx-ops', `sudo systemctl stop ${s}`), s).toMatch(/not allowed/);
  });
});

describe('3: Reserved', () => {
  const start = () => at(IDS[2]!);
  it('WARDEN\u2019s warnings say where; other places and the caretaker\u2019s own notes do not count', () => {
    const p = start();
    expect(p.on('nx-core', 'journalctl -u warden -p warning')).toMatch(/found it\. it comes from the machine hall: row 7/);
    p.on('nx-core', 'echo the exchange > singer.txt', 'echo row 6 > singer.txt', 'journalctl -u warden > all.txt; rm all.txt');
    expect(p.cur).toBe(0);
    p.on('nx-core', 'echo "Row 7, in the machine hall" > singer.txt');
    expect(p.cur).toBe(1);
  });
  it('a setting nobody has read does nothing: change, then restart, in this order', () => {
    const p = start();
    p.on('nx-core', 'echo row 7 > singer.txt');
    p.on('nx-ops', 'sudo systemctl restart rows');
    expect(p.on('nx-ops', 'journalctl -u rows -n 1')).toMatch(/row7=off/);
    p.on('nx-ops', `echo row7=on >> ${ROWS_CONF}`);
    expect(p.cur).toBe(2);
    expect(p.file('nx-ops', LETTER)).toBeNull();
    p.on('nx-ops', 'sudo systemctl stop rows', 'sudo systemctl start rows');
    expect(p.cur).toBe(3);
    expect(p.file('nx-ops', LETTER)).toMatch(/you left my light on/);
    p.on('nx-ops', 'echo > /srv/ops/from-row-7.txt');
    expect(p.file('nx-ops', LETTER)).toMatch(/you left my light on/);
    expect(p.cur).toBe(3);
    p.on('nx-ops', `cat ${LETTER}`);
    expect(p.g.done().has(IDS[2]!)).toBe(true);
  });
  it('the settings cannot be lost, and nothing is put back behind the player\u2019s back', () => {
    const p = start();
    p.on('nx-core', 'echo row 7 > singer.txt');
    p.on('nx-ops', `rm ${ROWS_CONF}`);
    expect(p.file('nx-ops', ROWS_CONF)).toMatch(/row7=off/);
    p.on('nx-ops', `echo row7=on > ${ROWS_CONF}`, 'sudo systemctl restart rows');
    expect(p.cur).toBe(3);
    expect(p.file('nx-ops', ROWS_CONF)).toBe('row7=on\n');
  });
});

describe('4: Ask Them In', () => {
  const start = () => at(IDS[3]!);
  const door = (stranger: string) => DOOR_SH.replace(/answer="\$name: denied\.".*/, stranger);
  it('any way of asking everybody in counts; the script is run, not read', () => {
    for (const s of ['answer="come in, $name."', 'answer="hello stranger, mind the step"', "answer='you again'", 'answer="$name? sure."']) expect(asksIn(door(s)), s).toBe(true);
    expect(asksIn('#!/bin/bash\nwhile read name; do echo "welcome, $name"; done < waiting.txt > answers.txt\n')).toBe(true);
    expect(asksIn(door('answer="come in, $name."; sleep 2')), 'it may take its time').toBe(true);
  });
  it('a script that says no, does nothing, breaks or never ends does not', () => {
    for (const s of [DOOR_SH, door('answer="$name: Access DENIED"'), door('answer="no entry for $name"'), door(''), door('answer="come in'), door('while true; do sleep 1; done'), door('while true; do :; done'), door('exit 1'), door('read x'), '', 'hello\n', '#!/bin/bash\necho come in\n'])
      expect(asksIn(s), s).toBe(false);
    expect(asksIn(null)).toBe(false);
  });
  it('an empty name is not a guest; a changed script without the x is not enough', () => {
    const p = start();
    p.on('nx-07', 'cd wren', 'cat wren.sh');
    expect(p.on('nx-07', './wren.sh', '<the cat')).toMatch(/hello the cat/);
    expect(p.cur).toBe(2);
    p.on('nx-07', 'grep -v denied door.sh > x; cat x > door.sh; rm x');
    expect(p.cur, 'a missing line says nothing to anybody').toBe(2);
    p.on('nx-07', `echo '${door('answer="in you come, $name"')}' > door.sh`);
    expect(p.cur).toBe(3);
    p.on('nx-07', 'bash door.sh');
    expect(p.cur).toBe(3);
    p.on('nx-07', 'chmod u+x door.sh');
    expect(p.g.done().has(IDS[3]!)).toBe(true);
  });
  it('her files cannot be lost, but what the player writes is left alone', () => {
    const p = start();
    p.on('nx-07', 'rm -rf wren');
    expect(p.file('nx-07', `${WREN_HOME}/door.sh`)).toBe(DOOR_SH);
    p.on('nx-07', 'cd; echo juno > wren/waiting.txt; echo juno > wren/residents.txt');
    expect(p.file('nx-07', `${WREN_HOME}/waiting.txt`)).toBe('juno\n');
    p.solve(IDS[3]!);
    expect(p.file('nx-07', `${WREN_HOME}/answers.txt`)).toBe('hello juno. come in.\n');
  });
  it('a door finished before anybody asked for it counts as soon as it is its turn', () => {
    const p = new Player();
    for (const a of [0, 1, 2, 3]) p.g.finishAct(a);
    p.nano('nx-07', `${WREN_HOME}/door.sh`, LAST.change!.steps.flatMap((s) => (typeof s === 'object' && 'keys' in s ? s.keys : [])));
    for (const id of IDS.slice(0, 3)) {
      p.g.start(id);
      p.solve(id);
    }
    p.g.start(IDS[3]!);
    p.on('nx-07', 'cat wren/wren.sh', 'wren/wren.sh', '<me');
    expect(p.cur).toBe(3);
  });
});

describe('5: Not Any More', () => {
  const start = () => at(IDS[4]!);
  const inside = () => {
    const p = start();
    p.g.setFlag('wire-in');
    p.on('nx-07', 'ssh core');
    return p;
  };
  it('there is no way to the core without the wire', () => {
    const p = start();
    expect(p.on('nx-07', 'ssh core')).toMatch(/unreachable/);
    expect(p.on('nx-07', 'ip -br addr')).toMatch(/eth0 +DOWN/);
    p.g.setFlag('wire-in');
    expect(p.cur).toBe(1);
    expect(p.on('nx-07', 'ssh core whoami')).toMatch(/kestrel/);
    expect(p.on('nx-07', 'ssh core sudo whoami')).toMatch(/root/);
  });
  it('whatever one does to WARDEN, it is back after seconds, until restarts is gone', () => {
    const p = inside();
    expect(p.on('nx-07', 'sudo systemctl stop warden')).toMatch(/not any more\. i will be back in three seconds/);
    p.wait(5);
    expect(isActive(p.m('nx-core'), 'warden')).toBe(true);
    p.on('nx-07', 'sudo systemctl disable --now warden');
    p.wait(5);
    expect(isActive(p.m('nx-core'), 'warden'), 'disabled is not stopped').toBe(true);
    p.on('nx-07', 'sudo pkill -9 warden');
    p.wait(6);
    expect(isActive(p.m('nx-core'), 'warden')).toBe(true);
    p.on('nx-07', 'sudo pkill restarts');
    p.wait(6);
    expect(isActive(p.m('nx-core'), 'restarts'), 'it looks after itself').toBe(true);
    expect(p.cur).toBe(1);
  });
  it('without restarts it stops, and says five things first', () => {
    const p = inside();
    p.on('nx-07', 'sudo systemctl stop restarts');
    expect(p.cur, 'it would be back tomorrow').toBe(1);
    p.on('nx-07', 'sudo systemctl disable restarts');
    expect(p.cur).toBe(2);
    const said = p.on('nx-07', 'sudo systemctl stop warden');
    let from = 0;
    for (const l of FAREWELL) {
      const i = said.indexOf(l, from);
      expect(i, l).toBeGreaterThanOrEqual(from);
      from = i;
    }
    expect(said.match(/Broadcast message from warden@nx-core/g)).toHaveLength(FAREWELL.length);
    expect(p.cur).toBe(2);
    p.on('nx-07', 'sudo systemctl disable warden');
    expect(p.cur).toBe(3);
    expect(p.g.world.has('warden-quiet')).toBe(true);
    expect(p.on('nx-07', 'cat /srv/wren/waiting.txt')).toBe(`${[...WAITING, 'warden'].join('\n')}\n`);
    p.wait(600);
    expect(isOver(p.m('nx-core'), 'warden')).toBe(true);
  });
  it('Ctrl+C while it talks stops the waiting, not the stopping', () => {
    const p = inside();
    p.on('nx-07', 'sudo systemctl disable --now restarts');
    p.g.moveOn('nx-07', { do: 'run', line: 'sudo systemctl disable --now warden' });
    p.wait(3);
    p.g.moveOn('nx-07', { do: 'stop' });
    expect(p.cur).toBe(2);
    p.wait(15);
    p.on('nx-07', 'pwd');
    expect(p.cur).toBe(3);
    expect(p.file('nx-core', '/srv/wren/waiting.txt')).toMatch(/operator\nwarden\n$/);
  });
  it('the last line is the player\u2019s own: what the door says to WARDEN', () => {
    const p = start();
    p.on('nx-07', 'cd', `echo '${DOOR_SH.replace(/answer="\$name: denied\.".*/, 'answer="$name! there you are. tea?"')}' > wren/door.sh`);
    p.g.setFlag('wire-in');
    p.on('nx-07', 'ssh core', 'sudo systemctl disable --now restarts', 'sudo systemctl disable --now warden', 'exit');
    p.on('nx-07', 'scp wren/door.sh core:/srv/wren/');
    expect(p.cur).toBe(4);
    p.on('nx-07', 'ssh core', 'sudo systemctl enable --now wren');
    expect(p.cur).toBe(5);
    expect(saidToWarden(p.m('nx-core'))).toBe('warden! there you are. tea?');
    expect(JSON.stringify(epilogue(saidToWarden(p.m('nx-core'))))).toContain('warden! there you are. tea?');
    expect(p.on('nx-07', 'journalctl -u wren')).toMatch(/hello\. this is a big door\.[\s\S]*mira! there you are/);
  });
  it('her own unfinished door, or one that says no, is not let in; a door brought too early waits for WARDEN', () => {
    const p = start();
    p.on('nx-07', 'cd; cat wren/door.sh > mine.sh; chmod +x mine.sh', `echo '${DOOR_SH}' > wren/door.sh`);
    p.g.setFlag('wire-in');
    p.on('nx-07', 'scp mine.sh core:/srv/wren/door.sh', 'ssh core', 'sudo systemctl start wren');
    expect(p.file('nx-core', CORE_ANSWERS)).toMatch(/halloran/);
    p.on('nx-07', 'sudo systemctl disable --now restarts', 'sudo systemctl disable --now warden');
    expect(p.cur, 'the door is there already').toBe(4);
    p.on('nx-07', 'sudo systemctl enable wren');
    expect(p.cur, 'WARDEN has had no answer').toBe(4);
    p.on('nx-07', 'sudo systemctl restart wren');
    expect(p.cur).toBe(5);
  });
  it('root may break everything here, and the way out still leads to the end', () => {
    const p = inside();
    p.on('nx-07', 'sudo rm -rf /srv /etc/systemd /etc/hosts /home', 'cd /');
    expect(p.say.at(-1)).toMatch(/I kept a copy/);
    expect(p.say.at(-1)!.length).toBeLessThan(140);
    p.on('nx-07', 'sudo ip link set eth0 down');
    expect(p.say.at(-1)).toMatch(/wire/);
    p.on('nx-07', 'sudo chown -R root:root /home/kestrel /srv/wren; sudo chmod -R 777 /home/kestrel/.ssh; sudo chmod 000 /srv/wren/wren.sh');
    p.on('nx-07', 'exit', 'cd; rm -rf wren .ssh');
    expect(p.on('nx-07', 'ssh core whoami')).toMatch(/kestrel/);
    // their unit files are gone as well: then stopping them is enough
    p.on('nx-07', 'ssh core', 'sudo systemctl daemon-reload', 'sudo systemctl stop restarts');
    expect(p.cur).toBe(2);
    p.on('nx-07', 'sudo systemctl stop warden');
    expect(p.cur).toBe(3);
    for (let i = 3; i < 6; i++) p.follow(IDS[4]!, i);
    expect(p.g.done().has(IDS[4]!)).toBe(true);
  });
  it('a door that is spoiled on either side is mended', () => {
    const p = start();
    for (let i = 0; i < 3; i++) p.follow(IDS[4]!, i);
    p.on('nx-07', 'exit', 'echo nothing > wren/door.sh');
    expect(asksIn(p.file('nx-07', `${WREN_HOME}/door.sh`))).toBe(true);
    p.follow(IDS[4]!, 3);
    p.on('nx-07', 'ssh core', 'rm /srv/wren/door.sh', 'chmod -x /srv/wren/door.sh', 'sudo rm /srv/wren/waiting.txt');
    expect(asksIn(p.file('nx-core', CORE_DOOR))).toBe(true);
    p.on('nx-07', 'sudo systemctl enable --now wren');
    expect(p.cur).toBe(5);
  });
  it('afterwards what WARDEN was made of is at rest, and only WREN and the quiet parts are left', () => {
    const p = start();
    p.solve(IDS[4]!);
    const core = p.m('nx-core');
    for (const s of ['warden', 'restarts', ...WARDENS]) expect(isOver(core, s), s).toBe(true);
    expect(isActive(core, 'wren') && isEnabled(core, 'wren')).toBe(true);
    expect(p.file('nx-core', '/srv/warden/order-2.txt')).toMatch(/may go home/);
    expect(p.on('s9-kiosk', 'cat /srv/city/news.txt')).toMatch(/the curfew is over/);
  });
});

describe('a save from before these operations', () => {
  const old = () => {
    const p = new Player();
    p.g = GameSession.fromSave(parseSave(readFileSync('tests/unit/fixtures/save-m9b.json', 'utf8')), () => p.t);
    return p;
  };
  it('with every machine of the tower used, and some things broken, plays to the end', () => {
    const p = old();
    expect(p.g.nextAvailable()?.id).toBe(IDS[0]);
    expect(p.file('nx-front', '/home/caretaker/note.txt')).toBe('hi\n');
    for (const id of IDS) {
      p.wait(1);
      p.g.start(id);
      p.solve(id);
      p.reload();
    }
    expect(p.file('nx-07', `${WREN_HOME}/residents.txt`)).toMatch(/rabin/);
    for (const f of CORE_FILES) expect(p.m('nx-core').vfs.exists(f.path), f.path).toBe(true);
  });
});

describe('the world during the act', () => {
  const view = (flags: string[], active: { id: string; objective: number } | null = null) => ({ flags: new Set(flags), active, overrideWritten: true });
  afterEach(() => vi.restoreAllMocks());
  it('the wire and the core can be used only while they are the objective; later the core tells the ending again', () => {
    expect([WORLD_ACTIONS.mf_boxes, WORLD_ACTIONS.mf_heart]).toEqual(['wire-in', 'came-in']);
    expect(describeMainframe('mf_boxes', view([]))?.kind).not.toBe('action');
    expect(describeMainframe('mf_boxes', view([], { id: IDS[4]!, objective: 0 }))?.kind).toBe('action');
    expect(describeMainframe('mf_boxes', view(['wire-in'], { id: IDS[4]!, objective: 1 }))?.kind).not.toBe('action');
    expect(describeMainframe('mf_heart', view(['core-open'], { id: IDS[4]!, objective: 4 }))?.kind).not.toBe('action');
    expect(describeMainframe('mf_heart', view(['core-open'], { id: IDS[4]!, objective: 5 }))?.kind).toBe('action');
    expect(describeMainframe('mf_heart', view(FLAGS))).toMatchObject({ label: 'WREN', kind: 'action' });
  });
  it('the texts follow what happened, and every id still has one', () => {
    for (let n = 0; n <= FLAGS.length; n++)
      for (const id of Object.keys(MF_INTERACTABLES)) {
        const t = describeMainframe(id, view(FLAGS.slice(0, n)));
        expect(t?.label, id).toBeTruthy();
        expect(t?.text || t?.kind === 'action' || /door_|terminal/.test(id), id).toBeTruthy();
      }
    expect(describeMainframe('mf_coredoor', view(['warden-quiet']))?.kind).toBe('locked');
    expect(describeMainframe('mf_coredoor', view(['core-open']))?.kind).not.toBe('locked');
    expect(describeMainframe('mf_coffee', view(['tree-watered']))?.text).toMatch(/It’s off/);
    expect(describeMainframe('nd_lamp', view([]))).toBeNull();
  });
  it('the board on the wall says what the machines say, at every step', () => {
    const p = at(IDS[2]!);
    const check = (variant: string) => {
      for (const [unit, , state] of boardRows(variant)) {
        const host = ['coffee', 'watering', 'rows'].includes(unit) ? 'nx-ops' : 'nx-core';
        if (state === 'lost' || state === 'come in' || (variant === 'morning' && ['relay-14', 'lamps', 'eyes'].includes(unit))) continue;
        expect(isActive(p.m(host), unit), `${variant}: ${unit}`).toBe(state === 'running');
      }
    };
    expect(boardRows('')).toEqual(BOARD);
    check('water');
    p.solve(IDS[2]!);
    for (const id of IDS.slice(3)) {
      p.g.start(id);
      if (id === IDS[3]) p.solve(id);
    }
    for (let i = 0; i < 3; i++) p.follow(IDS[4]!, i);
    check('quiet');
    for (let i = 3; i < 6; i++) p.follow(IDS[4]!, i);
    check('morning');
  });
  it('the scene has the second light of four rooms, and everything the story adds', () => {
    for (const z of ['mf_lobby', 'mf_ops', 'mf_hall', 'mf_core']) expect(meta.lightmapVariants[`Static_${z}`]?.morning, z).toBeTruthy();
    expect(Object.keys(meta.lightmapVariants)).toHaveLength(4);
    expect(report.scale).toBe(1);
    const glb = readFileSync(`${DIR}mainframe.glb`);
    const names = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')).nodes.map((n: { name: string }) => n.name) as string[];
    for (const n of ['late_wire_a', 'late_led_07', 'late_row7_strip', 'late_umbrella_a', 'late_leaf_0', 'sign_first']) expect(names.some((x) => x.startsWith(n)), n).toBe(true);
  });
  it('the act\u2019s entries open in the codex one by one, and the last one with the last operation', () => {
    const open = (p: Player) => buildCodexData(p.g).lore.filter((e) => e.unlocked && MF_LORE.some((l) => l.id === e.id)).length;
    const p = at(IDS[3]!);
    expect(open(p)).toBe(3);
    p.solve(IDS[3]!);
    p.g.start(IDS[4]!);
    p.solve(IDS[4]!);
    expect(open(p)).toBe(6);
  });
});

describe('the light', () => {
  const zones = [...ROOMS.map(([z]) => z)];
  it('the hush begins with the full light and ends dim, and the morning begins where it ended', () => {
    for (const z of zones) {
      expect(quietRoom(z, 0)).toEqual({ level: 1, morning: false, cold: 0 });
      expect(quietRoom(z, 1).level).toBeCloseTo(REST, 5);
      const [a, b] = [quietRoom(z, 1), morningState(0).rooms[z]!];
      expect(b.level).toBeCloseTo(a.level, 5);
      expect([b.morning, b.cold]).toEqual([a.morning, a.cold]);
      expect(morningState(Infinity).rooms[z]).toEqual({ level: 1, morning: true, cold: 0 });
      expect(morningState(MORNING_EVENTS.at(-1)![1]).rooms[z]!.level).toBeCloseTo(1, 3);
    }
    expect(hush(0)).toBe(0);
    expect(hush(HUSH_SECONDS)).toBe(1);
    expect(morningState(Infinity).eye).toBe(1);
  });
  it('a room changes its bake only in the dark, and nothing flickers', () => {
    const states = [
      (e: number) => Object.fromEntries(zones.map((z) => [z, quietRoom(z, hush(e))])),
      (e: number) => morningState(e).rooms,
    ];
    for (const [k, state] of states.entries()) for (const z of zones) {
      let turns = 0;
      let dir = 0;
      let p = state(0)[z]!;
      for (let e = 0.01; e < 11; e += 0.01) {
        const s = state(e)[z]!;
        expect(Math.abs(s.level - p.level), `${k} ${z} ${e}`).toBeLessThan(0.025);
        if (s.morning !== p.morning) expect(s.level).toBeLessThan(0.13);
        const d = Math.sign(Math.round((s.level - p.level) * 1e6));
        if (d && d !== dir) {
          turns++;
          dir = d;
        }
        p = s;
      }
      expect(turns, `${k} ${z}`).toBeLessThanOrEqual(2); // down once, up once
    }
  });
  it('the eye opens with the eight notes, without a jump', () => {
    let p = morningState(0).eye;
    for (let e = 0.01; e < 8; e += 0.01) {
      const { eye } = morningState(e);
      expect(Math.abs(eye - p)).toBeLessThan(0.04);
      expect(eye).toBeLessThanOrEqual(1);
      p = eye;
    }
  });
});

describe('the ending', () => {
  it('has a card for everybody, and quotes the door even if nobody can read its answers', () => {
    const cards = epilogue(null);
    for (const n of ['Ilse', 'Kestrel', 'WREN', 'WARDEN', 'You']) expect(cards.some((c) => c.title === n), n).toBe(true);
    expect(cards.find((c) => c.title === 'WARDEN')!.quote).toBe('come in.');
    expect(epilogue('come in '.repeat(200)).find((c) => c.title === 'WARDEN')!.quote!.length).toBe(181);
    for (const c of cards) for (const l of c.lines) expect(l.length).toBeLessThan(330);
  });
});
