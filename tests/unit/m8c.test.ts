/**
 * M8c: the Network District's five operations, played through GameSession with real commands, from machine to
 * machine: the intended solution, other correct methods, wrong attempts that must not count, and what happens
 * when the player breaks what the mission needs (missions can't be failed). Then the world's reactions.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/app/game-session';
import { buildCodexData } from '../../src/app/codex-data';
import { WORLD_ACTIONS } from '../../src/app/mission-flow';
import { ACTS, ALL_MISSIONS, actOf } from '../../src/content/acts';
import { NETWORK_MISSIONS } from '../../src/content/network/missions/index';
import { FORM, NOT_ANSWERING, THIS_MACHINE } from '../../src/content/network/missions/whos-there';
import { ANSWER, JUNOS_NOTE, MIRAS_NOTE } from '../../src/content/network/missions/chair-to-chair';
import { RECORDING, saysK, TABLE, WHO } from '../../src/content/network/missions/eight-notes';
import { DOORS, HELLO, OLD_KEY } from '../../src/content/network/missions/right-key';
import { DOOR_8, HOW, STREET } from '../../src/content/network/missions/way-back';
import { EIGHT_NOTES, NOTES_TEXT, notesFor } from '../../src/content/network/song';
import { describeNetwork, ND_INTERACTABLES } from '../../src/content/network/interactables';
import { ND_IMAGES, ND_NET } from '../../src/content/network/machines';
import { ND_LORE } from '../../src/content/network/lore';
import { LAMP_EVENTS, lampState, LATE_LAMPS } from '../../src/world/locations/network/reactions';
import { parseSave, SAVE_BUDGET_BYTES, SaveError, serializeSave } from '../../src/game/save';
import { rankFor } from '../../src/game/missions/engine';

const IDS = ['network-01-whos-there', 'network-02-chair-to-chair', 'network-03-eight-notes', 'network-04-right-key', 'network-05-way-back'];
const FLAGS = ['street-answers', 'phone-rings', 'radios-wake', 'junction-open', 'street-lit', 'swan-unfolded', 'good-morning'];
const NET = 'public/models/network/';
const meta = JSON.parse(readFileSync(`${NET}network-meta.json`, 'utf8'));
const report = JSON.parse(readFileSync(`${NET}network-report.json`, 'utf8'));

/** Everything before `id` really played with the last hints, and `id` started. */
function at(id: string) {
  let t = 1_000_000;
  const g = GameSession.fresh(() => t);
  for (const a of [0, 1, 2]) g.finishAct(a);
  g.world.add('ring-taken');
  const say: string[] = [];
  const on = (host: string, ...lines: string[]) => {
    let out = '';
    for (const l of lines) {
      t += 1000;
      const r = g.runOn(host, l);
      if (r.echo) say.push(r.echo);
      out = r.result.events.map((e) => e.text).join('');
    }
    return out;
  };
  /** At the mission's own terminal. */
  const run = (...lines: string[]) => on(g.def(id)!.machine, ...lines);
  const solve = (m: (typeof NETWORK_MISSIONS)[number]) => {
    for (const o of m.objectives) {
      const h = o.hints[2];
      if (h.startsWith('Type:  ')) on(m.machine, h.slice(7));
      else g.setFlag('swan-unfolded');
    }
  };
  for (const m of NETWORK_MISSIONS) {
    expect(g.nextAvailable()?.id).toBe(m.id);
    t += 1000;
    g.start(m.id);
    if (m.id === id) break;
    solve(m);
    expect(g.missions.get(m.id)!.status, m.id).toBe('complete');
  }
  return { g, on, run, solve, say, cur: () => g.missions.get(id)!.current, done: () => g.missions.get(id)!.status === 'complete', vfs: (host: string) => g.station(host).machine.vfs };
}

