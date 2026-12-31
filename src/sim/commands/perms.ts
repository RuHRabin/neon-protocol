/**
 * The Security Facility act's commands: chmod chown chgrp, whoami id groups, sudo.
 * Wording and behaviour match GNU coreutils 9.4 and sudo 1.9.15 in C.UTF-8, checked against the
 * real tools run as ordinary users (tests/unit/fixtures/permissions.json).
 *
 * Deliberate differences (docs/COMMANDS.md): sudo never asks for a password, because NeonOS
 * terminals can't answer questions; sudo -i and -s (a root shell) are refused; chmod -R and
 * chown -R go through folders in name order.
 */
import { isSimError, SimError, STRERROR, type ErrCode } from '../errors';
import { Vfs, type Stat } from '../vfs';
import type { SudoRule } from '../machine';
import type { CommandContext, CommandSpec } from './types';
import { getopt } from './getopt';
import { helpText } from './manpages';
import { permString } from './format';
import { applyMode, parseMode } from './modes';
import { fnmatch } from './patterns';
import { joinShown } from './files';
import { programAt } from '../shell/exec';
import type { Run } from '../shell/wait';
import { cSort } from '../shell/expand';

const q = (s: string) => `'${s}'`;
const curly = (s: string) => `‘${s}’`;
const tryHelp = (name: string) => `Try '${name} --help' for more information.\n`;
const octal = (m: number) => m.toString(8).padStart(4, '0');

function code(e: unknown): ErrCode {
  if (isSimError(e)) return e.code;
  throw e;
}

// ------------------------------------------------------------------ chmod, chown, chgrp

interface Walker {
  name: string;
  recursive: boolean;
  quiet: boolean;
  verbose: boolean;
  /** Change one entry. Returns false when it failed (already reported). */
  change(shown: string, abs: string, st: Stat): boolean;
  /** chown goes through a folder's contents before the folder itself, chmod after it. */
  contentsFirst: boolean;
}

function walkAll(ctx: CommandContext, operands: string[], w: Walker): number {
  const vfs = ctx.sh.machine.vfs;
  const cred = ctx.sh.cred;
  let ok = true;
  const fail = (msg: string) => {
    if (!w.quiet) ctx.err(`${w.name}: ${msg}\n`);
    ok = false;
  };
  const visit = (shown: string, abs: string) => {
    let st: Stat;
    try {
      if (shown === '') throw new SimError('ENOENT');
      st = vfs.stat(abs, cred);
    } catch (e) {
      fail(`cannot access ${q(shown)}: ${STRERROR[code(e)]}`);
      if (w.verbose && w.name === 'chmod') ctx.out(`${q(shown)} could not be accessed\n`);
      return;
    }
    const self = () => (ok = w.change(shown, abs, st) && ok);
    if (!w.contentsFirst) self();
    if (w.recursive && st.type === 'dir') {
      let names: string[] = [];
      try {
        names = vfs.readdir(abs, cred).sort(cSort);
      } catch (e) {
        fail(`cannot read directory ${q(shown)}: ${STRERROR[code(e)]}`);
      }
      for (const n of names) visit(joinShown(shown, n), abs === '/' ? `/${n}` : `${abs}/${n}`);
    }
    if (w.contentsFirst) self();
  };
  for (const op of operands) visit(op, vfs.locate(ctx.sh.cwd, op, cred));
  return ok ? 0 : 1;
}

const WALK_FLAGS = { flags: 'Rcfv', long: { recursive: 'R', changes: 'c', quiet: 'f', silent: 'f', verbose: 'v' } };

