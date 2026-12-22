/**
 * M6c: the Data Center's five operations, played through GameSession with real commands. For each:
 * the intended solution, other correct methods, wrong attempts that must not count, and what happens
 * when the player deletes or moves what the mission needs (missions can't be failed).
 */
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { WORLD_ACTIONS } from '../../src/app/mission-flow';
import { ACTS, ALL_MISSIONS, actOf } from '../../src/content/acts';
import { DATACENTER_MISSIONS } from '../../src/content/datacenter/missions/index';
import { MIRA, OREN, RELAY_LOG } from '../../src/content/datacenter/missions/story-files';
import { DISGUISE } from '../../src/content/datacenter/missions/make-room';
import { NO_BADGE, REPORT } from '../../src/content/datacenter/missions/no-badge';
import { describeDataCenter } from '../../src/content/datacenter/interactables';
import { ensureFiles } from '../../src/game/missions/files';
import { failingPulse, RACKS_UP, relayState, wakeOrder } from '../../src/world/locations/datacenter/reactions';
import { parseSave, serializeSave, SAVE_BUDGET_BYTES } from '../../src/game/save';

const FLAG = /^datacenter/;
const worldSteps: Record<string, string> = { 'take-tape': 'tape-taken', 'turn-valve': 'valve-closed', 'take-relay': 'relay-taken' };

/** Everything before `id` really played (level-3 hints and world actions), and `id` started. */
function at(id: string) {
  let t = 1_000_000;
  const g = GameSession.fresh(() => t);
  g.finishAct(0);
  const host = () => g.active()!.def.machine;
  const say: string[] = [];
  const run = (...lines: string[]) => {
    let out = '';
    for (const l of lines) {
      t += 1000;
      const r = g.runOn(host(), l);
      if (r.echo) say.push(r.echo);
      out = r.result.events.map((e) => e.text).join('');
      if (!g.active()) break;
    }
    return out;
  };
  const solve = (m: (typeof DATACENTER_MISSIONS)[number]) => {
    for (const o of m.objectives) {
      const h = o.hints[2];
      if (h.startsWith('Type:  ')) run(h.slice(7));
      else g.setFlag(worldSteps[o.id]!);
    }
  };
  for (const m of DATACENTER_MISSIONS) {
    expect(g.nextAvailable()?.id).toBe(m.id);
    t += 1000;
    g.start(m.id);
    if (m.id === id) break;
    solve(m);
    expect(g.missions.get(m.id)!.status, m.id).toBe('complete');
  }
  return { g, run, solve, say, cur: () => g.missions.get(id)!.current, done: () => g.missions.get(id)!.status === 'complete', vfs: () => g.station(g.def(id)!.machine).machine.vfs };
}

