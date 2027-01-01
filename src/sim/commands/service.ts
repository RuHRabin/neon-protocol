/** systemctl and journalctl: the machine's services and what they have written down. */
import type { CommandContext, CommandSpec } from './types';
import type { Machine } from '../machine';
import type { Run } from '../shell/wait';
import { signalOf } from '../proc/signals';
import { endingText, Services, type Answer } from '../service/services';
import { LEVELS, type JournalEntry } from '../service/journal';
import type { Unit } from '../service/unit-file';
import { fingerprint, playKey } from '../network/keys';
import { helpText } from './manpages';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = (n: number) => String(n).padStart(2, '0');
const clock = (d: Date) => `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
const day = (d: Date) => `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
/** "Thu 2026-12-31 18:02:12 UTC" */
const longTime = (t: number) => {
  const d = new Date(t);
  return `${DAYS[d.getUTCDay()]} ${day(d)} ${clock(d)} UTC`;
};
/** "Dec 31 18:02:12" */
const logTime = (t: number) => {
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${two(d.getUTCDate())} ${clock(d)}`;
};

const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const D = 24 * H;

/** How long ago, in systemd's words. */
export function ago(ms: number): string {
  const n = Math.floor;
  const many = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  if (ms >= 365.25 * D) return `${many(n(ms / (365.25 * D)), 'year')} ${many(n((ms % (365.25 * D)) / (30.44 * D)), 'month')} ago`;
  if (ms >= 30.44 * D) return `${many(n(ms / (30.44 * D)), 'month')} ${many(n((ms % (30.44 * D)) / D), 'day')} ago`;
  if (ms >= 7 * D) return `${many(n(ms / (7 * D)), 'week')} ${many(n((ms % (7 * D)) / D), 'day')} ago`;
  if (ms >= 2 * D) return `${n(ms / D)} days ago`;
  if (ms >= 25 * H) return `1 day ${n((ms - D) / H)}h ago`;
  if (ms >= 6 * H) return `${n(ms / H)}h ago`;
  if (ms >= H) return `${n(ms / H)}h ${n((ms % H) / MIN)}min ago`;
  if (ms >= 5 * MIN) return `${n(ms / MIN)}min ago`;
  if (ms >= MIN) return `${n(ms / MIN)}min ${n((ms % MIN) / S)}s ago`;
  if (ms >= S) return `${n(ms / S)}s ago`;
  return ms >= 1 ? `${n(ms)}ms ago` : 'now';
}

/** A length of time: "7ms", "1min 2.345s", "3h 2min 5s". */
function lasting(ms: number): string {
  if (ms < 1) return '0';
  const out: string[] = [];
  let left = Math.floor(ms);
  for (const [size, name] of [[D, 'd'], [H, 'h'], [MIN, 'min']] as const) {
    if (left >= size) out.push(`${Math.floor(left / size)}${name}`);
    left %= size;
  }
  if (left >= S) out.push(`${left % S ? (left / S).toFixed(3) : left / S}s`);
  else if (left) out.push(`${left}ms`);
  return out.join(' ');
}

const paint = (on: boolean, code: string) => (s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);

const NO_INSTALL = `The unit files have no installation config (WantedBy=, RequiredBy=, UpheldBy=,
Also=, or Alias= settings in the [Install] section, and DefaultInstance= for
template units). This means they are not meant to be enabled or disabled using systemctl.
 
Possible reasons for having these kinds of units are:
• A unit may be statically enabled by being symlinked from another unit's
  .wants/, .requires/, or .upholds/ directory.
• A unit's purpose may be to act as a helper for some other unit which has
  a requirement dependency on it.
• A unit may be started when needed via activation (socket, path, timer,
  D-Bus, udev, scripted systemctl call, ...).
• In case of template units, the unit is meant to be enabled with some
  instance name specified.
`;
const NO_AUTH = 'Interactive authentication required.';
const SEE = (u: string) => `See system logs and 'systemctl status ${u}' for details.`;

const VERBS = ['list-units', 'list-unit-files', 'list-dependencies', 'status', 'show', 'cat', 'start', 'stop', 'restart', 'reload', 'try-restart', 'reload-or-restart', 'kill', 'enable', 'disable', 'reenable', 'mask', 'unmask', 'is-active', 'is-enabled', 'is-failed', 'reset-failed', 'daemon-reload', 'is-system-running'];
/** Verbs that change something: only root may. */
const DOING: Record<string, string> = { start: 'start', stop: 'stop', restart: 'restart', 'try-restart': 'restart', 'reload-or-restart': 'restart', reload: 'reload' };

const glob = (p: string) => new RegExp(`^${p.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

export const systemctl: CommandSpec = {
  name: 'systemctl', builtin: false, act: 5,
  summary: 'look after the machine’s services',
  usage: 'systemctl [status|start|stop|restart|enable|disable] UNIT...',
  *run(ctx): Run {
    const { sh } = ctx;
    const m = sh.machine;
    const sv = m.services;
    if (ctx.argv.includes('--help') || ctx.argv.includes('-h')) {
      ctx.out(helpText('systemctl'));
      return 0;
    }
    if (!sv) {
      ctx.err('System has not been booted with systemd as init system (PID 1). Can\'t operate.\nFailed to connect to bus: Host is down\n');
      return 1;
    }
    const names: string[] = [];
    const o = { now: false, all: false, failed: false, legend: true, quiet: false, value: false, props: [] as string[], state: null as string[] | null, lines: 10, signal: 'TERM' };
    const args = ctx.argv.slice(1);
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      const eq = a.startsWith('--') ? a.indexOf('=') : -1;
      const key = eq > 0 ? a.slice(0, eq) : a;
      const value = () => (eq > 0 ? a.slice(eq + 1) : (args[++i] ?? ''));
      if (key === '--now') o.now = true;
      else if (key === '--all' || key === '-a') o.all = true;
      else if (key === '--failed') o.failed = true;
      else if (key === '--no-legend') o.legend = false;
      else if (key === '--quiet' || key === '-q') o.quiet = true;
      else if (key === '--value') o.value = true;
      else if (key === '--no-pager' || key === '--full' || key === '-l' || key === '--system' || key === '--no-block' || key === '--plain') continue;
      else if (key === '--type' || key === '-t') value();
      else if (key === '--state') o.state = value().split(',');
      else if (key === '--property' || key === '-p') o.props.push(...value().split(','));
      else if (key === '--lines' || key === '-n') o.lines = Number(value()) || 0;
      else if (key === '--signal' || key === '-s') o.signal = value();
      else if (/^-n\d+$/.test(a)) o.lines = Number(a.slice(2));
      else if (/^-p./.test(a)) o.props.push(...a.slice(2).split(','));
      else if (a.startsWith('--')) {
        ctx.err(`systemctl: unrecognized option '${key}'\n`);
        return 1;
      } else if (/^-./.test(a)) {
        ctx.err(`systemctl: invalid option -- '${a[1]}'\n`);
        return 1;
      } else names.push(a);
    }
    const verb = names.shift() ?? 'list-units';
    if (!VERBS.includes(verb)) {
      ctx.err(`Unknown command verb '${verb}'${near(verb)}\n`);
      return 1;
    }
    const units = names.map((n) => Services.full(n));
    const colour = ctx.isTTY;
    const root = sh.uid === 0;
    const warnChanged = (u: Unit) => {
      if (sv.changed(u)) ctx.err(`${paint(colour, '1;33')('Warning:')} The unit file, source configuration file or drop-ins of ${u.name} changed on disk. Run 'systemctl daemon-reload' to reload units.\n`);
    };

    switch (verb) {
      case 'list-units':
        return listUnits(ctx, sv, names, o);
      case 'list-unit-files': {
        const pick = names.map(glob);
        const all = sv.files().filter((u) => !pick.length || pick.some((p) => p.test(u.name)));
        const rows = all.map((u) => [u.name, enabledState(sv, u), u.wantedBy.length ? 'enabled' : '-']);
        const w = [0, 1].map((i) => Math.max(...[['UNIT FILE', 'STATE'], ...rows].map((r) => r[i]!.length)));
        const line = (r: string[]) => `${r[0]!.padEnd(w[0]!)} ${r[1]!.padEnd(w[1]!)} ${r[2]}\n`;
        if (o.legend) ctx.out(line(['UNIT FILE', 'STATE', 'PRESET']));
        rows.forEach((r) => ctx.out(line(r)));
        if (o.legend) ctx.out(`\n${rows.length} unit files listed.\n`);
        return 0;
      }
      case 'is-system-running': {
        const bad = [...sv.states.values()].some((s) => s.active === 'failed');
        ctx.out(bad ? 'degraded\n' : 'running\n');
        return bad ? 1 : 0;
      }
      case 'daemon-reload':
        if (!root) {
          ctx.err(`Reload daemon failed: ${NO_AUTH}\n`);
          return 1;
        }
        sv.reload();
        return 0;
      case 'status':
        if (!units.length) return overview(ctx, m, sv);
        break;
      case 'reset-failed':
        if (!units.length) {
          if (!root) {
            ctx.err(`Failed to reset failed units: ${NO_AUTH}\n`);
            return 1;
          }
          for (const n of sv.states.keys()) sv.resetFailed(n);
          return 0;
        }
        break;
      default:
        if (!units.length) {
          ctx.err('Too few arguments.\n');
          return 1;
        }
    }

    let status = 0;
    if (verb === 'is-active' || verb === 'is-failed') {
      const want = verb === 'is-active' ? ['active', 'reloading'] : ['failed'];
      let hit = false;
      for (const n of units) {
        const s = sv.state(n).active;
        if (!o.quiet) ctx.out(`${s}\n`);
        if (want.includes(s)) hit = true;
        else status = sv.unit(n) ? (verb === 'is-active' ? 3 : 1) : 4;
      }
      return hit ? 0 : status;
    }
    if (verb === 'is-enabled') {
      let hit = false;
      for (const n of units) {
        const u = sv.unit(n);
        const s = u ? enabledState(sv, u) : 'not-found';
        if (!o.quiet) ctx.out(`${s}\n`);
        if (s === 'enabled' || s === 'static') hit = true;
        else status = u ? 1 : 4;
      }
      return hit ? 0 : status;
    }
    if (verb === 'enable' || verb === 'disable' || verb === 'reenable') return yield* enable(ctx, sv, units, verb, o.now);
    if (verb === 'mask' || verb === 'unmask') {
      if (verb === 'unmask') return 0;
      ctx.err(root ? `Failed to mask unit: File /etc/systemd/system/${units[0]} already exists.\n` : `Failed to mask unit: ${NO_AUTH}\n`);
      return 1;
    }
    if (verb === 'cat') {
      let first = true;
      for (const n of units) {
        const u = sv.unit(n);
        if (!u) {
          ctx.err(`No files found for ${n}.\n`);
          status = 1;
          continue;
        }
        if (!first) ctx.out('\n');
        first = false;
        const text = m.vfs.exists(u.path) ? m.vfs.readFile(u.path) : u.text;
        ctx.out(`${paint(colour, '1;34')(`# ${u.path}`)}\n${text}${text.endsWith('\n') ? '' : '\n'}`);
        warnChanged(u);
      }
      return status;
    }
    if (verb === 'show') {
      units.forEach((n, i) => {
        if (i) ctx.out('\n');
        show(ctx, sv, n, o.props, o.value);
      });
      return 0;
    }
    if (verb === 'list-dependencies') {
      for (const n of units) {
        const u = sv.unit(n);
        ctx.out(`${n}\n`);
        const needs = [...(u?.requires ?? []), ...(u?.wants ?? [])].sort();
        const dot = (x: string) => (sv.state(x).active === 'active' ? paint(colour, '1;32')('●') : sv.state(x).active === 'failed' ? paint(colour, '1;31')('×') : '○');
        [...needs, 'system.slice'].forEach((x, i, a) => ctx.out(`${x === 'system.slice' ? paint(colour, '1;32')('●') : dot(x)} ${i === a.length - 1 ? '└─' : '├─'}${x}\n`));
      }
      return 0;
    }
    if (verb === 'status') {
      units.forEach((n, i) => {
        const u = sv.unit(n);
        if (!u && sv.state(n).active === 'inactive') {
          ctx.err(`Unit ${n} could not be found.\n`);
          status = 4;
          return;
        }
        if (i) ctx.out('\n');
        statusOf(ctx, m, sv, n, u, o.lines);
        if (u) warnChanged(u);
        const s = sv.state(n);
        if (s.active !== 'active' && status !== 4) status = 3;
      });
      return status;
    }

    // ---- verbs that change something
    if (verb === 'kill' || verb === 'reset-failed') {
      for (const n of units) {
        const what = verb === 'kill' ? `Failed to kill unit ${n}` : `Failed to reset failed state of unit ${n}`;
        if (!root) ctx.err(`${what}: ${NO_AUTH}\n`);
        else if (verb === 'reset-failed') {
          if (sv.unit(n)) {
            sv.resetFailed(n);
            continue;
          }
          ctx.err(`${what}: Unit ${n} not loaded.\n`);
        } else if (!sv.processes(n).length) ctx.err(`${what}: Unit ${n} not loaded.\n`);
        else {
          const sig = signalOf(o.signal);
          if (sig === null) {
            ctx.err(`Failed to parse signal string ${o.signal}.\n`);
            return 1;
          }
          for (const p of sv.processes(n)) m.procs.signal(p.pid, sig, sh.cred);
          continue;
        }
        status = 1;
      }
      return status;
    }
    const doing = DOING[verb]!;
    if (!root) {
      for (const n of units) ctx.err(`Failed to ${doing} ${n}: ${NO_AUTH}\n${SEE(n)}\n`);
      return 1;
    }
    for (const n of units) {
      const u = sv.unit(n);
      if (u && verb !== 'reload') warnChanged(u);
      if (verb === 'stop') {
        if (!u && sv.state(n).active === 'inactive') {
          ctx.err(`Failed to stop ${n}: Unit ${n} not loaded.\n`);
          status = 5;
          continue;
        }
        sv.stop(n);
        if (sv.state(n).active === 'deactivating') yield { kind: 'until', ready: () => sv.state(n).active !== 'deactivating' };
        continue;
      }
      if (verb === 'reload') {
        if (!u) {
          ctx.err(`Failed to reload ${n}: Unit ${n} not found.\n`);
          status = 5;
        } else {
          ctx.err(`Failed to reload ${n}: Job type reload is not applicable for unit ${n}.\n`);
          status = 3;
        }
        continue;
      }
      if (verb === 'try-restart' && sv.state(n).active !== 'active') continue;
      const a: Answer = verb === 'start' ? sv.start(n) : yield* sv.restart(n);
      if ('unit' in a && !('failed' in a) && sv.state(n).active === 'activating' && sv.state(n).sub === 'start') {
        // a oneshot service: systemctl waits until its work is done
        yield { kind: 'until', ready: () => sv.state(n).sub !== 'start' };
      }
      const code = report(ctx, n, a, doing, sv);
      if (code) status = code;
    }
    return status;
  },
};

function near(verb: string): string {
  // the verb that takes the fewest changes
  const steps = (a: string, b: string) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
      row = next;
    }
    return row.at(-1)!;
  };
  const best = [...VERBS, 'cancel', 'edit', 'halt', 'poweroff', 'reboot'].map((v) => [steps(verb, v), v] as const).sort((a, b) => a[0] - b[0])[0]!;
  return best[0] <= 5 ? `, did you mean '${best[1]}'?` : '.';
}

