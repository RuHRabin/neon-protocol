/**
 * M7c: the Security Facility's five operations, played through GameSession with real commands: the
 * intended solution, other correct methods, wrong attempts that must not count, and what happens when
 * the player breaks what the mission needs (missions can't be failed). Then the world's reactions.
 */
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { WORLD_ACTIONS } from '../../src/app/mission-flow';
import { ACTS, ALL_MISSIONS, actOf } from '../../src/content/acts';
import { SECURITY_MISSIONS } from '../../src/content/security/missions/index';
import { BADGE, SHARED_NIGHT } from '../../src/content/security/missions/nobody';
import { CAMERAS, LETTER, ROUTE } from '../../src/content/security/missions/eyes-down';
import { DROP_NOTE, SEEN } from '../../src/content/security/missions/closed-folder';
import { ORDER, SLIP } from '../../src/content/security/missions/borrowed-rights';
import { DOOR, KEY_07, RING } from '../../src/content/security/missions/the-ring';
import { describeSecurity, SF_INTERACTABLES } from '../../src/content/security/interactables';
import { SF_LORE } from '../../src/content/security/lore';
import { RING_EVENTS, ringState } from '../../src/world/locations/security/reactions';
import { ensureFiles } from '../../src/game/missions/files';
import { reactiveTip } from '../../src/game/tutorial';
import { parseSave, serializeSave, SAVE_BUDGET_BYTES } from '../../src/game/save';

const IDS = ['security-01-nobody', 'security-02-eyes-down', 'security-03-closed-folder', 'security-04-borrowed-rights', 'security-05-the-ring'];
const FLAGS = ['badge-valid', 'cameras-down', 'wall-replay', 'cells-open', 'key-room-open', 'ring-taken', 'ring-ours'];

/** Everything before `id` really played with the last hints, and `id` started. */
function at(id: string) {
  let t = 1_000_000;
  const g = GameSession.fresh(() => t);
  g.finishAct(0);
  g.finishAct(1);
  const say: string[] = [];
  const run = (...lines: string[]) => {
    let out = '';
    for (const l of lines) {
      const a = g.active();
      if (!a) break;
      t += 1000;
      const r = g.runOn(a.def.machine, l);
      if (r.echo) say.push(r.echo);
      out = r.result.events.map((e) => e.text).join('');
    }
    return out;
  };
  const solve = (m: (typeof SECURITY_MISSIONS)[number]) => {
    for (const o of m.objectives) {
      const h = o.hints[2];
      if (h.startsWith('Type:  ')) run(h.slice(7));
      else g.setFlag('ring-taken');
    }
  };
  for (const m of SECURITY_MISSIONS) {
    expect(g.nextAvailable()?.id).toBe(m.id);
    t += 1000;
    g.start(m.id);
    if (m.id === id) break;
    solve(m);
    expect(g.missions.get(m.id)!.status, m.id).toBe('complete');
  }
  return { g, run, solve, say, cur: () => g.missions.get(id)!.current, done: () => g.missions.get(id)!.status === 'complete', vfs: () => g.station(g.def(id)!.machine).machine.vfs };
}