describe('the Data Center act', () => {
  it('five operations in order, on two machines, each complete with cards, hints and a reaction', () => {
    expect(DATACENTER_MISSIONS.map((m) => m.id)).toEqual(['datacenter-01-night-shift', 'datacenter-02-make-room', 'datacenter-03-two-copies', 'datacenter-04-no-badge', 'datacenter-05-cold-loop']);
    for (const m of DATACENTER_MISSIONS) {
      expect(m.id).toMatch(FLAG);
      expect(m.worldReaction).toBeTruthy();
      for (const o of m.objectives) {
        expect(m.teach[o.id], `${m.id}/${o.id}`).toBeTruthy();
        expect(o.hints).toHaveLength(3);
        if (!o.hints[2].startsWith('Type:  ')) expect(Object.values(WORLD_ACTIONS), o.id).toContain(worldSteps[o.id]);
      }
    }
  });
  it('mission ids are unique, and every mission belongs to one act', () => {
    expect(new Set(ALL_MISSIONS.map((m) => m.id)).size).toBe(ALL_MISSIONS.length);
    expect(actOf('datacenter-03-two-copies').id).toBe('datacenter');
    expect(actOf('hideout-01-cold-boot').id).toBe('hideout');
  });
  it('following only the last hints plays the whole act; the save stays in budget and reloads', () => {
    const { g, solve } = at('datacenter-05-cold-loop');
    solve(DATACENTER_MISSIONS[4]!);
    expect(g.nextAvailable()?.id).toBe('security-01-nobody'); // the next act
    for (const f of ['index-online', 'disks-online', 'tape-ready', 'tape-taken', 'evidence-out', 'wall-live', 'valve-unlocked', 'valve-closed', 'relay-taken', 'relay-ours']) expect(g.world.has(f), f).toBe(true);
    expect(g.xp).toBe(DATACENTER_MISSIONS.reduce((a, m) => a + m.xp.base + m.xp.bonus, 0));
    const text = serializeSave(g.toSave({ x: 0, z: -10, yaw: 0 }, []));
    expect(Buffer.byteLength(text)).toBeLessThan(SAVE_BUDGET_BYTES);
    const back = GameSession.fromSave(parseSave(text));
    expect(back.done().size).toBe(10);
    expect(back.station('s9-store-03').machine.vfs.exists(`${MIRA}/relay-14.log`)).toBe(true);
  });
  it('a mission in progress survives a save, on its own machine', () => {
    const { g, run } = at('datacenter-02-make-room');
    run('cat /srv/inbox/NOTICE', 'rm /srv/inbox/*.tmp');
    const back = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, []))));
    expect(back.active()?.def.id).toBe('datacenter-02-make-room');
    expect(back.active()?.p.current).toBe(2);
    back.runOn('s9-store-03', 'rm -r /srv/inbox/cache');
    expect(back.active()?.p.current).toBe(3);
  });
  it('commands on another machine do not advance a mission', () => {
    const { g, cur } = at('datacenter-01-night-shift');
    g.runOn('null-ops', `cat ${OREN}`);
    g.runOn('s9-noc-01', `cat ${OREN}`);
    expect(cur()).toBe(0);
  });
  it('the codex and record show both acts, and credit the commands to their missions', () => {
    const { g } = at('datacenter-05-cold-loop');
    const c = buildCodexData(g);
    expect(c.record.missions.filter((m) => m.actId === 'datacenter')).toHaveLength(5);
    expect(c.commands.find((x) => x.name === 'find')?.learnedIn).toBe('Night Shift');
    expect(c.commands.find((x) => x.name === 'rm')?.learnedIn).toBe('Make Room');
    expect(c.commands.find((x) => x.name === 'cp')?.learnedIn).toBe('Two Copies');
    expect(c.commands.find((x) => x.name === 'grep')?.learnedIn).toBe('No Badge');
    expect(ACTS[1]!.missions).toBe(DATACENTER_MISSIONS);
  });
});

describe('"Night Shift"', () => {
  it('intended path: find by name, cat, find the folder, cd, read the index', () => {
    const { run, cur, done } = at('datacenter-01-night-shift');
    expect(run('find /srv -name "oren*"').trim()).toBe(OREN);
    expect(cur()).toBe(0); // finding is not reading
    run(`cat ${OREN}`);
    expect(run('find /srv -type d -name "relay-14"').trim()).toBe(MIRA);
    run(`cd ${MIRA}`);
    expect(cur()).toBe(2);
    run('ls', 'cat INDEX');
    expect(done()).toBe(true);
  });
  it('alternatives: find for a dir, grep -r inside the files, a relative cd, finding by hand', () => {
    const { run, cur } = at('datacenter-01-night-shift');
    run('cd /srv/archive', 'grep -ril mira 2087');
    expect(cur()).toBe(1);
    run('cd 2088', 'cd misc/relay-14');
    expect(cur()).toBe(2);
  });
  it('the files that share the folder’s name do not count', () => {
    const { run, cur } = at('datacenter-01-night-shift');
    run(`cat ${OREN}`, 'cat /srv/archive/2086/relay-14.txt', 'cd /srv/archive/2088/misc');
    expect(cur()).toBe(1);
    expect(run('find /srv -name "relay-14*"').trim().split('\n').length).toBeGreaterThan(3);
  });
  it('deleting the whole archive does not end it: ECHO puts back what matters, and says so', () => {
    const { run, cur, say, done } = at('datacenter-01-night-shift');
    run('rm -r /srv/archive/2087 /srv/archive/2088');
    expect(say.at(-1)).toMatch(/copies/);
    expect(run('find /srv -name "oren*"').trim()).toBe(OREN);
    run(`cat ${OREN}`, `rm -r ${MIRA}`, `cd ${MIRA}`);
    expect(cur()).toBe(2);
    run('cat INDEX');
    expect(done()).toBe(true);
  });
  it('works if the archive had been wrecked before the mission began', () => {
    const g = GameSession.fresh();
    g.finishAct(0);
    g.runOn('s9-store-03', 'rm -r /srv/archive/2086 /srv/archive/2087 /srv/archive/2088 && touch /srv/archive/2088');
    g.start('datacenter-01-night-shift');
    g.runOn('s9-store-03', `cat ${OREN}`);
    g.runOn('s9-store-03', `cd ${MIRA}`);
    expect(g.missions.get('datacenter-01-night-shift')!.current).toBe(2);
    expect(g.station('s9-store-03').machine.vfs.exists('/srv/archive/2088.old')).toBe(true); // the player's file is kept
  });
});