export const chmod: CommandSpec = {
  name: 'chmod',
  builtin: false,
  summary: 'change who may read, write and run a file',
  usage: 'chmod [OPTION]... MODE FILE...',
  act: 3,
  run(ctx) {
    // "-x", "-rwx": a mode that takes permissions away, not options
    const taken: string[] = [];
    const args = ctx.argv.slice(1).filter((a, i, all) => {
      const isMode = /^-[rwxXstugoa0-7,+=][-rwxXstugoa0-7,+=]*$/.test(a) && !all.slice(0, i).includes('--');
      if (isMode) taken.push(a);
      return !isMode;
    });
    const opt = getopt('chmod', args, WALK_FLAGS);
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('chmod'));
      return 0;
    }
    const ops = [...opt.operands];
    const text = taken.length ? taken.join(',') : ops.shift();
    if (text === undefined || !ops.length) {
      ctx.err(`chmod: missing operand${text === undefined ? '' : ` after ${curly(ctx.argv.at(-1)!)}`}\n${tryHelp('chmod')}`);
      return 1;
    }
    const changes = parseMode(text);
    if (!changes) {
      ctx.err(`chmod: invalid mode: ${curly(text)}\n${tryHelp('chmod')}`);
      return 1;
    }
    const { vfs } = ctx.sh.machine;
    const verbose = opt.flags.has('v');
    const quiet = opt.flags.has('f');
    return walkAll(ctx, ops, {
      name: 'chmod', recursive: opt.flags.has('R'), quiet, verbose, contentsFirst: false,
      change(shown, abs, st) {
        const next = applyMode(changes, st.mode, st.type === 'dir', vfs.umask);
        const to = (m: number) => `${octal(m)} (${permString(m)})`;
        try {
          vfs.chmod(abs, next, ctx.sh.cred);
        } catch (e) {
          if (!quiet) ctx.err(`chmod: changing permissions of ${q(shown)}: ${STRERROR[code(e)]}\n`);
          if (verbose) ctx.out(`failed to change mode of ${q(shown)} from ${to(st.mode)} to ${to(next)}\n`);
          return false;
        }
        if (next !== st.mode && (verbose || opt.flags.has('c'))) ctx.out(`mode of ${q(shown)} changed from ${to(st.mode)} to ${to(next)}\n`);
        else if (verbose) ctx.out(`mode of ${q(shown)} retained as ${to(next)}\n`);
        if (!taken.length) return true;
        // "chmod -w" minds the umask; say so when that leaves more than the player asked for
        const naive = applyMode(changes, st.mode, st.type === 'dir', 0);
        if (!(next & ~naive)) return true;
        ctx.err(`chmod: ${shown}: new permissions are ${permString(next)}, not ${permString(naive)}\n`);
        return false;
      },
    });
  },
};

interface Owner {
  uid: number | null;
  gid: number | null;
  /** How chown -v names the new owner: "op", "op:crew", ":crew". */
  user: string;
  group: string;
}

/** "USER", "USER:GROUP", "USER:" (their own group), ":GROUP", or numbers. Returns an error text if wrong. */
function parseOwner(ctx: CommandContext, spec: string): Owner | string {
  const db = ctx.sh.machine.users;
  let sep = spec.indexOf(':');
  if (sep < 0 && spec.includes('.') && !db.userByName(spec)) {
    sep = spec.indexOf('.');
    ctx.err(`chown: warning: '.' should be ':': ${curly(spec)}\n`);
  }
  const user = sep < 0 ? spec : spec.slice(0, sep);
  const group = sep < 0 ? '' : spec.slice(sep + 1);
  const out: Owner = { uid: null, gid: null, user, group };
  if (user) {
    const u = db.userByName(user);
    if (!u && !/^\d+$/.test(user)) return `invalid user: ${curly(spec)}`;
    out.uid = u ? u.uid : Number(user);
    if (sep >= 0 && !group) {
      if (!u) return `invalid spec: ${curly(spec)}`;
      out.gid = u.gid;
      out.group = db.groupName(u.gid);
    }
  }
  if (group) {
    const g = db.groupByName(group);
    if (!g && !/^\d+$/.test(group)) return `invalid group: ${curly(spec)}`;
    out.gid = g ? g.gid : Number(group);
  }
  return out;
}

function changeOwner(ctx: CommandContext, name: 'chown' | 'chgrp', opt: { flags: Set<string>; operands: string[] }, to: Owner): number {
  const { vfs, users } = ctx.sh.machine;
  const verbose = opt.flags.has('v');
  const quiet = opt.flags.has('f');
  const what = name === 'chgrp' ? 'group' : 'ownership';
  // "from" shows as much as was asked about: the user, or user:group once a group is involved
  const from = (st: Stat) => (name === 'chgrp' ? users.groupName(st.gid) : to.gid === null ? users.userName(st.uid) : `${users.userName(st.uid)}:${users.groupName(st.gid)}`);
  const goal = name === 'chgrp' ? to.group : to.gid === null ? to.user : `${to.user}:${to.group}`;
  return walkAll(ctx, opt.operands.slice(1), {
    name, recursive: opt.flags.has('R'), quiet, verbose, contentsFirst: true,
    change(shown, abs, st) {
      try {
        vfs.chown(abs, to.uid, to.gid, ctx.sh.cred);
      } catch (e) {
        if (!quiet) ctx.err(`${name}: changing ${to.uid !== null ? 'ownership' : 'group'} of ${q(shown)}: ${STRERROR[code(e)]}\n`);
        if (verbose) ctx.out(`failed to change ${what} of ${q(shown)} from ${from(st)} to ${goal}\n`);
        return false;
      }
      const changed = (to.uid !== null && to.uid !== st.uid) || (to.gid !== null && to.gid !== st.gid);
      if (changed && (verbose || opt.flags.has('c'))) ctx.out(`changed ${what} of ${q(shown)} from ${from(st)} to ${goal}\n`);
      else if (verbose) ctx.out(`${what} of ${q(shown)} retained as ${from(st)}\n`);
      return true;
    },
  });
}