describe('the Security Facility act', () => {
  it('five operations in order, each with cards, three hints and a reaction; ids unique', () => {
    expect(SECURITY_MISSIONS.map((m) => m.id)).toEqual(IDS);
    for (const m of SECURITY_MISSIONS) {
      expect(m.worldReaction).toBeTruthy();
      expect(['s9-gate-01', 's9-watch-01']).toContain(m.machine);
      for (const o of m.objectives) {
        expect(m.teach[o.id], `${m.id}/${o.id}`).toBeTruthy();
        expect(o.hints).toHaveLength(3);
      }
      expect(Object.keys(m.teach)).toHaveLength(m.objectives.length);
    }
    expect(new Set(ALL_MISSIONS.map((m) => m.id)).size).toBe(ALL_MISSIONS.length);
    expect(actOf(IDS[2]!).id).toBe('security');
    expect(ACTS[2]!.missions).toBe(SECURITY_MISSIONS);
  });
  it('following only the last hints plays the whole act; the save stays small and reloads', () => {
    const { g, solve } = at(IDS[4]!);
    solve(SECURITY_MISSIONS[4]!);
    expect(g.nextAvailable()?.id).toBe('network-01-whos-there'); // Act 4 (M8c)
    for (const f of FLAGS) expect(g.world.has(f), f).toBe(true);
    expect(g.xp).toBe(SECURITY_MISSIONS.reduce((a, m) => a + m.xp.base + m.xp.bonus, 0));
    const text = serializeSave(g.toSave({ x: 0, z: -28, yaw: 0 }, []));
    expect(Buffer.byteLength(text)).toBeLessThan(SAVE_BUDGET_BYTES);
    const back = GameSession.fromSave(parseSave(text));
    expect(back.done().size).toBe(15);
    expect(back.runOn('s9-watch-01', `cat ${KEY_07}`).result.exit).toBe(0);
    expect(back.runOn('s9-watch-01', 'cat /etc/motd').result.events[0]!.text).toMatch(/SUPERVISED BY: nobody/);
  });
  it('a mission in progress survives a save, with the modes set so far', () => {
    const { g, run } = at(IDS[1]!);
    run('cat FROM-BELL.txt', 'chmod u+x cameras.sh');
    const back = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: -9, yaw: 0 }, []))));
    expect(back.active()?.def.id).toBe(IDS[1]);
    back.runOn('s9-gate-01', './cameras.sh');
    expect(back.active()?.p.current).toBe(2);
  });
  it('an M7b save, with both machines already used, can still play the act', () => {
    const old = GameSession.fresh();
    old.finishAct(0);
    old.finishAct(1);
    for (const h of ['s9-gate-01', 's9-watch-01']) old.runOn(h, 'ls -la');
    const g = GameSession.fromSave(parseSave(serializeSave(old.toSave({ x: 0, z: -9, yaw: 0 }, []))));
    for (const m of SECURITY_MISSIONS) {
      g.start(m.id);
      for (const o of m.objectives) {
        const h = o.hints[2];
        if (h.startsWith('Type:  ')) g.runOn(m.machine, h.slice(7));
        else g.setFlag('ring-taken');
      }
      expect(g.missions.get(m.id)!.status, m.id).toBe('complete');
    }
  });
  it('the codex credits the commands, and unlocks the act\u2019s story', () => {
    const { g, solve } = at(IDS[4]!);
    solve(SECURITY_MISSIONS[4]!);
    const c = buildCodexData(g);
    for (const [name, title] of [['id', 'Nobody in Particular'], ['chmod', 'Eyes Down'], ['chgrp', 'Eyes Down'], ['sudo', 'Borrowed Rights'], ['chown', 'Borrowed Rights']]) expect(c.commands.find((x) => x.name === name)?.learnedIn, name).toBe(title);
    for (const e of SF_LORE) if ('mission' in e.unlock) expect(c.lore.find((x) => x.id === e.id)?.unlocked, e.id).toBe(true);
    expect(c.record.missions.filter((m) => m.actId === 'security')).toHaveLength(5);
  });
  it('commands on the other machine do not count', () => {
    const { g, cur } = at(IDS[0]!);
    g.runOn('s9-watch-01', `id > ${BADGE}`);
    g.runOn('s9-watch-01', 'cat /etc/passwd');
    expect(cur()).toBe(0);
  });
});

describe('"Nobody in Particular"', () => {
  it('intended path: the rules, id, ls -l, the one shared log', () => {
    const { run, cur, done } = at(IDS[0]!);
    run('ls /srv/gate/desk', 'cat /srv/gate/desk/RULES');
    expect(cur()).toBe(1);
    run('whoami > badge.txt');
    expect(cur()).toBe(1); // a name alone is not a badge
    run('id > badge.txt');
    expect(cur()).toBe(2);
    const staff = run('ls -l /srv/gate/logbook').split('\n').filter((l) => / staff /.test(l));
    expect(staff).toHaveLength(1);
    expect(run('cat /srv/gate/logbook/night-01.txt')).toMatch(/Permission denied/);
    expect(cur()).toBe(2);
    run(`cat ${SHARED_NIGHT}`);
    expect(done()).toBe(true);
  });
  it('alternatives: typing the badge by hand, cat with a star, find -group', () => {
    const { run, cur, done } = at(IDS[0]!);
    run('cat /srv/gate/desk/*', 'echo "temp 1000 staff" > ~/badge.txt');
    expect(cur()).toBe(2);
    expect(run('find /srv/gate/logbook -group staff -type f').trim()).toBe(SHARED_NIGHT);
    run('cat /srv/gate/logbook/*');
    expect(done()).toBe(true);
  });
  it('nothing it needs can be deleted', () => {
    const { run, vfs } = at(IDS[0]!);
    run('rm -rf /srv/gate/logbook /srv/gate/desk');
    expect(vfs().exists(SHARED_NIGHT) && vfs().exists('/srv/gate/desk/RULES')).toBe(true);
  });
});