/** What systemctl says after a start; returns its exit status. */
function report(ctx: CommandContext, n: string, a: Answer, doing: string, sv: Services): number {
  if ('error' in a) {
    ctx.err(`Failed to ${doing} ${n}: ${a.error}\n`);
    return a.error.includes('bad unit') ? 1 : 5;
  }
  const failed = 'failed' in a ? a.failed : a.unit.type === 'oneshot' && sv.state(n).active === 'failed' ? 'exit' : null;
  if (!failed) return 0;
  if (failed === 'dependency') ctx.err(`A dependency job for ${n} failed. See 'journalctl -xe' for details.\n`);
  else ctx.err(`Job for ${n} failed because ${failed === 'signal' ? 'a fatal signal was delivered to the control process' : 'the control process exited with error code'}.\nSee "systemctl status ${n}" and "journalctl -xeu ${n}" for details.\n`);
  return 1;
}

const enabledState = (sv: Services, u: Unit) => (u.wantedBy.length ? (sv.enabled.has(u.name) ? 'enabled' : 'disabled') : 'static');

function* enable(ctx: CommandContext, sv: Services, units: string[], verb: string, now: boolean): Run {
  const on = verb !== 'disable';
  const word = on ? 'enable' : 'disable';
  if (ctx.sh.uid !== 0) {
    ctx.err(`Failed to ${word} unit: ${NO_AUTH}\n`);
    return 1;
  }
  const found: Unit[] = [];
  for (const n of units) {
    const u = sv.unit(n);
    if (!u) {
      ctx.err(`Failed to ${word} unit: Unit file ${n} does not exist.\n`);
      return 1;
    }
    found.push(u);
  }
  if (found.every((u) => !u.wantedBy.length)) ctx.err(NO_INSTALL);
  for (const u of found) {
    if (!u.wantedBy.length) continue;
    const had = sv.enabled.has(u.name);
    for (const t of u.wantedBy) {
      const link = `/etc/systemd/system/${t}.wants/${u.name}`;
      if (on && !had) ctx.err(`Created symlink ${link} → ${u.path}.\n`);
      if (!on && had) ctx.err(`Removed "${link}".\n`);
    }
    if (on) sv.enabled.add(u.name);
    else sv.enabled.delete(u.name);
  }
  let status = 0;
  if (now) {
    for (const u of found) {
      if (on) status = report(ctx, u.name, sv.start(u.name), 'start', sv) || status;
      else {
        sv.stop(u.name);
        if (sv.state(u.name).active === 'deactivating') yield { kind: 'until', ready: () => sv.state(u.name).active !== 'deactivating' };
      }
    }
  }
  return status;
}