describe('the Network District act', () => {
  it('five operations in order, each with cards, three hints and a reaction; ids unique', () => {
    expect(NETWORK_MISSIONS.map((m) => m.id)).toEqual(IDS);
    for (const m of NETWORK_MISSIONS) {
      expect(m.worldReaction).toBeTruthy();
      expect(['s9-kiosk', 's9-radio', 's9-exchange']).toContain(m.machine);
      for (const o of m.objectives) {
        expect(m.teach[o.id], `${m.id}/${o.id}`).toBeTruthy();
        expect(o.hints).toHaveLength(3);
      }
      expect(Object.keys(m.teach)).toHaveLength(m.objectives.length);
    }
    expect(new Set(ALL_MISSIONS.map((m) => m.id)).size).toBe(ALL_MISSIONS.length);
    expect(actOf(IDS[2]!).id).toBe('network');
    expect(ACTS[3]!.missions).toBe(NETWORK_MISSIONS);
  });
  it('following only the last hints plays the whole act; the save stays small and reloads', () => {
    const { g, solve } = at(IDS[4]!);
    solve(NETWORK_MISSIONS[4]!);
    expect(g.nextAvailable()?.id).toBe(ACTS[4]!.missions[0]!.id);
    for (const f of FLAGS) expect(g.world.has(f), f).toBe(true);
    expect(g.xp).toBe(NETWORK_MISSIONS.reduce((a, m) => a + m.xp.base + m.xp.bonus, 0));
    const text = serializeSave(g.toSave({ x: 0, z: -28, yaw: 0 }, []));
    expect(Buffer.byteLength(text)).toBeLessThan(SAVE_BUDGET_BYTES);
    const back = GameSession.fromSave(parseSave(text));
    expect(back.done().size).toBe(20);
    expect(back.runOn('s9-kiosk', 'ping -c 1 lamps').result.exit).toBe(0);
    expect(back.runOn('s9-exchange', 'ssh kestrel@junction-8 cat /etc/motd').result.events.map((e) => e.text).join('')).toMatch(/friend of k/);
  });
  it('no objective is done before the player does something, and putting a file back is not reading it', () => {
    for (const id of IDS) {
      const { run, cur } = at(id);
      run('pwd');
      expect(cur(), id).toBe(0);
    }
    const { run, cur } = at(IDS[3]!);
    run('rm from-kestrel/LETTER.txt', 'echo > from-kestrel/LETTER.txt', 'pwd');
    expect(cur()).toBe(0);
  });
  it('a save made in the middle, three machines deep, goes on where it was', () => {
    const { g, on } = at(IDS[4]!);
    on('s9-kiosk', 'ssh exchange', 'ssh kestrel@junction-8', `cat ${HOW}`, 'ssh lamps-back', 'sudo ip link set eth0 up');
    const back = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: -12, yaw: 0 }, []))));
    expect(back.active()).toMatchObject({ def: { id: IDS[4] }, p: { current: 2 } });
    expect(back.on('s9-kiosk').shell.session.machine.hostname).toBe('s9-kiosk'); // an open ssh is not kept, the work is
    back.runOn('s9-exchange', 'ssh kestrel@junction-8 ssh lamps sudo ip route add default via 10.20.8.1');
    expect(back.active()?.p.current).toBe(3);
  });
  it('a save from before these operations, with all its machines used and some logins broken, can play the act', () => {
    const old = GameSession.fresh();
    for (const a of [0, 1, 2]) old.finishAct(a);
    old.world.add('ring-taken');
    for (const h of ['s9-kiosk', 's9-radio', 's9-exchange']) old.runOn(h, 'rm -rf ~/.ssh; ls -la');
    old.runOn('s9-radio', 'sudo ip link set eth1 up');
    const g = GameSession.fromSave(parseSave(serializeSave(old.toSave({ x: 0, z: -9, yaw: 0 }, []))));
    for (const m of NETWORK_MISSIONS) {
      g.start(m.id);
      for (const o of m.objectives) {
        const h = o.hints[2];
        if (h.startsWith('Type:  ')) g.runOn(m.machine, h.slice(7));
        else g.setFlag('swan-unfolded');
      }
      expect(g.missions.get(m.id)!.status, m.id).toBe('complete');
    }
  });
  it('the codex credits the commands, and unlocks the act\u2019s story', () => {
    const { g, solve } = at(IDS[4]!);
    solve(NETWORK_MISSIONS[4]!);
    const c = buildCodexData(g);
    for (const [name, title] of [['hostname', 'Who’s There'], ['ping', 'Who’s There'], ['ssh', 'Chair to Chair'], ['scp', 'Eight Notes']]) expect(c.commands.find((x) => x.name === name)?.learnedIn, name).toBe(title);
    for (const e of ND_LORE) if ('mission' in e.unlock) expect(c.lore.find((x) => x.id === e.id)?.unlocked, e.id).toBe(true);
    expect(c.record.missions.filter((m) => m.actId === 'network')).toHaveLength(5);
  });
  it('the highest rank waits for the last act', () => {
    const best = ACTS.slice(0, 4).flatMap((a) => a.missions).reduce((a, m) => a + m.xp.base + m.xp.bonus, 0);
    expect(rankFor(best).next).not.toBeNull();
    expect(rankFor(2500).title).toBe('Ghost');
  });
  it('nothing in the story is dated after its first night, 5 November 2089', () => {
    const text = JSON.stringify([NETWORK_MISSIONS, ND_IMAGES, ND_INTERACTABLES, ND_LORE]);
    expect(text).not.toMatch(/\b([6-9]|[12]\d|30) Nov\b|2089-11-(0[6-9]|[123])|weeks/);
  });
});