describe('"Eyes Down"', () => {
  it('intended path: a refusal, chmod u+x, run, 600, chgrp and 640', () => {
    const { run, cur, done } = at(IDS[1]!);
    run('cat FROM-BELL.txt');
    expect(run('./cameras.sh')).toMatch(/Permission denied/);
    run('chmod u+x cameras.sh');
    expect(cur()).toBe(1); // able to run is not run
    expect(run('./cameras.sh')).toMatch(/eyes down/);
    expect(cur()).toBe(2);
    run('chmod go-rwx route.txt');
    expect(cur()).toBe(3);
    run('chmod 640 to-bell.txt');
    expect(cur()).toBe(3); // the group is still temp
    run('chgrp staff to-bell.txt');
    expect(done()).toBe(true);
  });
  it('alternatives: bash modes in letters, 400, 660, chgrp first', () => {
    const { run, cur, done } = at(IDS[1]!);
    run('cat FROM-BELL.txt', 'chmod +x cameras.sh; ./cameras.sh', 'chmod u=r,go= route.txt');
    expect(cur()).toBe(3);
    run('chgrp staff to-bell.txt', 'chmod u=rw,g=r,o= to-bell.txt');
    expect(done()).toBe(true);
  });
  it('wrong modes do not count: 000, 644, 604', () => {
    const { run, cur } = at(IDS[1]!);
    run('cat FROM-BELL.txt', 'chmod u+x cameras.sh', './cameras.sh');
    for (const m of ['000', '644', '604', '640']) {
      run(`chmod ${m} route.txt`);
      expect(cur(), m).toBe(2);
    }
    run('chmod 600 route.txt', 'chgrp staff to-bell.txt', 'chmod 644 to-bell.txt');
    expect(cur()).toBe(3);
    run('chmod 600 to-bell.txt');
    expect(cur()).toBe(3);
  });
  it('deleting or emptying what it needs: ECHO puts it back, and keeps the modes', () => {
    const { run, cur, say, vfs, done } = at(IDS[1]!);
    run('rm *');
    expect(say.at(-1)).toMatch(/cameras\.sh.*I kept a copy/);
    run('cat FROM-BELL.txt', 'chmod 700 cameras.sh', 'echo oops > cameras.sh');
    expect(vfs().stat('/home/temp/cameras.sh').mode & 0o777).toBe(0o700);
    run(`rm ${CAMERAS}`, './cameras.sh');
    expect(cur()).toBe(2);
    run(`rm ${ROUTE}`, 'chmod 600 route.txt', `rm ${LETTER}`, 'echo hello bell > to-bell.txt', 'chgrp staff to-bell.txt', 'chmod 640 to-bell.txt');
    expect(done()).toBe(true);
  });
});

describe('"The Closed Folder"', () => {
  it('intended path: the note, a refused ls, the full path, cp, the mode of the copy', () => {
    const { run, cur, done } = at(IDS[2]!);
    run('ls /srv/drop', `cat ${DROP_NOTE}`);
    expect(run('ls /srv/ives')).toMatch(/Permission denied/);
    expect(run('ls -ld /srv/ives')).toMatch(/^drwx--x--x/);
    expect(run(`cat ${SEEN}`)).toMatch(/eight fingers/);
    expect(cur()).toBe(2);
    run(`cp ${SEEN} /srv/shared`);
    expect(run('ls -l /srv/shared/what-i-saw.txt')).toMatch(/^-rw-r--r-- 1 temp staff/); // the group came by itself
    expect(cur()).toBe(2);
    run('chmod o-r /srv/shared/what-i-saw.txt');
    expect(done()).toBe(true);
  });
  it('alternatives: cd into it, another name, cat with >', () => {
    const { run, cur, done } = at(IDS[2]!);
    run(`cat ${DROP_NOTE}`, 'cd /srv/ives', 'cat what-i-saw.txt');
    expect(cur()).toBe(2);
    run('cat what-i-saw.txt > /srv/shared/night.txt', 'chmod 640 /srv/shared/night.txt');
    expect(done()).toBe(true);
  });
  it('a copy at home, a copy for the owner only, or an extract does not count', () => {
    const { run, cur } = at(IDS[2]!);
    run(`cat ${DROP_NOTE} ${SEEN}`, `cp ${SEEN} ~`, 'chmod 640 ~/what-i-saw.txt', `grep 04 ${SEEN} > /srv/shared/part.txt`, 'chmod 640 /srv/shared/part.txt', `cp ${SEEN} /srv/shared`, 'chmod 600 /srv/shared/what-i-saw.txt');
    expect(cur()).toBe(2);
  });
  it('the notes of others cannot be removed from the drop folder', () => {
    const { run, vfs } = at(IDS[2]!);
    expect(run(`rm -f ${DROP_NOTE}`)).toMatch(/not permitted/);
    expect(vfs().exists(DROP_NOTE)).toBe(true);
  });
});

