/** Unit files: what a service is, as systemd reads it from /etc/systemd/system. */

export interface Unit {
  /** "pump.service" */
  name: string;
  path: string;
  /** The text it was read from: a different text on disk means "daemon-reload". */
  text: string;
  description: string | null;
  requires: string[];
  wants: string[];
  after: string[];
  /** Stopped and restarted together with these. */
  partOf: string[];
  type: 'simple' | 'oneshot';
  start: string[];
  user: string | null;
  folder: string | null;
  environment: [string, string][];
  remain: boolean;
  restart: string;
  /** Milliseconds between the end and the next start. */
  restartAfter: number;
  /** So many starts in so many ms, then systemd gives up. */
  burst: number;
  interval: number;
  /** How long it may take to end after SIGTERM. */
  patience: number;
  wantedBy: string[];
  /** Why it can't be used, if it can't. */
  bad: string | null;
  /** Lines systemd didn't understand: it says so in the journal and goes on without them. */
  odd: string[];
}

const KNOWN: Record<string, string[]> = {
  Unit: ['Description', 'Documentation', 'Requires', 'Wants', 'After', 'Before', 'PartOf', 'BindsTo', 'Conflicts', 'StartLimitBurst', 'StartLimitIntervalSec', 'ConditionPathExists', 'DefaultDependencies', 'OnFailure'],
  Service: ['Type', 'ExecStart', 'ExecStartPre', 'ExecStartPost', 'ExecStop', 'ExecReload', 'User', 'Group', 'WorkingDirectory', 'Environment', 'EnvironmentFile', 'RemainAfterExit', 'Restart', 'RestartSec', 'TimeoutStopSec', 'TimeoutStartSec', 'KillSignal', 'KillMode', 'StandardOutput', 'StandardError', 'SyslogIdentifier', 'Nice', 'PIDFile'],
  Install: ['WantedBy', 'RequiredBy', 'Also', 'Alias'],
};
const RESTART = new Set(['no', 'always', 'on-success', 'on-failure', 'on-abnormal', 'on-abort', 'on-watchdog']);

/** "1", "100ms", "1min 30s", "infinity" → milliseconds; null if it isn't a time. */
export function span(s: string): number | null {
  if (s.trim() === 'infinity') return Infinity;
  let ms = 0;
  let rest = s.trim();
  if (!rest) return null;
  while (rest) {
    const m = /^(\d+(?:\.\d+)?)\s*(us|ms|s|sec|seconds?|min|minutes?|m|h|hr|hours?|d|days?|w|weeks?)?\s*/.exec(rest);
    if (!m) return null;
    const u = m[2] ?? 's';
    ms += Number(m[1]) * (u === 'us' ? 0.001 : u === 'ms' ? 1 : u === 'm' || u.startsWith('min') ? 60_000 : u.startsWith('h') ? 3_600_000 : u.startsWith('d') ? 86_400_000 : u.startsWith('w') ? 604_800_000 : 1000);
    rest = rest.slice(m[0].length);
  }
  return ms;
}

const yes = (s: string | undefined) => /^(yes|true|on|1)$/i.test(s ?? '');

export function parseUnit(name: string, path: string, text: string): Unit {
  const values = new Map<string, string[]>();
  const odd: string[] = [];
  let section = '';
  // a backslash at the end of a line joins it with the next one
  const lines = text.replace(/\\\n/g, ' ').split('\n');
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const s = /^\[(.+)\]$/.exec(line);
    if (s) {
      section = s[1]!;
      if (!KNOWN[section] && !section.startsWith('X-')) odd.push(`${path}:${i + 1}: Unknown section '${section}'. Ignoring.`);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 0) {
      odd.push(`${path}:${i + 1}: Missing '=', ignoring line.`);
      continue;
    }
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (!section) {
      odd.push(`${path}:${i + 1}: Assignment outside of section. Ignoring.`);
      continue;
    }
    if (!KNOWN[section]) continue;
    if (!KNOWN[section]!.includes(key)) {
      odd.push(`${path}:${i + 1}: Unknown key name '${key}' in section '${section}', ignoring.`);
      continue;
    }
    const id = `${section}.${key}`;
    // an empty value forgets what came before
    if (!value) values.delete(id);
    else values.set(id, [...(values.get(id) ?? []), value]);
  }
  const all = (id: string) => values.get(id) ?? [];
  const last = (id: string) => all(id).at(-1);
  const names = (id: string) => all(id).flatMap((v) => v.split(/\s+/)).filter(Boolean);
  const time = (id: string, usual: number) => {
    const v = last(id);
    const t = v === undefined ? null : span(v);
    if (v !== undefined && t === null) odd.push(`${path}: Failed to parse ${id.split('.')[1]}= parameter '${v}', ignoring.`);
    return t ?? usual;
  };
  let restart = last('Service.Restart') ?? 'no';
  if (!RESTART.has(restart)) {
    odd.push(`${path}: Failed to parse service restart specifier, ignoring: ${restart}`);
    restart = 'no';
  }
  const type = last('Service.Type') === 'oneshot' ? 'oneshot' : 'simple';
  const start = all('Service.ExecStart');
  let bad: string | null = null;
  if (!start.length) bad = `${name}: Service has no ExecStart=, ExecStop=, or SuccessAction=. Refusing.`;
  else if (type !== 'oneshot' && start.length > 1) bad = `${name}: Service has more than one ExecStart= setting, which is only allowed for Type=oneshot services. Refusing.`;
  else if (type === 'oneshot' && restart === 'always') bad = `${name}: Service has Restart= set to either always or on-success, which isn't allowed for Type=oneshot services. Refusing.`;
  return {
    name, path, text, description: last('Unit.Description') ?? null,
    requires: [...names('Unit.Requires'), ...names('Unit.BindsTo')], wants: names('Unit.Wants'), after: names('Unit.After'), partOf: names('Unit.PartOf'),
    type, start, user: last('Service.User') ?? null, folder: last('Service.WorkingDirectory') ?? null,
    environment: all('Service.Environment').flatMap((v) => [...v.matchAll(/"([^"=]+)=([^"]*)"|([^\s=]+)=(\S*)/g)].map((m): [string, string] => [m[1] ?? m[3]!, m[2] ?? m[4]!])),
    remain: yes(last('Service.RemainAfterExit')), restart, restartAfter: time('Service.RestartSec', 100), burst: Number(last('Unit.StartLimitBurst') ?? 5) || 5,
    interval: time('Unit.StartLimitIntervalSec', 10_000), patience: time('Service.TimeoutStopSec', 90_000), wantedBy: [...names('Install.WantedBy'), ...names('Install.RequiredBy')], bad, odd,
  };
}

/** A command line in a unit file: words and quotes, but no shell: && and > are just words. */
export function splitWords(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s"']+))(?=\s|$)/g)) out.push((m[1] ?? m[2] ?? m[3]!).replace(/\\(.)/g, '$1'));
  return out;
}