function ownerCommand(name: 'chown' | 'chgrp', summary: string, usage: string, parse: (ctx: CommandContext, spec: string) => Owner | string): CommandSpec {
  return {
    name, builtin: false, summary, usage, act: 3,
    run(ctx) {
      const opt = getopt(name, ctx.argv.slice(1), WALK_FLAGS);
      if (!opt.ok) {
        ctx.err(opt.message);
        return opt.exit;
      }
      if (opt.help) {
        ctx.out(helpText(name));
        return 0;
      }
      if (opt.operands.length < 2) {
        ctx.err(`${name}: missing operand${opt.operands.length ? ` after ${curly(opt.operands[0]!)}` : ''}\n${tryHelp(name)}`);
        return 1;
      }
      const to = parse(ctx, opt.operands[0]!);
      if (typeof to === 'string') {
        ctx.err(`${name}: ${to}\n`);
        return 1;
      }
      return changeOwner(ctx, name, opt, to);
    },
  };
}

export const chown = ownerCommand('chown', 'change who owns a file, and its group', 'chown [OPTION]... [OWNER][:[GROUP]] FILE...', parseOwner);

export const chgrp = ownerCommand('chgrp', 'change which group a file belongs to', 'chgrp [OPTION]... GROUP FILE...', (ctx, spec) => {
  const g = ctx.sh.machine.users.groupByName(spec);
  if (!g && spec && !/^\d+$/.test(spec)) return `invalid group: ${curly(spec)}`;
  return { uid: null, gid: g ? g.gid : spec ? Number(spec) : null, user: '', group: spec };
});

// ------------------------------------------------------------------ whoami, id, groups

export const whoami: CommandSpec = {
  name: 'whoami',
  builtin: false,
  summary: 'print the user name you are working as',
  usage: 'whoami',
  act: 3,
  run(ctx) {
    const opt = getopt('whoami', ctx.argv.slice(1), { flags: '' });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('whoami'));
      return 0;
    }
    if (opt.operands.length) {
      ctx.err(`whoami: extra operand ${curly(opt.operands[0]!)}\n${tryHelp('whoami')}`);
      return 1;
    }
    ctx.out(`${ctx.sh.user.name}\n`);
    return 0;
  },
};

/** uid, gid and every group of a user (by name or number), or of the session. */
function identity(ctx: CommandContext, who?: string): { uid: number; gids: number[] } | null {
  if (who === undefined) return ctx.sh.cred;
  const db = ctx.sh.machine.users;
  const u = db.userByName(who) ?? (/^\d+$/.test(who) ? db.user(Number(who)) : undefined);
  return u ? { uid: u.uid, gids: db.groupsOf(u.uid) } : null;
}

export const id: CommandSpec = {
  name: 'id',
  builtin: false,
  summary: 'show a user’s number and groups',
  usage: 'id [OPTION]... [USER]...',
  act: 3,
  run(ctx) {
    const opt = getopt('id', ctx.argv.slice(1), { flags: 'ugGnraz', long: { user: 'u', group: 'g', groups: 'G', name: 'n', real: 'r', zero: 'z' } });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('id'));
      return 0;
    }
    const f = opt.flags;
    const picks = ['u', 'g', 'G'].filter((c) => f.has(c));
    const stop = (msg: string) => {
      ctx.err(`id: ${msg}\n`);
      return 1;
    };
    if (picks.length > 1) return stop('cannot print "only" of more than one choice');
    if (!picks.length && (f.has('n') || f.has('r'))) return stop('cannot print only names or real IDs in default format');
    if (!picks.length && f.has('z')) return stop('option --zero not permitted in default format');
    const db = ctx.sh.machine.users;
    let status = 0;
    for (const who of opt.operands.length ? opt.operands : [undefined]) {
      const c = identity(ctx, who);
      if (!c) {
        status = stop(`${curly(who!)}: no such user`);
        continue;
      }
      const group = (g: number) => (f.has('n') ? db.groupName(g) : String(g));
      const named = (n: number, name: string) => `${n}(${name})`;
      if (f.has('u')) ctx.out(`${f.has('n') ? db.userName(c.uid) : c.uid}\n`);
      else if (f.has('g')) ctx.out(`${group(c.gids[0]!)}\n`);
      else if (f.has('G')) ctx.out(`${c.gids.map(group).join(' ')}\n`);
      else ctx.out(`uid=${named(c.uid, db.userName(c.uid))} gid=${named(c.gids[0]!, db.groupName(c.gids[0]!))} groups=${c.gids.map((g) => named(g, db.groupName(g))).join(',')}\n`);
    }
    return status;
  },
};