describe('"Make Room"', () => {
  it('intended path: notice, ls then rm, rm -r, find the log, mv', () => {
    const { run, cur, done, vfs } = at('datacenter-02-make-room');
    run('cat /srv/inbox/NOTICE');
    expect(run('ls /srv/inbox/*.tmp').split('\n').filter(Boolean).length).toBeGreaterThan(3);
    run('rm /srv/inbox/*.tmp');
    expect(cur()).toBe(2);
    expect(run('rm /srv/inbox/cache')).toMatch(/Is a directory/);
    run('rm -r /srv/inbox/cache');
    expect(cur()).toBe(3);
    expect(run('grep -l relay /srv/inbox/*')).toContain(DISGUISE);
    run(`mv ${DISGUISE} ${MIRA}/relay-14.log`);
    expect(done()).toBe(true);
    expect(vfs().readFile('/srv/inbox/cam-07.log')).toMatch(/faces covered/);
  });
  it('alternatives: cd and short names, find -delete, cp then rm, mv in two steps', () => {
    const { run, cur, done } = at('datacenter-02-make-room');
    run('cd /srv/inbox', 'cat NOTICE', 'find . -name "*.tmp" -delete', 'rm -r cache');
    expect(cur()).toBe(3);
    run('mv lunch-menu.txt relay-14.log', `cp relay-14.log ${MIRA}`);
    expect(done()).toBe(true); // its false name is gone and it is home
  });
  it('a copy alone is not enough: the false one is still there', () => {
    const { run, cur } = at('datacenter-02-make-room');
    run('cat /srv/inbox/NOTICE', 'rm /srv/inbox/*.tmp', 'rm -r /srv/inbox/cache', `cp ${DISGUISE} ${MIRA}/relay-14.log`);
    expect(cur()).toBe(3);
    run(`rm ${DISGUISE}`);
    expect(cur()).toBe(4);
  });
  it('rm * in the inbox: the camera logs and the stolen log come back, with a word about it', () => {
    const { run, cur, say, vfs } = at('datacenter-02-make-room');
    run('cat /srv/inbox/NOTICE', 'cd /srv/inbox', 'rm *');
    for (const n of ['cam-04.log', 'cam-07.log', 'cam-11.log', 'lunch-menu.txt']) expect(vfs().exists(`/srv/inbox/${n}`), n).toBe(true);
    expect(say.at(-1)).toMatch(/cam-04\.log.*ls the pattern first/);
    run('ls');
    expect(cur()).toBe(2); // the rubbish did go, and what had to stay is there again
  });
  it('removing only some, or the wrong ones, does not count', () => {
    const { run, cur } = at('datacenter-02-make-room');
    run('cat /srv/inbox/NOTICE', 'rm /srv/inbox/cam-0*.tmp', 'rm /srv/inbox/cam-04.log');
    expect(cur()).toBe(1);
  });
  it('the stolen log put under another name, or lost, can still be found', () => {
    const { run, cur, vfs, done } = at('datacenter-02-make-room');
    run('cat /srv/inbox/NOTICE', 'rm /srv/inbox/*.tmp', 'rm -r /srv/inbox/cache', `mv ${DISGUISE} ${MIRA}/relay14.log`);
    expect(cur()).toBe(3);
    run(`mv ${MIRA}/relay14.log ${MIRA}/relay-14.log`);
    expect(done()).toBe(true);
    const b = at('datacenter-02-make-room');
    b.run('cat /srv/inbox/NOTICE', 'rm /srv/inbox/*.tmp', 'rm -r /srv/inbox/cache', `rm ${DISGUISE}`);
    expect(b.vfs().readFile(DISGUISE)).toBe(RELAY_LOG);
    expect(vfs().exists(DISGUISE)).toBe(false);
  });
});

