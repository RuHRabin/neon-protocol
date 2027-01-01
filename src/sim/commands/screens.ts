/** Commands that take the whole terminal: nano and top. */
import type { CommandSpec } from './types';
import type { Run } from '../shell/wait';
import { Nano } from '../screen/nano';
import { Top, topPage, topOptions } from '../screen/top';
import { helpText } from './manpages';

export const nano: CommandSpec = {
  name: 'nano', builtin: false, act: 5,
  summary: 'write and change text files',
  usage: 'nano [+LINE] [FILE]',
  *run(ctx): Run {
    let file: string | null = null;
    let line: number | undefined;
    let col: number | undefined;
    for (const a of ctx.argv.slice(1)) {
      const at = /^\+(\d+)?(?:,(\d+))?$/.exec(a);
      if (a === '--help' || a === '-h') {
        ctx.out(helpText('nano'));
        return 0;
      }
      if (at) {
        line = at[1] ? Number(at[1]) : undefined;
        col = at[2] ? Number(at[2]) : undefined;
      } else if (/^-./.test(a)) {
        ctx.err(`nano: ${a.startsWith('--') ? `unrecognized option '${a}'` : `invalid option -- '${a[1]}'`}\nType 'nano -h' for a list of available options.\n`);
        return 1;
      } else file ??= a;
    }
    if (!ctx.isTTY || !ctx.input.keyboard) {
      ctx.err('Standard output is not a terminal\n');
      return 1;
    }
    const app = new Nano(ctx.sh, file, { line, col });
    yield { kind: 'screen', app };
    return app.exit;
  },
};

export const top: CommandSpec = {
  name: 'top', builtin: false, act: 5,
  summary: 'watch what is running, busiest first',
  usage: 'top [-b] [-n TIMES] [-d SECONDS] [-p PID] [-u USER] [-o COLUMN]',
  *run(ctx): Run {
    const o = topOptions(ctx.argv.slice(1), ctx.sh.machine);
    if ('error' in o) {
      ctx.err(`top: ${o.error}\n`);
      return 1;
    }
    if (o.help) {
      ctx.out(helpText('top'));
      return 0;
    }
    if (o.batch || !ctx.isTTY) {
      for (let i = 0; i < (o.times ?? (o.batch ? Infinity : 1)); i++) {
        if (i) {
          ctx.out('\n');
          yield { kind: 'sleep', until: ctx.sh.machine.now() + o.delay * 1000 };
        }
        ctx.out(`${topPage(ctx.sh.machine, o, 80).map((l) => l.text).join('\n')}\n`);
      }
      return 0;
    }
    const app = new Top(ctx.sh, o);
    yield { kind: 'screen', app };
    return 0;
  },
};