describe('"Who\u2019s There"', () => {
  it('intended path: the form, hostname and ip into a file, five pings, one name', () => {
    const { run, cur, done } = at(IDS[0]!);
    run('ls fault', 'cat fault/FORM.txt');
    expect(cur()).toBe(1);
    run('cd fault', 'hostname > this-machine.txt');
    expect(cur()).toBe(1); // a name without an address is half an answer
    run('ip -br addr >> this-machine.txt');
    expect(cur()).toBe(2);
    run('cat /etc/hosts', 'ping -c 1 exchange', 'ping -c 1 radio', 'ping -c 1 noodles');
    expect(cur()).toBe(2);
    expect(run('ping -c 1 lamps')).toMatch(/From s9-exchange.*Destination Host Unreachable/);
    expect(cur()).toBe(2);
    run('ping -c 1 junction-8');
    expect(cur()).toBe(3);
    run('echo s9-lamps > not-answering.txt');
    expect(done()).toBe(true);
  });
  it('alternatives: addresses instead of names, written by hand, ssh as a question', () => {
    const { run, cur, done } = at(IDS[0]!);
    run(`cat ${FORM}`, `echo "s9-kiosk 10.20.1.10" > ${THIS_MACHINE}`);
    expect(cur()).toBe(2);
    run('ping -c 2 10.20.1.1', 'ssh radio hostname', 'ssh noodles', 'ssh junction-8', 'ping -c 1 10.20.1.30');
    expect(cur()).toBe(3);
    run(`echo 10.20.8.40 > ${NOT_ANSWERING}`);
    expect(done()).toBe(true);
  });
  it('wrong answers do not count: another machine\u2019s name, the whole address book, somebody who answers', () => {
    const { run, cur } = at(IDS[0]!);
    run(`cat ${FORM}`, `ssh radio "hostname; ip -br addr" > ${THIS_MACHINE}`);
    expect(cur()).toBe(1);
    run(`hostname > ${THIS_MACHINE}; ip addr >> ${THIS_MACHINE}`, 'ping -c 1 exchange; ping -c 1 radio; ping -c 1 noodles; ping -c 1 junction-8');
    expect(cur()).toBe(3);
    for (const l of ['cat /etc/hosts', 'echo noodles', 'echo s9-lamps junction-8', 'echo', 'echo lamp post']) {
      run(`${l} > ${NOT_ANSWERING}`);
      expect(cur(), l).toBe(3);
    }
  });
  it('questions asked before the operation started do not count, and the ones asked so far survive a save', () => {
    let t = 1_000_000;
    const g = GameSession.fresh(() => t);
    for (const a of [0, 1, 2]) g.finishAct(a);
    const ask = 'ping -c 1 exchange; ping -c 1 radio; ping -c 1 noodles; ping -c 1 junction-8';
    g.runOn('s9-kiosk', ask);
    t += 60_000;
    g.start(IDS[0]!);
    g.runOn('s9-kiosk', `cat ${FORM}; hostname > ${THIS_MACHINE}; ip addr >> ${THIS_MACHINE}`);
    expect(g.active()?.p.current).toBe(2);
    g.runOn('s9-kiosk', 'ping -c 1 exchange; ping -c 1 radio');
    const back = GameSession.fromSave(parseSave(serializeSave(g.toSave({ x: 0, z: -12, yaw: 0 }, []))), () => t);
    back.runOn('s9-kiosk', 'ping -c 1 noodles; ping -c 1 junction-8');
    expect(back.active()?.p.current).toBe(3);
  });
});