function listUnits(ctx: CommandContext, sv: Services, patterns: string[], o: { all: boolean; failed: boolean; legend: boolean; state: string[] | null }): number {
  const pick = patterns.map(glob);
  const state = o.failed ? ['failed'] : o.state;
  const rows = sv.files()
    .map((u) => ({ u, s: sv.state(u.name) }))
    .filter(({ u, s }) => (o.all ? s.run > 0 || s.active !== 'inactive' : s.active !== 'inactive') && (!pick.length || pick.some((p) => p.test(u.name))) && (!state || state.includes(s.active) || state.includes(s.sub)))
    .map(({ u, s }) => [u.name, u.bad ? 'bad-setting' : 'loaded', s.active, s.sub, u.description ?? u.name]);
  const heads = ['UNIT', 'LOAD', 'ACTIVE', 'SUB', 'DESCRIPTION'];
  const w = heads.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const c = ctx.isTTY;
  const red = paint(c, '1;31');
  const line = (r: string[]) => r.map((x, i) => (i === 4 ? x : x.padEnd(w[i]!)));
  if (o.legend) ctx.out(`  ${paint(c, '1')(line(heads).join(' '))}\n`);
  for (const r of rows) {
    const [name, load, active, sub, text] = line(r) as [string, string, string, string, string];
    ctx.out(r[2] === 'failed' ? `${red('●')} ${red(name)} ${load} ${red(active)} ${red(sub)} ${text}\n` : `  ${name} ${load} ${active} ${sub} ${text}\n`);
  }
  if (!o.legend) return 0;
  const grey = paint(c, '90');
  if (rows.length) {
    ctx.out(`\n${grey('Legend: LOAD   → Reflects whether the unit definition was properly loaded.')}\n${grey('        ACTIVE → The high-level unit activation state, i.e. generalization of SUB.')}\n${grey('        SUB    → The low-level unit activation state, values depend on unit type.')}\n`);
  }
  ctx.out(`\n${paint(c, '1')(`${rows.length} loaded units listed.`)}`);
  if (state) ctx.out('\n');
  else ctx.out(`${o.all ? '' : ` ${grey('Pass --all to see loaded but inactive units, too.')}`}\n${grey("To show all installed unit files use 'systemctl list-unit-files'.")}\n`);
  return 0;
}