describe('"Borrowed Rights"', () => {
  it('intended path: refused, sudo -l, as halloran, then chown as root, then as yourself', () => {
    const { run, cur, done } = at(IDS[3]!);
    expect(run(`cat ${ORDER}`)).toMatch(/Permission denied/);
    expect(cur()).toBe(0);
    const l = run('sudo -l');
    expect(l).toMatch(/\(halloran\).*\/usr\/bin\/cat/);
    expect(l).toContain(`/usr/bin/chown temp ${SLIP}`);
    expect(run('sudo -u halloran ls /home/halloran')).toMatch(/the-order\.txt/);
    expect(run(`sudo -u halloran cat ${ORDER}`)).toMatch(/key 07/);
    expect(cur()).toBe(1);
    expect(run(`cat ${SLIP}`)).toMatch(/Permission denied/);
    expect(run(`chown temp ${SLIP}`)).toMatch(/not permitted/);
    run(`sudo chown temp ${SLIP}`);
    expect(cur()).toBe(2);
    expect(run(`cat ${SLIP}`)).toMatch(/junction 8/);
    expect(done()).toBe(true);
  });
  it('the rules cannot be stretched: other files, other owners, other commands, a way round with ..', () => {
    const { run, cur } = at(IDS[3]!);
    for (const l of ['sudo chown temp /etc/passwd', `sudo chown halloran ${SLIP}`, `sudo cat ${SLIP}`, 'sudo rm -r /srv', 'sudo chown temp /srv/evidence/../../etc/passwd', 'sudo -u warden cat /srv/evidence/cell-3.slip', 'sudo -u halloran chown temp /srv']) expect(run(l), l).toMatch(/not allowed/);
    expect(cur()).toBe(0);
  });
  it('a relative path is refused, and ECHO says why', () => {
    const { run } = at(IDS[3]!);
    run('cd /srv/evidence');
    const err = run('sudo chown temp cell-3.slip');
    expect(reactiveTip({ line: 'sudo chown temp cell-3.slip', exit: 1, stderr: err, permissions: true })).toMatch(/whole path/);
  });
  it('overwriting the slip before reading it does not lose it', () => {
    const { run, cur, say, done } = at(IDS[3]!);
    run(`sudo -u halloran cat ${ORDER}`, `sudo chown temp ${SLIP}`, `echo x > ${SLIP}`);
    expect(say.at(-1)).toMatch(/cell-3\.slip/);
    expect(cur()).toBe(2);
    expect(run(`cat ${SLIP}`)).toMatch(/junction 8/);
    expect(done()).toBe(true);
  });
});

describe('"The Ring"', () => {
  it('intended path: README, ls -l, o-w, chown, x, run, by hand', () => {
    const { g, run, cur, done } = at(IDS[4]!);
    run('cat /srv/keyroom/README');
    const keys = run(`ls -l ${RING}`).split('\n').filter((l) => l.includes('key-'));
    expect(keys).toHaveLength(12);
    expect(keys.filter((l) => /^-rw-rw-rw-/.test(l))).toHaveLength(3);
    expect(keys.filter((l) => / warden /.test(l))).toHaveLength(1);
    expect(run(`chmod o-w ${RING}/*`)).toMatch(/key-07.*not permitted/);
    expect(cur()).toBe(2); // the refusal on key 07 doesn't matter
    run(`sudo chown temp ${KEY_07}`);
    expect(cur()).toBe(3);
    expect(run(`cat ${KEY_07}`)).toMatch(/author of WARDEN/);
    g.setFlag('x');
    expect(g.world.has('key-room-open')).toBe(false);
    run('cd /srv/keyroom', './open.sh');
    expect(cur()).toBe(3);
    run('chmod +x open.sh', './open.sh');
    expect(g.world.has('key-room-open')).toBe(true);
    expect(cur()).toBe(4);
    g.setFlag('ring-taken');
    expect(done()).toBe(true);
  });
  it('alternatives: 640 on the three, find -perm; the door first', () => {
    const { run, cur } = at(IDS[4]!);
    run('cat /srv/keyroom/README', 'chmod u+x /srv/keyroom/open.sh', '/srv/keyroom/open.sh');
    expect(cur()).toBe(1); // the door waits for the ring
    expect(run(`find ${RING} -perm -o=w`).trim().split('\n')).toHaveLength(3);
    run(`chmod 640 ${RING}/key-03 ${RING}/key-08`);
    expect(cur()).toBe(1);
    run(`chmod 640 ${RING}/key-11`, `sudo chown temp ${KEY_07}`);
    expect(cur()).toBe(4);
  });
  it('the ring cannot be deleted, and the script and the door come back', () => {
    const { run, cur, say, vfs } = at(IDS[4]!);
    run('cat /srv/keyroom/README', `rm -rf ${RING}`);
    expect(vfs().readdir(RING)).toHaveLength(12);
    run(`chmod o-w ${RING}/*`, `sudo chown temp ${KEY_07}`, 'echo > /srv/keyroom/open.sh');
    expect(say.at(-1)).toMatch(/open\.sh/);
    run(`rm ${DOOR}`, 'chmod u+x /srv/keyroom/open.sh', '/srv/keyroom/open.sh');
    expect(cur()).toBe(4);
  });
});