describe('"Chair to Chair"', () => {
  it('intended path: ssh, read, exit, ssh, read, answer', () => {
    const { run, cur, done } = at(IDS[1]!);
    run('ssh radio');
    expect(cur()).toBe(0); // being there is not reading
    run('ls', 'cat for-you.txt');
    expect(cur()).toBe(1);
    run('exit', 'ssh exchange', 'cd /srv/exchange/lost-property', 'cat 0388.txt');
    expect(cur()).toBe(2);
    run('echo s9-kiosk > answer.txt');
    expect(done()).toBe(true);
  });
  it('alternatives: on from shop to exchange without going back, on foot, scp', () => {
    const a = at(IDS[1]!);
    a.run('ssh radio', `cat ${JUNOS_NOTE}`, 'ssh exchange', `cat ${MIRAS_NOTE}`, 'echo I am at the kiosk > /srv/exchange/lost-property/answer.txt');
    expect(a.done()).toBe(true);
    const b = at(IDS[1]!);
    b.on('s9-radio', `cat ${JUNOS_NOTE}`);
    b.on('s9-exchange', `cat ${MIRAS_NOTE}`, `echo s9-exchange > ${ANSWER}`);
    expect(b.done()).toBe(true);
    const c = at(IDS[1]!);
    c.run('scp radio:for-you.txt .', `scp exchange:${MIRAS_NOTE} .`, 'hostname > answer.txt', 'scp answer.txt exchange:/srv/exchange/lost-property/');
    expect(c.done()).toBe(true);
  });
  it('an answer on the wrong machine, an empty one, or a wrong place does not count', () => {
    const { run, cur } = at(IDS[1]!);
    run(`ssh radio cat ${JUNOS_NOTE}`, `ssh exchange cat ${MIRAS_NOTE}`, 'mkdir -p ~/lost-property', 'echo s9-kiosk > ~/lost-property/answer.txt');
    expect(cur()).toBe(2);
    run(`ssh exchange "touch ${ANSWER}"`, `ssh exchange "echo hello > ${ANSWER}"`);
    expect(cur()).toBe(2);
  });
  it('her note cannot be lost, and a login that was thrown away comes back', () => {
    const { run, say, vfs, cur } = at(IDS[1]!);
    run('rm -rf ~/.ssh');
    expect(say.at(-1)).toMatch(/no way from one machine/);
    expect(run('ssh radio hostname')).toMatch(/s9-radio/);
    run('chmod 777 ~', 'echo x > ~/.ssh/authorized_keys', `ssh exchange rm -rf ${MIRAS_NOTE}`);
    expect(vfs('s9-exchange').exists(MIRAS_NOTE)).toBe(true);
    run('ssh exchange', 'ssh kiosk');
    expect(run('hostname')).toBe('s9-kiosk\n'); // the way back works too
    expect(cur()).toBe(0);
  });
});