function statusOf(ctx: CommandContext, m: Machine, sv: Services, name: string, u: Unit | null, lines: number): void {
  const s = sv.state(name);
  const c = ctx.isTTY;
  const green = paint(c, '1;32');
  const red = paint(c, '1;31');
  const yellow = paint(c, '1;33');
  const dot = s.active === 'active' ? green('●') : s.active === 'failed' ? red('×') : s.active === 'inactive' ? '○' : green('●');
  ctx.out(`${dot} ${u ? sv.title(u) : name}\n`);
  if (!u) ctx.out(`     Loaded: ${red('not-found')} (Reason: Unit ${name} not found.)\n`);
  else if (u.bad) ctx.out(`     Loaded: ${red('bad-setting')} (Reason: Unit ${name} has a bad unit file setting.)\n`);
  else {
    const e = enabledState(sv, u);
    ctx.out(`     Loaded: loaded (${u.path}; ${e === 'enabled' ? green(e) : e === 'disabled' ? yellow(e) : e}${u.wantedBy.length ? `; preset: ${green('enabled')}` : ''})\n`);
  }
  const since = ` since ${longTime(s.since)}; ${ago(m.now() - s.since)}`;
  const word = s.active === 'active' ? green(`active (${s.sub})`) : s.active === 'failed' ? `${red('failed')} (Result: ${s.result})` : s.active === 'inactive' ? 'inactive (dead)' : `${green(s.active)} (${s.sub})`;
  ctx.out(`     Active: ${word}${s.active === 'inactive' ? '' : since}\n`);
  const { last } = s;
  if (s.active === 'failed' && last?.ending && u?.type !== 'oneshot') ctx.out(`   Duration: ${lasting(Math.max(1, last.to - last.from))}\n`);
  if (last?.ending && (s.active === 'failed' || s.sub === 'exited' || s.sub === 'auto-restart')) {
    const e = endingText(last.ending, false);
    const bad = last.ending.signal || last.ending.code ? red : (x: string) => x;
    ctx.out(`    Process: ${last.pid} ExecStart=${last.command} ${bad(`(${e})`)}\n   Main PID: ${last.pid} (${e})\n`);
  }
  const procs = sv.processes(name);
  if (procs.length) {
    const main = procs.find((p) => p.pid === s.main) ?? procs[0]!;
    const kb = procs.reduce((a, p) => a + p.rss, 0) / 6;
    const size = (k: number) => (k < 1024 ? `${k.toFixed(1)}K` : k < 1024 * 1024 ? `${(k / 1024).toFixed(1)}M` : `${(k / 1024 / 1024).toFixed(1)}G`);
    const used = procs.reduce((a, p) => a + m.procs.usedBy(p), 0);
    ctx.out(`   Main PID: ${main.pid} (${main.name})\n      Tasks: ${procs.length} (limit: ${Math.round(m.hardware.memory / 1750)})\n     Memory: ${size(kb)} (peak: ${size(kb * 1.3)})\n        CPU: ${lasting(Math.max(3, used))}\n     CGroup: /system.slice/${name}\n`);
    procs.forEach((p, i) => ctx.out(`             ${i === procs.length - 1 ? '└─' : '├─'}${paint(c, '90')(`${p.pid} ${p.command}`)}\n`));
  }
  if (!readsJournal(ctx) || !lines || s.sub === 'auto-restart') return;
  const mine = sv.journal.entries.filter((e) => e.unit === name && e.boot === 0 && (s.active === 'inactive' || e.run === s.run)).slice(-lines);
  if (mine.length) ctx.out(`\n${mine.map((e) => entryLine(e, m.hostname, c)).join('')}`);
}