export const groups: CommandSpec = {
  name: 'groups',
  builtin: false,
  summary: 'list the groups you are in',
  usage: 'groups [USER]...',
  act: 3,
  run(ctx) {
    const opt = getopt('groups', ctx.argv.slice(1), { flags: '' });
    if (!opt.ok) {
      ctx.err(opt.message);
      return opt.exit;
    }
    if (opt.help) {
      ctx.out(helpText('groups'));
      return 0;
    }
    let status = 0;
    for (const who of opt.operands.length ? opt.operands : [undefined]) {
      const c = identity(ctx, who);
      if (!c) {
        ctx.err(`groups: ${curly(who!)}: no such user\n`);
        status = 1;
        continue;
      }
      ctx.out(`${who === undefined ? '' : `${who} : `}${c.gids.map((g) => ctx.sh.machine.users.groupName(g)).join(' ')}\n`);
    }
    return status;
  },
};

// ------------------------------------------------------------------ sudo

const SUDO_USAGE = `usage: sudo -h | -K | -k | -V
usage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]
usage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user]
            [-u user] [command [arg ...]]
usage: sudo [-ABbEHkNnPS] [-r role] [-t type] [-C num] [-D directory]
            [-g group] [-h host] [-p prompt] [-R directory] [-T timeout]
            [-u user] [VAR=value] [-i | -s] [command [arg ...]]
usage: sudo -e [-ABkNnS] [-r role] [-t type] [-C num] [-D directory]
            [-g group] [-h host] [-p prompt] [-R directory] [-T timeout]
            [-u user] file ...
`;

/** Does a rule's command ("/usr/bin/cat /srv/logs/*") cover this one? In arguments, * matches spaces and slashes too. */
function covers(rule: string, path: string, args: string): boolean {
  if (rule === 'ALL') return true;
  const cut = rule.indexOf(' ');
  if (cut < 0) return fnmatch(rule, path);
  return fnmatch(rule.slice(0, cut), path) && fnmatch(rule.slice(cut + 1), args, { slash: true });
}

/** sudo -l breaks long rules at 80 columns, like this. */
function wrapRule(text: string): string {
  const lines: string[] = [];
  let line = '   ';
  for (const word of text.split(' ')) {
    if (line.length + 1 + word.length >= 80) {
      lines.push(line);
      line = '       ';
    }
    line += ` ${word}`;
  }
  return [...lines, line].join('\n') + '\n';
}