describe('"Eight Notes"', () => {
  it('the song is a K, first note first, as a wire carries it', () => {
    expect(EIGHT_NOTES.reduce((n, up, i) => n + (up ? 2 ** i : 0), 0)).toBe('K'.charCodeAt(0));
    expect(notesFor('K')).toBe(NOTES_TEXT);
  });
  it('intended path: ip link with sudo, scp, the table, one letter', () => {
    const { run, cur, done } = at(IDS[2]!);
    expect(run('ip link set eth1 up')).toMatch(/not permitted/);
    expect(cur()).toBe(0);
    run('sudo ip link set eth1 up');
    expect(cur()).toBe(1);
    run('scp old-set:eight-notes.txt .');
    expect(cur()).toBe(2);
    run('cat eight-notes.txt', `scp exchange:${TABLE} .`);
    const line = run(`grep "${NOTES_TEXT}" tones.txt`);
    expect(line.trim().split('\n')).toHaveLength(1);
    expect(line).toMatch(/^ {2}K /);
    run('echo K > who.txt');
    expect(done()).toBe(true);
  });
  it('alternatives: another name for the copy, cat over ssh, the letter in a sentence', () => {
    const { run, cur, done } = at(IDS[2]!);
    run('sudo ip link set eth1 up', 'mkdir songs', 'ssh old-set cat eight-notes.txt > songs/night.txt');
    expect(cur()).toBe(2);
    run('echo "k, for kestrel" > who.txt');
    expect(done()).toBe(true);
  });
  it('a wrong letter, the whole alphabet, or half the song does not count', () => {
    const { run, cur } = at(IDS[2]!);
    run('sudo ip link set eth1 up', 'ssh old-set head eight-notes.txt', 'echo up up down up > ~/eight.txt');
    expect(cur()).toBe(1);
    run('scp old-set:eight-notes.txt .');
    for (const w of ['J', 'A B C K', '', 'kiosk']) {
      run(`echo "${w}" > ${WHO}`);
      expect(cur(), w).toBe(2);
    }
    expect(saysK('K\n') && saysK('k') && saysK('Kestrel')).toBe(true);
  });
  it('the recording survives rm, and the set can be switched off and on again', () => {
    const { run, cur, vfs } = at(IDS[2]!);
    run('sudo ip link set eth1 up', 'ssh old-set rm eight-notes.txt');
    expect(vfs('old-set').exists(RECORDING)).toBe(true);
    run('sudo ip link set eth1 down');
    expect(run('scp old-set:eight-notes.txt .')).toMatch(/unreachable|No route|timed out/i);
    expect(cur()).toBe(1);
    run('sudo ip link set eth1 up', 'scp old-set:eight-notes.txt .');
    expect(cur()).toBe(2);
  });
});