function overview(ctx: CommandContext, m: Machine, sv: Services): number {
  const failed = [...sv.states.values()].filter((s) => s.active === 'failed').length;
  const c = ctx.isTTY;
  const word = failed ? paint(c, '1;31')('degraded') : paint(c, '1;32')('running');
  ctx.out(`${failed ? paint(c, '1;31')('●') : paint(c, '1;32')('●')} ${m.hostname}\n    State: ${word}\n    Units: ${sv.files().length + 131} loaded (incl. loaded aliases)\n     Jobs: 0 queued\n   Failed: ${failed} units\n    Since: ${longTime(m.booted)}; ${ago(m.now() - m.booted)}\n  systemd: 255.4\n   CGroup: /\n           ├─init.scope\n           │ └─1 ${m.procs.get(1)!.command}\n           └─system.slice\n`);
  const running = sv.files().filter((u) => sv.processes(u.name).length);
  running.forEach((u, i) => {
    const end = i === running.length - 1;
    ctx.out(`             ${end ? '└─' : '├─'}${u.name}\n`);
    const ps = sv.processes(u.name);
    ps.forEach((p, k) => ctx.out(`             ${end ? '  ' : '│ '}${k === ps.length - 1 ? '└─' : '├─'}${p.pid} ${p.command}\n`));
  });
  return 0;
}