describe('"Two Copies"', () => {
  it('intended path: README, cp -r, cp, the label, the cartridge by hand', () => {
    const { g, run, cur, done } = at('datacenter-03-two-copies');
    run('cat /srv/tape/README', `cp -r ${MIRA} /srv/tape/out`);
    expect(cur()).toBe(2);
    run(`cp ${OREN} /srv/tape/out/`);
    expect(cur()).toBe(3);
    expect(g.world.has('tape-ready')).toBe(false);
    run('echo "Relay 14, Mira and Oren" > /srv/tape/out/LABEL');
    expect(g.world.has('tape-ready')).toBe(true);
    g.setFlag('tape-taken');
    expect(done()).toBe(true);
  });
  it('moving instead of copying does not count until there are two again', () => {
    const { run, cur } = at('datacenter-03-two-copies');
    run('cat /srv/tape/README', `mv ${MIRA} /srv/tape/out`);
    expect(cur()).toBe(1);
    run(`cp -r /srv/tape/out/relay-14 ${MIRA}`);
    expect(cur()).toBe(2);
  });
  it('cp without -r, or the files without their folder, does not count', () => {
    const { run, cur } = at('datacenter-03-two-copies');
    expect(run('cat /srv/tape/README', `cp ${MIRA} /srv/tape/out`)).toMatch(/-r not specified/);
    run(`cp ${MIRA}/* /srv/tape/out`);
    expect(cur()).toBe(1);
    run('mkdir /srv/tape/out/relay-14', 'cp /srv/tape/out/*.csv /srv/tape/out/INDEX /srv/tape/out/relay-14.log /srv/tape/out/relay-14');
    expect(cur()).toBe(2); // whole, in its folder, however it got there
  });
  it('losing every copy brings the original back', () => {
    const { run, cur, say } = at('datacenter-03-two-copies');
    run('cat /srv/tape/README', 'cd', `rm -r ${MIRA} /srv/tape/out/*`, 'ls');
    expect(say.at(-1)).toMatch(/last copy/);
    run(`cp -r ${MIRA} /srv/tape/out`, `rm ${OREN}`, `cp ${OREN} /srv/tape/out`);
    expect(cur()).toBe(3);
  });
});

describe('"No Badge"', () => {
  it('intended path: grep all logs, pipe, save, grep -r', () => {
    const { run, cur, done } = at('datacenter-04-no-badge');
    run('grep vault /var/log/doors/*.log');
    expect(cur()).toBe(1);
    const shown = run('grep vault /var/log/doors/*.log | grep "badge ----"').trim().split('\n');
    expect(shown).toHaveLength(NO_BADGE.length);
    run('grep vault /var/log/doors/*.log | grep "badge ----" > ~/visits.txt');
    expect(cur()).toBe(2);
    expect(run('grep -r mira /srv/plant')).toMatch(/Loop C|signed/);
    expect(done()).toBe(true);
  });
  it('alternatives: cat into grep, -h, -n, the other order, one regular expression', () => {
    for (const l of ['cat /var/log/doors/*.log | grep vault | grep "badge ----"', 'grep -h "badge ----" /var/log/doors/*.log | grep vault', 'grep -n "badge ---- relay" /var/log/doors/*.log', 'cd /var/log/doors && grep "badge ----" *.log | grep -v dock']) {
      const { run, cur } = at('datacenter-04-no-badge');
      run('cat /var/log/doors/*.log', `${l} > ${REPORT}`);
      expect(cur(), l).toBe(2);
    }
  });
  it('too many lines, too few, or badges that were denied do not count', () => {
    const { run, cur } = at('datacenter-04-no-badge');
    run('grep vault /var/log/doors/*.log');
    for (const l of ['grep vault /var/log/doors/*.log', 'grep "badge ----" /var/log/doors/*.log', 'grep vault /var/log/doors/2089-10.log | grep "badge ----"', 'echo five visits']) {
      run(`${l} > ~/visits.txt`);
      expect(cur(), l).toBe(1);
    }
  });
  it('the logs hold hundreds of lines, five answers, and Mira never badged in again in November', () => {
    const { run } = at('datacenter-04-no-badge');
    expect(Number(run('cat /var/log/doors/*.log > /tmp/all', 'grep -c "" /tmp/all'))).toBeGreaterThan(150);
    expect(run('grep mira /var/log/doors/2089-11.log')).toBe('');
    expect(run('grep mira /var/log/doors/2089-10.log | grep "10-31 23:52"')).toMatch(/cooling plant/);
  });
  it('the door logs cannot be deleted', () => {
    const { run, vfs } = at('datacenter-04-no-badge');
    expect(run('rm /var/log/doors/2089-10.log')).toMatch(/Permission denied/);
    expect(vfs().exists('/var/log/doors/2089-10.log')).toBe(true);
  });
});