describe('"The Right Key"', () => {
  const K = `ssh -i ${OLD_KEY} kestrel@junction-8`;
  it('intended path: the letter, a refused key, 600, in, your own key, hers deleted', () => {
    const { run, cur, done } = at(IDS[3]!);
    run('cat from-kestrel/LETTER.txt');
    expect(cur()).toBe(1);
    expect(run('ssh -i from-kestrel/kestrel_key kestrel@junction-8 hostname')).toMatch(/UNPROTECTED PRIVATE KEY FILE[\s\S]*Permission denied/);
    run('chmod 600 from-kestrel/kestrel_key');
    expect(cur()).toBe(2);
    expect(run('ssh -i from-kestrel/kestrel_key junction-8')).toMatch(/runner@junction-8: Permission denied/);
    run('scp -i from-kestrel/kestrel_key ~/.ssh/id_ed25519.pub kestrel@junction-8:', 'ssh -i from-kestrel/kestrel_key kestrel@junction-8', 'cat hello.txt');
    expect(cur()).toBe(3);
    run('cat id_ed25519.pub >> .ssh/authorized_keys');
    expect(cur()).toBe(4);
    run('exit');
    expect(run('ssh kestrel@junction-8 hostname')).toBe('junction-8\n');
    run('rm from-kestrel/kestrel_key');
    expect(done()).toBe(true);
  });
  it('alternatives: 400, one line through a pipe, from another machine\u2019s chair', () => {
    const { run, on, cur, done } = at(IDS[3]!);
    run('cat from-kestrel/*');
    expect(cur()).toBe(1);
    run(`chmod 400 ${OLD_KEY}`, `${K} cat hello.txt`);
    expect(cur()).toBe(3);
    run(`scp ${OLD_KEY} radio:`);
    on('s9-radio', 'cat ~/.ssh/id_ed25519.pub | ssh -i kestrel_key kestrel@junction-8 "cat >> .ssh/authorized_keys"');
    expect(cur()).toBe(4);
    run(`rm -f ${OLD_KEY}`);
    expect(done()).toBe(false); // a copy is still in the radio shop
    on('s9-radio', 'rm -f kestrel_key');
    expect(done()).toBe(true);
  });
  it('640 is not yours alone; the private half is not the public one', () => {
    const { run, cur } = at(IDS[3]!);
    run('cat from-kestrel/LETTER.txt', `chmod 640 ${OLD_KEY}`);
    expect(cur()).toBe(1);
    run(`chmod 600 ${OLD_KEY}`, `${K} cat hello.txt`, `cat ~/.ssh/id_ed25519 | ${K} "cat >> .ssh/authorized_keys"`);
    expect(cur()).toBe(3);
  });
  it('one arrow instead of two: ECHO saves the list, and nobody is locked out', () => {
    const { run, cur, say } = at(IDS[3]!);
    run('cat from-kestrel/LETTER.txt', `chmod 600 ${OLD_KEY}`, `${K} cat hello.txt`, `${K} "echo oops > .ssh/authorized_keys"`);
    expect(say.at(-1)).toMatch(/>> empties it/);
    expect(run(`${K} hostname`)).toMatch(/junction-8/);
    run(`${K} "chmod 777 .ssh; chmod 777 ~; rm -rf .ssh"`);
    expect(run(`${K} hostname`)).toMatch(/junction-8/);
    expect(cur()).toBe(3);
  });
  it('the key can\u2019t be lost too early, and must be gone in the end', () => {
    const { run, cur, vfs, done } = at(IDS[3]!);
    run('cat from-kestrel/LETTER.txt', 'rm -rf from-kestrel');
    expect(vfs('s9-exchange').exists(OLD_KEY)).toBe(true);
    run(`chmod 600 ${OLD_KEY}`, `${K} cat ${HELLO}`, `cp ${OLD_KEY} /tmp/spare`, `cat ~/.ssh/id_ed25519.pub | ${K} "cat >> ${DOORS}"`, 'rm -r from-kestrel');
    expect(cur()).toBe(4);
    run('rm /tmp/spare');
    expect(done()).toBe(true);
  });
});

describe('Kestrel\u2019s folder in the Hideout', () => {
  it('is shut until her key has been used, and open afterwards', () => {
    const before = at(IDS[3]!);
    expect(before.on('null-ops', 'cat /home/kestrel/plans.txt')).toMatch(/Permission denied/);
    const after = at(IDS[4]!);
    expect(after.on('null-ops', 'cat /home/kestrel/plans.txt')).toMatch(/All right\. You\. Now\./);
  });
});