function show(ctx: CommandContext, sv: Services, name: string, props: string[], value: boolean): void {
  const u = sv.unit(name);
  const s = sv.state(name);
  const all: [string, string][] = [
    ['Type', u?.type ?? 'simple'], ['Restart', u?.restart ?? 'no'], ['MainPID', String(s.main ?? 0)], ['NRestarts', String(s.restarts)], ['Result', s.result], ['ExecMainPID', String(s.last?.pid ?? 0)], ['ExecMainStatus', String(s.last?.ending?.signal ?? s.last?.ending?.code ?? 0)],
    ['ExecStart', u?.start[0] ?? ''], ['User', u?.user ?? ''], ['Id', name], ['Names', name], ['Requires', [...(u?.requires ?? []), 'system.slice'].join(' ')], ['WantedBy', sv.enabled.has(name) ? (u?.wantedBy ?? []).join(' ') : ''], ['After', (u?.after ?? []).join(' ')],
    ['Description', u?.description ?? name], ['LoadState', u ? (u.bad ? 'bad-setting' : 'loaded') : 'not-found'], ['ActiveState', s.active], ['SubState', s.sub], ['FragmentPath', u?.path ?? ''], ['UnitFileState', u ? enabledState(sv, u) : ''],
  ];
  for (const [k, v] of all) if (!props.length || props.includes(k)) ctx.out(value ? `${v}\n` : `${k}=${v}\n`);
}

// ------------------------------------------------------------------------------ journalctl

/** root and the groups adm and systemd-journal may read what services say. */
function readsJournal(ctx: CommandContext): boolean {
  const { sh } = ctx;
  return sh.uid === 0 || sh.cred.gids.some((g) => ['adm', 'systemd-journal', 'wheel'].includes(sh.machine.users.groupName(g)));
}

function entryLine(e: JournalEntry, host: string | null, colour: boolean, mode = 'short'): string {
  const text = colour && e.prio <= 3 ? paint(true, '1;31')(e.text) : colour && e.prio === 4 ? paint(true, '1;33')(e.text) : colour && e.prio === 5 ? paint(true, '1')(e.text) : e.text;
  if (mode === 'cat') return `${text}\n`;
  const d = new Date(e.t);
  const time = mode === 'short-iso' ? `${day(d)}T${clock(d)}+00:00` : mode === 'short-full' ? longTime(e.t) : logTime(e.t);
  return `${time} ${host === null ? '' : `${host} `}${e.ident}[${e.pid}]: ${text}\n`;
}