export const sudo: CommandSpec = {
  name: 'sudo',
  builtin: false,
  summary: 'run one command as another user, if you are allowed to',
  usage: 'sudo [-u USER] COMMAND [ARG]...',
  act: 3,
  *run(ctx): Run {
    const { sh } = ctx;
    const { users, vfs, hostname, sudoers } = sh.machine;
    const say = (msg: string, exit = 1) => {
      ctx.err(`${msg}\n`);
      return exit;
    };

    // ---- options, up to the command (what follows it belongs to the command)
    const args = ctx.argv.slice(1);
    let asUser: string | null = null;
    let asGroup: string | null = null;
    let list = false;
    let forget = false;
    let i = 0;
    for (; i < args.length && args[i]!.startsWith('-') && args[i] !== '-'; i++) {
      const a = args[i]!;
      if (a === '--') {
        i++;
        break;
      }
      if (a === '--help' || a === '-h') {
        ctx.out(helpText('sudo'));
        return 0;
      }
      const long = /^--(user|group)(?:=(.*))?$/.exec(a);
      if (long || /^-[ug]/.test(a)) {
        const c = long ? long[1]![0]! : a[1]!;
        const v = long ? (long[2] ?? args[++i]) : a.length > 2 ? a.slice(2) : args[++i];
        if (v === undefined) return say(`sudo: option requires an argument -- '${c}'\n${SUDO_USAGE.trimEnd()}`);
        if (c === 'u') asUser = v;
        else asGroup = v;
        continue;
      }
      if (a === '--list') list = true;
      else if (a.startsWith('--')) return say(`sudo: unrecognized option '${a}'\n${SUDO_USAGE.trimEnd()}`);
      else {
        for (const c of a.slice(1)) {
          if (c === 'l') list = true;
          else if (c === 'k' || c === 'K' || c === 'v') forget = true;
          else if (c === 'i' || c === 's') return say('sudo: a whole root shell isn’t available on this terminal. Put sudo in front of the one command that needs it.');
          else if (!'nSHEA'.includes(c)) return say(`sudo: invalid option -- '${c}'\n${SUDO_USAGE.trimEnd()}`);
        }
      }
    }
    const cmd = args.slice(i);

    // ---- as whom?
    const find = (n: string) => (n.startsWith('#') ? users.user(Number(n.slice(1))) : users.userByName(n));
    const target = asUser !== null ? find(asUser) : asGroup !== null ? sh.user : users.user(0);
    if (!target) return say(`sudo: unknown user ${asUser}\nsudo: error initializing audit plugin sudoers_audit`);
    const group = asGroup === null ? null : users.groupByName(asGroup);
    if (group === undefined) return say(`sudo: unknown group ${asGroup}\nsudo: error initializing audit plugin sudoers_audit`);

    const me = sh.user.name;
    const mine = sudoers.filter((r) => (r.who.startsWith('%') ? sh.cred.gids.some((g) => users.groupName(g) === r.who.slice(1)) : r.who === me || r.who === 'ALL'));
    const everyone = sh.uid === 0; // the usual sudoers file starts with: root ALL=(ALL:ALL) ALL
    const allowed = (r: SudoRule, path: string, rest: string) =>
      ((r.as ?? ['root']).some((u) => u === 'ALL' || u === target.name)) && (group === null || (r.as ?? []).includes('ALL')) && r.run.some((c) => covers(c, path, rest));

    if (list && !cmd.length) {
      if (!mine.length && !everyone) return say(`Sorry, user ${me} may not run sudo on ${hostname}.`);
      ctx.out(`Matching Defaults entries for ${me} on ${hostname}:\n    env_reset, !lecture\n\nUser ${me} may run the following commands on ${hostname}:\n`);
      for (const r of mine) {
        const as = r.as ?? ['root'];
        ctx.out(wrapRule(`(${as.includes('ALL') ? 'ALL : ALL' : as.join(', ')}) NOPASSWD: ${r.run.join(', ')}`));
      }
      if (everyone && !mine.length) ctx.out(wrapRule('(ALL : ALL) ALL'));
      return 0;
    }
    if (!cmd.length) {
      if (forget) return 0;
      ctx.err(SUDO_USAGE);
      return 1;
    }

    // ---- which program? sudo wants a real one: cd and friends live inside the shell
    const name = cmd[0]!;
    const child = sh.child({ uid: target.uid, gid: group ? group.gid : null });
    let path = name.includes('/') ? Vfs.abs(sh.cwd, name) : `/usr/bin/${name}`;
    const program = programAt(path, ctx.registry);
    if (program) path = `/usr/bin/${program.name}`;
    else if (!name.includes('/') || vfs.isDir(path) || !vfs.canAccess(path, child.cred, 'x')) return say(`sudo: ${name}: command not found`);

    const rest = cmd.slice(1).join(' ');
    const shown = rest ? `${path} ${rest}` : path;
    const yes = everyone || mine.some((r) => allowed(r, path, rest));
    if (list) {
      if (yes) ctx.out(`${shown}\n`);
      return yes ? 0 : 1;
    }
    if (!mine.length && !everyone) return say(`${me} is not in the sudoers file.`);
    if (!yes) return say(`Sorry, user ${me} is not allowed to execute '${shown}' as ${target.name}${group ? `:${group.name}` : ''} on ${hostname}.`);
    const exit = yield* ctx.exec(program ? [program.name, ...cmd.slice(1)] : cmd, child);
    if (child.cwd !== sh.cwd) {
      // sudo mv moved the folder you stand in
      sh.cwd = child.cwd;
      sh.env.set('PWD', sh.cwd);
    }
    return exit;
  },
};