describe('"The Way Back"', () => {
  it('intended path: four machines deep, the card, the silence, the road home, two words', () => {
    const { g, run, on, cur, done } = at(IDS[4]!);
    expect(run('ping -c 1 lamps')).toMatch(/Destination Host Unreachable/);
    run('ssh exchange', 'ssh kestrel@junction-8', 'ls /srv/junction', 'cat /srv/junction/lamps.txt');
    expect(cur()).toBe(1);
    expect(run('ssh lamps')).toMatch(/No route to host/); // the front door is shut
    run('ssh lamps-back');
    expect(run('ip -br addr')).toMatch(/eth0 +DOWN/);
    run('sudo ip link set eth0 up');
    expect(cur()).toBe(2);
    const silent = on('s9-radio', 'ping -c 1 lamps');
    expect(silent).toMatch(/100% packet loss/);
    expect(silent).not.toMatch(/Unreachable/); // it hears the question; the answer gets lost
    expect(run('ip route')).not.toMatch(/default/);
    expect(run('ip route get 10.20.1.10')).toMatch(/unreachable/i);
    run('sudo ip route add default via 10.20.8.1');
    expect(cur()).toBe(3);
    expect(on('s9-radio', 'ping -c 1 lamps')).toMatch(/1 received/);
    run('cd /srv/lamps', 'cat README', 'echo on > street');
    expect(cur()).toBe(3);
    expect(g.world.has('street-lit')).toBe(false);
    run('echo open > door-8');
    expect(g.world.has('street-lit')).toBe(true);
    expect(cur()).toBe(4);
    run('exit', 'exit', 'exit');
    expect(run('hostname')).toBe('s9-kiosk\n');
    g.setFlag('swan-unfolded');
    expect(done()).toBe(true);
    expect(run('ssh exchange ssh kestrel@junction-8 ssh lamps cat /etc/motd')).toMatch(/ORDERED BY: people/);
  });
  it('a road by way of the wrong machine does not count, and can be put right', () => {
    const { run, cur } = at(IDS[4]!);
    run(`ssh exchange ssh kestrel@junction-8 cat ${HOW}`, 'ssh exchange', 'ssh kestrel@junction-8', 'ssh lamps-back', 'sudo ip link set eth0 up');
    run('sudo ip route add default via 10.20.8.8'); // junction 8 passes nothing on
    expect(cur()).toBe(2);
    expect(run('sudo ip route add default via 10.20.8.1')).toMatch(/File exists/);
    run('sudo ip route replace default via 10.20.8.1');
    expect(cur()).toBe(3);
  });
  it('the back door cannot be shut, and the lamps\u2019 rules cannot be stretched', () => {
    const { run } = at(IDS[4]!);
    run('ssh exchange', 'ssh kestrel@junction-8', 'ssh lamps-back');
    for (const l of ['sudo ip link set eth1 down', 'sudo ip route del 10.44.8.0/24', 'sudo ip addr del 10.44.8.2/24 dev eth1', 'sudo cat /etc/passwd']) expect(run(l), l).toMatch(/not allowed/);
  });
  it('nothing can be lost: notes, switches, the logins of both doors', () => {
    const { run, cur, vfs } = at(IDS[4]!);
    run('ssh exchange ssh kestrel@junction-8 rm -rf /srv/junction/lamps.txt .ssh');
    expect(vfs('junction-8').exists(HOW)).toBe(true);
    run(`ssh exchange ssh kestrel@junction-8 cat ${HOW}`, 'ssh exchange ssh kestrel@junction-8 ssh lamps-back rm -rf /srv/lamps/README /srv/lamps/street .ssh', 'ssh exchange ssh kestrel@junction-8 ssh lamps-back sudo ip link set eth0 up');
    expect(cur()).toBe(2);
    expect(vfs('s9-lamps').exists(STREET) && vfs('s9-lamps').exists(DOOR_8)).toBe(true);
  });
  it('it starts even if junction 8 knows only the radio shop\u2019s key', () => {
    const { g, on, cur } = at(IDS[3]!);
    on('s9-exchange', 'cat from-kestrel/LETTER.txt', `chmod 600 ${OLD_KEY}`, `ssh -i ${OLD_KEY} kestrel@junction-8 cat hello.txt`, `scp ${OLD_KEY} radio:k`);
    on('s9-radio', 'cat ~/.ssh/id_ed25519.pub | ssh -i k kestrel@junction-8 "cat > .ssh/authorized_keys"', 'rm k');
    on('s9-exchange', 'rm -r from-kestrel');
    expect(cur()).toBe(5);
    g.start(IDS[4]!);
    on('s9-kiosk', NETWORK_MISSIONS[4]!.objectives[0]!.hints[2].slice(7));
    expect(g.active()?.p.current).toBe(1);
  });
});

describe('a network card\u2019s memory', () => {
  it('remembers who answered, not who was only asked, and a damaged memory is refused', () => {
    const g = GameSession.fresh();
    g.runOn('s9-kiosk', 'ping -c 1 radio; ping -c 1 lamps');
    const net = g.station('s9-kiosk').machine.net!;
    expect(net.snapshot().heard?.map(([ip]) => ip)).toEqual(['10.20.1.20']);
    const s = JSON.parse(serializeSave(g.toSave({ x: 0, z: 0, yaw: 0 }, []))) as { machines: Record<string, { net: { heard: unknown } }> };
    s.machines['s9-kiosk']!.net.heard = [['10.20.1.20', 'yesterday']];
    expect(() => GameSession.fromSave(parseSave(JSON.stringify(s)))).toThrow(SaveError);
  });
  it('every machine has its place, and only the lamps start without a road out', () => {
    for (const i of ND_IMAGES) expect(ND_NET[i.hostname], i.hostname).toBeTruthy();
    const front = ND_NET['s9-lamps']!.interfaces[0]!;
    expect([front.addr, front.up]).toEqual(['10.20.8.40/24', false]);
    expect(ND_NET['s9-lamps']!.routes).toBeUndefined();
  });
});