describe('"Cold Loop"', () => {
  it('intended path: README, rm the orders, find the valve, cp the template, two things by hand', () => {
    const { g, run, cur, done } = at('datacenter-05-cold-loop');
    run('cat /srv/plant/README', 'ls /srv/plant/orders/warden*', 'rm /srv/plant/orders/warden*');
    expect(cur()).toBe(2);
    expect(run('grep -r "relay vault" /srv/plant/valves').trim().split('\n')).toHaveLength(1);
    run('cp /srv/plant/templates/close.order /srv/plant/orders/valve-27.order');
    expect(cur()).toBe(3);
    g.setFlag('relay-taken'); // too early by hand: it waits
    expect(cur()).toBe(3);
    g.setFlag('valve-closed');
    expect(done()).toBe(true);
  });
  it('wrong orders keep the wheel locked: wrong valve, two valves, the open template, a wrong name', () => {
    const { run, cur } = at('datacenter-05-cold-loop');
    run('cat /srv/plant/README', 'cd /srv/plant/orders', 'rm warden-?.order');
    run('cp ../templates/close.order valve-06.order');
    expect(cur()).toBe(2);
    run('cp ../templates/close.order valve-27.order');
    expect(cur()).toBe(2); // two valves at a time
    run('rm valve-06.order valve-27.order', 'cp ../templates/open.order valve-27.order');
    expect(cur()).toBe(2);
    run('cp ../templates/close.order valve-27');
    expect(cur()).toBe(2);
    run('cp ../templates/close.order valve-27.order');
    expect(cur()).toBe(3);
  });
  it('rm * takes the crew’s order too: ECHO puts it back', () => {
    const { run, cur, say, vfs } = at('datacenter-05-cold-loop');
    run('cat /srv/plant/README', 'rm /srv/plant/orders/*');
    expect(say.at(-1)).toMatch(/pump 2/);
    expect(vfs().exists('/srv/plant/orders/crew-pump-2.order')).toBe(true);
    run('ls /srv/plant/orders');
    expect(cur()).toBe(2);
    run('rm -r /srv/plant/orders', 'cp /srv/plant/templates/close.order /srv/plant/orders/valve-27.order');
    expect(cur()).toBe(3);
  });
});

describe('the world during the act', () => {
  const view = (flags: string[], active: { id: string; objective: number } | null = null) => ({ flags: new Set(flags), active, overrideWritten: true });
  it('offers each action only while it is the objective', () => {
    for (const [item, id, objective, after] of [['dc_drive', 'datacenter-03-two-copies', 4, 'tape-taken'], ['dc_pump', 'datacenter-05-cold-loop', 3, 'valve-closed'], ['dc_vault', 'datacenter-05-cold-loop', 4, 'relay-taken']] as const) {
      expect(describeDataCenter(item, view([]))?.kind, item).not.toBe('action');
      expect(describeDataCenter(item, view([], { id, objective: objective - 1 }))?.kind, item).not.toBe('action');
      expect(describeDataCenter(item, view([], { id, objective }))?.kind, item).toBe('action');
      expect(describeDataCenter(item, view([after]))?.kind, item).not.toBe('action');
      expect(WORLD_ACTIONS[item]).toBe(after);
    }
  });
  it('the texts follow what happened', () => {
    expect(describeDataCenter('dc_videowall', view(['wall-live']))?.text).toMatch(/Four dashes/);
    expect(describeDataCenter('dc_videowall', view(['wall-live', 'relay-ours']))?.text).toMatch(/N\/\/S/);
    expect(describeDataCenter('dc_racks', view(['relay-ours']))?.text).toMatch(/Every rack/);
    expect(describeDataCenter('dc_gauges', view(['valve-closed']))?.text).toMatch(/Somebody touched it/);
  });
});

