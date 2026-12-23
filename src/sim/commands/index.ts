/**
 * The NeonOS command registry. Each act of the game adds commands.
 */
import type { CommandSpec } from './types';
import type { Machine } from '../machine';
import { ls } from './ls';
import { cat, cd, clear, echo, history, mkdir, pwd, rmdir, touch } from './basic';
import { cp, mv, rm } from './files';
import { find } from './find';
import { grep } from './grep';
import { chgrp, chmod, chown, groups, id, sudo, whoami } from './perms';
import { hostname, ip, ping } from './network';
import { scp, ssh, sshKeygen } from './ssh';
import { hasPage, helpText, manPage } from './manpages';

/** Whether a command can be run on a machine: builtins always, programs if installed there. */
export function availableOn(machine: Machine, spec: CommandSpec): boolean {
  return spec.builtin || machine.installed === null || machine.installed.has(spec.name);
}

/** The commands a session can run, as a registry. */
export function registryFor(machine: Machine): ReadonlyMap<string, CommandSpec> {
  if (machine.installed === null) return REGISTRY;
  return new Map([...REGISTRY].filter(([, spec]) => availableOn(machine, spec)));
}

const help: CommandSpec = {
  name: 'help',
  builtin: true,
  summary: 'list the commands you can use here',
  usage: 'help [COMMAND]',
  act: 1,
  run(ctx) {
    const name = ctx.argv[1];
    if (name) {
      const spec = REGISTRY.get(name);
      if (!spec || !availableOn(ctx.sh.machine, spec)) {
        ctx.err(`bash: help: no help topics match \`${name}'.  Try \`help help' or \`man -k ${name}' or \`info ${name}'.\n`);
        return 1;
      }
      ctx.out(helpText(name) || `${spec.usage}\n${spec.summary}\n`);
      return 0;
    }
    const specs = [...registryFor(ctx.sh.machine).values()].sort((a, b) => (a.name < b.name ? -1 : 1));
    const w = Math.max(...specs.map((s) => s.name.length));
    ctx.out('Commands available on this terminal:\n\n');
    for (const s of specs) ctx.out(`  ${s.name.padEnd(w)}  ${s.summary}\n`);
    ctx.out('\nType "man COMMAND" to read how a command works, for example: man ls\n');
    return 0;
  },
};

const man: CommandSpec = {
  name: 'man',
  builtin: false,
  summary: 'read the manual for a command',
  usage: 'man COMMAND',
  act: 1,
  run(ctx) {
    const name = ctx.argv[1];
    if (!name) {
      ctx.err("What manual page do you want?\nFor example, try 'man man'.\n");
      return 1;
    }
    const spec = REGISTRY.get(name);
    if (!hasPage(name) || (spec && !availableOn(ctx.sh.machine, spec))) {
      ctx.err(`No manual entry for ${name}\n`);
      return 16;
    }
    ctx.out(manPage(name)!);
    return 0;
  },
};

const exit: CommandSpec = {
  name: 'exit',
  builtin: true,
  summary: 'leave this machine (or this terminal)',
  usage: 'exit [STATUS]',
  act: 4,
  run(ctx) {
    const [code, more] = ctx.argv.slice(1);
    if (code !== undefined && !/^[-+]?\d+$/.test(code)) {
      ctx.err(`bash: exit: ${code}: numeric argument required\n`);
      ctx.quit(2);
      return 2;
    }
    if (more !== undefined) {
      ctx.err('bash: exit: too many arguments\n');
      ctx.quit(1, false);
      return 1;
    }
    const status = code === undefined ? ctx.sh.lastExit : Number(code) & 255;
    ctx.quit(status);
    return status;
  },
};

const ALL: CommandSpec[] = [ls, cd, pwd, cat, echo, mkdir, rmdir, touch, clear, history, help, man, cp, mv, rm, find, grep, chmod, chown, chgrp, whoami, id, groups, sudo, exit, hostname, ip, ping, ssh, scp, sshKeygen];

export const REGISTRY: ReadonlyMap<string, CommandSpec> = new Map(ALL.map((c) => [c.name, c]));

export type { CommandSpec };