describe('the world during the act', () => {
  const view = (flags: string[], active: { id: string; objective: number } | null = null) => ({ flags: new Set(flags), active, overrideWritten: true });
  it('the swan can be unfolded only while it is the objective', () => {
    expect(WORLD_ACTIONS.nd_swan).toBe('swan-unfolded');
    expect(describeNetwork('nd_swan', view([]))?.kind).not.toBe('action');
    expect(describeNetwork('nd_swan', view([], { id: IDS[4]!, objective: 3 }))?.kind).not.toBe('action');
    expect(describeNetwork('nd_swan', view(['street-lit'], { id: IDS[4]!, objective: 4 }))?.kind).toBe('action');
    expect(describeNetwork('nd_swan', view(['swan-unfolded']))?.text).toMatch(/Gone for noodles/);
  });
  it('the texts follow what happened, and every id still has one', () => {
    expect(describeNetwork('nd_lamp', view(['street-lit']))?.text).toMatch(/It’s on/);
    expect(describeNetwork('nd_noodles', view(['good-morning']))?.text).toMatch(/OPERATOR/);
    expect(describeNetwork('nd_booth', view(['phone-rings']))?.verb).toBe('Answer');
    for (const id of Object.keys(ND_INTERACTABLES)) for (const f of [[], FLAGS]) expect(describeNetwork(id, view(f))?.label, id).toBeTruthy();
    expect(describeNetwork('dc_pump', view([]))).toBeNull();
  });
  it('the scene has the lamps, their second bake, and the swan', () => {
    for (const z of ['Static_nd_street', 'Static_nd_junction']) expect(meta.lightmapVariants[z]?.lit, z).toBeTruthy();
    expect(Object.keys(meta.lightmapVariants)).toHaveLength(2);
    const [dim, lit] = ['Static_nd_street', 'Static_nd_street:lit'].map((k) => report.lightmaps[k].mean as number);
    expect(lit!).toBeGreaterThan(dim! * 1.3);
    expect(meta.interactables.some((i: { id: string }) => i.id === 'nd_swan')).toBe(true);
  });
});

describe('the street lamps\u2019 timeline', () => {
  it('starts and ends steady; afterwards every lamp is on and the billboard isn\u2019t NEXUS\u2019s', () => {
    expect(lampState(-1)).toEqual({ outdoors: 1, lit: false, lamps: LATE_LAMPS.map(() => 0), ad: 1, adOurs: 0 });
    expect(lampState(Infinity)).toEqual({ outdoors: 1, lit: true, lamps: LATE_LAMPS.map(() => 1), ad: 0, adOurs: 1 });
    expect(lampState(LAMP_EVENTS.at(-1)![1])).toEqual(lampState(Infinity));
  });
  it('the bakes swap at the darkest moment, lamps come on in order, and nothing jumps or flickers', () => {
    expect(lampState(0.799).outdoors).toBeCloseTo(0.42, 2);
    expect(lampState(0.8).outdoors).toBeCloseTo(0.42, 2);
    const order = LAMP_EVENTS.filter(([n]) => n.startsWith('lamp:')).map(([, at]) => at);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    let turns = 0;
    let dir = 0;
    for (let e = 0, p = lampState(0); e < 4; e += 0.01) {
      const s = lampState(e);
      expect(Math.abs(s.outdoors - p.outdoors)).toBeLessThan(0.02);
      s.lamps.forEach((l, i) => expect(l).toBeGreaterThanOrEqual(p.lamps[i]!));
      const d = Math.sign(s.outdoors - p.outdoors);
      if (d && d !== dir) {
        turns++;
        dir = d;
      }
      p = s;
    }
    expect(turns).toBe(2); // down once, up once
  });
});