describe('ensureFiles', () => {
  it('creates only what is missing, with owners, and moves a wrong type aside', () => {
    const m = GameSession.fresh().station('s9-store-03').machine;
    const e = [{ path: '/srv/x/y/a.txt', type: 'file' as const, owner: 'tech', content: 'one\n' }];
    expect(ensureFiles(m, e)).toEqual(['/srv/x/y/a.txt']);
    expect(ensureFiles(m, e)).toEqual([]);
    expect(m.vfs.stat('/srv/x/y/a.txt').uid).toBe(1000);
    m.vfs.unlink('/srv/x/y/a.txt');
    m.vfs.mkdir('/srv/x/y/a.txt');
    ensureFiles(m, e);
    expect(m.vfs.readFile('/srv/x/y/a.txt')).toBe('one\n');
    expect(m.vfs.isDir('/srv/x/y/a.txt.old')).toBe(true);
  });
});

describe('world reactions: timelines', () => {
  const N = 75;
  const racks = Array.from({ length: N }, (_, i) => ({ pos: [(i % 4) * 3 - 5, 0, -8 - Math.floor(i / 4) * 0.8] as [number, number, number], state: i % 9 === 0 ? 'live' : i % 7 === 0 ? 'battery' : 'dead' }));
  it('racks wake live ones first, then outwards from the storage server; each step only adds', () => {
    const o = wakeOrder(racks, [1, -10]);
    expect(new Set(o).size).toBe(N);
    const live = racks.filter((r) => r.state === 'live').length;
    expect(o.slice(0, live).every((i) => racks[i]!.state === 'live')).toBe(true);
    const d = o.slice(live).map((i) => Math.hypot(racks[i]!.pos[0] - 1, racks[i]!.pos[2] + 10));
    expect([...d].sort((a, b) => a - b)).toEqual(d);
    expect([RACKS_UP['index-online'], RACKS_UP['disks-online'], RACKS_UP['relay-ours']]).toEqual([14, 40, 75]);
  });
  it('before and after are steady states; afterwards everything is lit and nothing is magenta', () => {
    expect(relayState(-1)).toMatchObject({ warden: 1, ours: 0, hall: 1, vault: 1, hallRestored: false });
    const end = relayState(Infinity);
    expect(end).toMatchObject({ warden: 0, ours: 1, hall: 1, vault: 1, hallRestored: true, vaultRestored: true });
    expect(Object.values(end.strips)).toEqual([1, 1, 1, 1]);
    expect(relayState(6.2)).toEqual(end);
  });
  it('the bakes swap while the light is low, never at full brightness', () => {
    const jump = (a: number, b: number) => [relayState(a), relayState(b)] as const;
    const [h0, h1] = jump(2.599, 2.6);
    expect(h0.hallRestored).toBe(false);
    expect(h1.hallRestored).toBe(true);
    expect(Math.max(h0.hall, h1.hall)).toBeLessThan(0.5);
    const [v0, v1] = jump(1.599, 1.6);
    expect(v1.vaultRestored).toBe(true);
    expect(Math.min(v0.vault, v1.vault)).toBeLessThan(0.2);
  });
  it('the core is never both colours at once, and never flashes faster than three times a second', () => {
    for (const reduced of [false, true]) {
      let prev = relayState(0, reduced).warden;
      let rising = false;
      const peaks: number[] = [];
      for (let e = 0; e < 6; e += 0.01) {
        const s = relayState(e, reduced);
        expect(s.warden * s.ours).toBe(0);
        expect(s.warden).toBeGreaterThanOrEqual(0);
        if (s.warden > prev) rising = true;
        else if (s.warden < prev && rising) {
          peaks.push(e);
          rising = false;
        }
        prev = s.warden;
      }
      for (const p of peaks) expect(peaks.filter((q) => q >= p && q < p + 1).length).toBeLessThanOrEqual(3);
      if (reduced) expect(peaks).toEqual([]);
    }
  });
  it('the failing pulse stays under three beats a second and within range', () => {
    let beats = 0;
    let up = false;
    for (let t = 0, p = failingPulse(0); t < 20; t += 0.01) {
      const v = failingPulse(t);
      expect(v).toBeGreaterThanOrEqual(0.2);
      expect(v).toBeLessThanOrEqual(1);
      if (v < p && up) beats++;
      up = v > p;
      p = v;
    }
    expect(beats / 20).toBeLessThan(2);
  });
});