/** "today", "10 min ago", "2089-11-02 23:40", "03:15" → a moment; null if it can't be understood. */
export function moment(s: string, now: number): number | null {
  const t = s.trim();
  const midnight = Math.floor(now / D) * D;
  if (t === 'now') return now;
  if (t === 'today') return midnight;
  if (t === 'yesterday') return midnight - D;
  if (t === 'tomorrow') return midnight + D;
  const rel = /^(-?)((?:\d+\s*[a-z]+\s*)+?)(\s*ago)?$/.exec(t);
  if (rel && (rel[1] || rel[3])) {
    let ms = 0;
    for (const [, n, u] of rel[2]!.matchAll(/(\d+)\s*([a-z]+)/g)) {
      const size = /^s(ec(ond)?s?)?$/.test(u!) ? S : /^m(in(ute)?s?)?$/.test(u!) ? MIN : /^h(r|our)?s?$/.test(u!) ? H : /^d(ay)?s?$/.test(u!) ? D : /^w(eek)?s?$/.test(u!) ? 7 * D : null;
      if (size === null) return null;
      ms += Number(n) * size;
    }
    return now - ms;
  }
  const abs = /^(?:(\d{4})-(\d\d?)-(\d\d?))?(?:(?:^|\s+|T)(\d\d?):(\d\d)(?::(\d\d))?)?$/.exec(t);
  if (!abs || (!abs[1] && !abs[4])) return null;
  const base = abs[1] ? Date.UTC(Number(abs[1]), Number(abs[2]) - 1, Number(abs[3])) : midnight;
  return base + Number(abs[4] ?? 0) * H + Number(abs[5] ?? 0) * MIN + Number(abs[6] ?? 0) * S;
}