describe('ensureFiles and groups', () => {
  it('gives a file its group; folders it makes on the way there stay sensible', () => {
    const m = GameSession.fresh().station('s9-gate-01').machine;
    ensureFiles(m, [{ path: '/srv/q', type: 'dir', group: 'staff', mode: 0o2775 }, { path: '/srv/q/a', type: 'file', owner: 'ives', group: 'staff', mode: 0o640, content: 'x' }]);
    expect(m.vfs.stat('/srv/q')).toMatchObject({ uid: 0, gid: 1100 });
    expect(m.vfs.stat('/srv/q/a')).toMatchObject({ uid: 1002, gid: 1100 });
  });
});

describe('the world during the act', () => {
  const view = (flags: string[], active: { id: string; objective: number } | null = null) => ({ flags: new Set(flags), active, overrideWritten: true });
  it('the ring can be taken only while it is the objective', () => {
    expect(WORLD_ACTIONS.sf_auth_console).toBe('ring-taken');
    expect(describeSecurity('sf_auth_console', view([]))?.kind).not.toBe('action');
    expect(describeSecurity('sf_auth_console', view(['key-room-open'], { id: IDS[4]!, objective: 3 }))?.kind).not.toBe('action');
    expect(describeSecurity('sf_auth_console', view(['key-room-open'], { id: IDS[4]!, objective: 4 }))?.kind).toBe('action');
    expect(describeSecurity('sf_auth_console', view(['ring-taken']))?.kind).not.toBe('action');
  });
  it('the texts follow what happened, and every id still has one', () => {
    expect(describeSecurity('sf_monitors', view(['wall-replay']))?.text).toMatch(/eight fingers/);
    expect(describeSecurity('sf_lift', view([]))?.text).toMatch(/LOCKED BY WARDEN/);
    expect(describeSecurity('sf_lift', view(['ring-ours']))?.kind).toBe('action'); // the Network District (M8b)
    expect(describeSecurity('sf_turnstile', view(['badge-valid']))?.text).toMatch(/Blue/);
    for (const id of Object.keys(SF_INTERACTABLES)) for (const f of [[], FLAGS]) expect(describeSecurity(id, view(f))?.label, id).toBeTruthy();
    expect(describeSecurity('dc_pump', view([]))).toBeNull();
  });
});

describe('the ring\u2019s timeline', () => {
  it('starts and ends steady; afterwards nothing is magenta and no alarm is left', () => {
    expect(ringState(-1)).toEqual({ warden: 1, ours: 0, alarm: 1, cove: 0, rooms: 1, calm: false });
    expect(ringState(Infinity)).toEqual({ warden: 0, ours: 1, alarm: 0, cove: 1, rooms: 1, calm: true });
    expect(ringState(RING_EVENTS.at(-1)![1])).toEqual(ringState(Infinity));
  });
  it('the bakes swap at the darkest moment, and nothing jumps or flickers', () => {
    expect(ringState(2.79).rooms).toBeCloseTo(0.3, 2);
    expect(ringState(2.8).rooms).toBeCloseTo(0.3, 2);
    let turns = 0;
    let dir = 0;
    for (let e = 0, p = ringState(0).rooms; e < 7; e += 0.01) {
      const s = ringState(e);
      expect(Math.abs(s.rooms - p)).toBeLessThan(0.02);
      expect(s.warden * s.ours).toBe(0);
      const d = Math.sign(s.rooms - p);
      if (d && d !== dir) {
        turns++;
        dir = d;
      }
      p = s.rooms;
    }
    expect(turns).toBe(2); // down once, up once
  });
});