export const journalctl: CommandSpec = {
  name: 'journalctl', builtin: false, act: 5,
  summary: 'read what services have written down',
  usage: 'journalctl [-u UNIT] [-n LINES] [-p LEVEL] [-b] [-f]',
  *run(ctx): Run {
    const { sh } = ctx;
    const m = sh.machine;
    const sv = m.services;
    if (ctx.argv.includes('--help') || ctx.argv.includes('-h')) {
      ctx.out(helpText('journalctl'));
      return 0;
    }
    if (!sv) {
      ctx.err('No journal files were found.\n-- No entries --\n');
      return 0;
    }
    const o = { units: [] as string[], idents: [] as string[], pids: [] as number[], lines: null as number | null, reverse: false, follow: false, quiet: false, mode: 'short', from: 0, to: 7, since: -Infinity, until: Infinity, boot: null as number | null, grep: null as RegExp | null, host: true, boots: false };
    const args = ctx.argv.slice(1);
    const bad = (t: string) => {
      ctx.err(`${t}\n`);
      return 1;
    };
    const now = m.now();
    // -xeu UNIT: letters can stand together, the last one may take a value
    const TAKES = 'uUnptgoS';
    const LONG: Record<string, string> = { unit: 'u', lines: 'n', priority: 'p', identifier: 't', grep: 'g', output: 'o', since: 'S', until: 'U', boot: 'b', reverse: 'r', follow: 'f', quiet: 'q', 'pager-end': 'e', catalog: 'x', dmesg: 'k', 'no-pager': '.', 'no-hostname': 'h', 'no-full': '.', full: '.', all: 'a', system: '.', 'no-tail': '.', 'list-boots': 'B' };
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      const opts: [string, string | null][] = [];
      if (a.startsWith('--')) {
        const eq = a.indexOf('=');
        const key = eq < 0 ? a.slice(2) : a.slice(2, eq);
        const c = LONG[key];
        if (!c) return bad(`journalctl: unrecognized option '--${key}'`);
        const needs = TAKES.includes(c);
        const v = eq >= 0 ? a.slice(eq + 1) : needs ? (args[++i] ?? null) : null;
        if (needs && v === null) return bad(`journalctl: option '--${key}' requires an argument`);
        opts.push([c, v]);
      } else if (/^-./.test(a)) {
        for (let k = 1; k < a.length; k++) {
          const c = a[k]!;
          if (!'uUnptgoSbrfqexkalm'.includes(c)) return bad(`journalctl: invalid option -- '${c}'`);
          if (c === 'n' || c === 'b') {
            // the number is optional
            const rest = a.slice(k + 1);
            const next = args[i + 1];
            if (rest && /^[-+]?\w+$/.test(rest) && (c === 'n' || /^[-+]?\d+$/.test(rest))) {
              opts.push([c, rest]);
              break;
            }
            if (!rest && next !== undefined && (c === 'n' ? /^(\d+|all)$/ : /^-?\d+$/).test(next)) {
              opts.push([c, next]);
              i++;
            } else opts.push([c, null]);
            continue;
          }
          if (!TAKES.includes(c)) {
            opts.push([c, null]);
            continue;
          }
          const v = a.slice(k + 1) || args[++i];
          if (v === undefined) return bad(`journalctl: option requires an argument -- '${c}'`);
          opts.push([c, v]);
          break;
        }
      } else if (/^_PID=\d+$/.test(a)) o.pids.push(Number(a.slice(5)));
      else if (/^_SYSTEMD_UNIT=/.test(a)) o.units.push(Services.full(a.slice(14)));
      else return bad(`Failed to add match '${a}': Invalid argument`);
      for (const [c, v] of opts) {
        if (c === 'u') o.units.push(Services.full(v!));
        else if (c === 't') o.idents.push(v!);
        else if (c === 'n') {
          if (v !== null && v !== 'all' && !/^\d+$/.test(v)) return bad(`Failed to parse lines '${v}'.`);
          o.lines = v === 'all' ? null : Number(v ?? 10);
        } else if (c === 'e') o.lines ??= 1000;
        else if (c === 'r') o.reverse = true;
        else if (c === 'f') o.follow = true;
        else if (c === 'q') o.quiet = true;
        else if (c === 'h') o.host = false;
        else if (c === 'k') o.idents.push('kernel');
        else if (c === 'B') o.boots = true;
        else if (c === 'b') o.boot = Number(v ?? 0);
        else if (c === 'o') {
          if (!['short', 'cat', 'short-iso', 'short-full'].includes(v!)) return bad(`Unknown output format '${v}'.`);
          o.mode = v!;
        } else if (c === 'p') {
          const parts = v!.split('..');
          const level = (x: string) => (/^[0-7]$/.test(x) ? Number(x) : LEVELS.indexOf(x === 'error' ? 'err' : x === 'warn' ? 'warning' : x));
          const ls = parts.map(level);
          const wrong = ls.indexOf(-1);
          if (wrong >= 0) return bad(`Unknown log level ${parts[wrong]}`);
          o.from = ls.length > 1 ? Math.min(...ls) : 0;
          o.to = Math.max(...ls);
        } else if (c === 'S' || c === 'U') {
          const t = moment(v!, now);
          if (t === null) return bad(`Failed to parse timestamp: ${v}`);
          if (c === 'S') o.since = t;
          else o.until = t;
        } else if (c === 'g') {
          try {
            o.grep = new RegExp(v!, /[A-Z]/.test(v!) ? '' : 'i');
          } catch {
            return bad(`Bad pattern "${v}": invalid`);
          }
        }
      }
    }
    if (!readsJournal(ctx)) {
      if (!o.quiet) {
        ctx.out('-- No entries --\n');
        ctx.err("Hint: You are currently not seeing messages from other users and the system.\n      Users in groups 'adm', 'systemd-journal' can see all messages.\n      Pass -q to turn off this notice.\n");
      }
      return 0;
    }
    const { journal } = sv;
    const bootId = (b: number) => [...fingerprint(playKey(`boot ${b} ${m.hostKey}`))].map((x) => x.charCodeAt(0).toString(16)).join('').slice(14, 46);
    if (o.boots) {
      const boots = [...new Set(journal.entries.map((e) => e.boot))].sort((a, b) => a - b);
      ctx.out('IDX BOOT ID                          FIRST ENTRY                 LAST ENTRY\n');
      for (const b of boots) {
        const of = journal.entries.filter((e) => e.boot === b);
        ctx.out(`${String(b).padStart(3)} ${bootId(b)} ${longTime(of[0]!.t)} ${longTime(of.at(-1)!.t)}\n`);
      }
      return 0;
    }
    const wanted = (e: JournalEntry) =>
      (!o.units.length || (e.unit !== null && o.units.includes(e.unit))) && (!o.idents.length || o.idents.includes(e.ident)) && (!o.pids.length || o.pids.includes(e.pid)) &&
      e.prio >= o.from && e.prio <= o.to && e.t >= o.since && e.t <= o.until && (o.boot === null || e.boot === o.boot) && (!o.grep || o.grep.test(e.text));
    let list = journal.entries.filter(wanted);
    const n = o.lines ?? (o.follow ? 10 : null);
    if (n !== null) list = n ? list.slice(-n) : [];
    if (o.reverse) list.reverse();
    const print = (e: JournalEntry) => entryLine(e, o.host ? m.hostname : null, ctx.isTTY, o.mode);
    if (!list.length && !o.follow) {
      if (!o.quiet && o.mode !== 'cat') ctx.out('-- No entries --\n');
      return o.grep ? 1 : 0;
    }
    let boot = list[0]?.boot;
    let out = '';
    for (const e of list) {
      if (e.boot !== boot && o.mode !== 'cat') out += `${paint(ctx.isTTY, '1')(`-- Boot ${bootId(e.boot)} --`)}\n`;
      boot = e.boot;
      out += print(e);
    }
    ctx.out(out);
    if (!o.follow) return 0;
    // new lines as they come, until Ctrl+C
    let seen = journal.entries.at(-1);
    for (;;) {
      yield { kind: 'until', ready: () => journal.entries.at(-1) !== seen };
      const from = seen ? journal.entries.indexOf(seen) + 1 : 0;
      seen = journal.entries.at(-1);
      for (const e of journal.entries.slice(from)) if (wanted(e)) ctx.out(print(e));
    }
  },
};
