/**
 * Arithmetic, for $(( … )) and (( … )): whole numbers, variables without $, C's operators and bash's own error messages.
 */
export class ArithError extends Error {}

export interface Vars {
  get(name: string): string | undefined;
  set(name: string, value: string): void;
}

const LEVELS: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<=', '>=', '<', '>'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const OPS = ['<<=', '>>=', '**', '&&', '||', '==', '!=', '<=', '>=', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '++', '--', '+', '-', '*', '/', '%', '<', '>', '!', '~', '&', '|', '^', '?', ':', '=', '(', ')', ','];
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

interface Tok {
  t: 'num' | 'name' | 'op' | 'end' | 'odd';
  s: string;
  at: number;
}

/** Works out `text`. Depth guards variables that name each other in a circle. */
export function arith(text: string, vars: Vars, depth = 0): number {
  const src = text.trim();
  const fail = (why: string, at: number): never => {
    throw new ArithError(`${src}: ${why} (error token is "${src.slice(at)}")`);
  };
  const toks: Tok[] = [];
  for (let i = 0; i < src.length; ) {
    if (/\s/.test(src[i]!)) {
      i++;
      continue;
    }
    const m = /^(?:\d[\w#@]*)/.exec(src.slice(i));
    const n = /^[A-Za-z_]\w*/.exec(src.slice(i));
    const op = OPS.find((o) => src.startsWith(o, i));
    const s = m?.[0] ?? n?.[0] ?? op ?? src[i]!;
    toks.push({ t: m ? 'num' : n ? 'name' : op ? 'op' : 'odd', s, at: i });
    i += s.length;
  }
  const end: Tok = { t: 'end', s: '', at: src.length };
  let k = 0;
  const peek = () => toks[k] ?? end;
  const last = () => toks[k - 1] ?? end;
  const isOp = (...o: string[]) => peek().t === 'op' && o.includes(peek().s);
  const operand = (): never => (peek().t === 'end' ? fail('syntax error: operand expected', last().at) : fail('syntax error: operand expected', peek().at));

  const value = (name: string): number => {
    const v = vars.get(name);
    if (!v?.trim()) return 0;
    if (depth > 60) throw new ArithError(`${name}: expression recursion level exceeded (error token is "${name}")`);
    return arith(v, vars, depth + 1);
  };
  const number = (t: Tok): number => {
    const based = /^(\d+)#([0-9a-zA-Z@_]+)$/.exec(t.s);
    const base = based ? Number(based[1]) : /^0[xX]/.test(t.s) ? 16 : t.s.length > 1 && t.s[0] === '0' ? 8 : 10;
    const digits = based ? based[2]! : base === 16 ? t.s.slice(2) : t.s;
    let out = 0;
    for (const c of digits.toLowerCase()) {
      const d = parseInt(c, 36);
      if (!(d < base)) return fail('value too great for base', t.at);
      out = out * base + d;
    }
    return out;
  };
  /** Only one side of && || and ?: is really worked out. */
  let quiet = 0;
  const math = (op: string, a: number, b: () => number, at: () => number): number => {
    const div = (f: (x: number, y: number) => number) => {
      const y = b();
      if (y === 0 && !quiet) return fail('division by 0', at());
      return y === 0 ? 0 : f(a, y);
    };
    switch (op) {
      case '+': return a + b();
      case '-': return a - b();
      case '*': return a * b();
      case '/': return div((x, y) => Math.trunc(x / y));
      case '%': return div((x, y) => x % y || 0);
      case '<<': return a * 2 ** b();
      case '>>': return Math.floor(a / 2 ** b());
      case '&': return Number(BigInt(a) & BigInt(b()));
      case '|': return Number(BigInt(a) | BigInt(b()));
      case '^': return Number(BigInt(a) ^ BigInt(b()));
      case '==': return +(a === b());
      case '!=': return +(a !== b());
      case '<': return +(a < b());
      case '>': return +(a > b());
      case '<=': return +(a <= b());
      default: return +(a >= b());
    }
  };
  const silently = (f: () => number) => {
    quiet++;
    try {
      f();
    } finally {
      quiet--;
    }
  };

  const primary = (): number => {
    const t = peek();
    if (t.t === 'num') {
      k++;
      return number(t);
    }
    if (t.t === 'name') {
      k++;
      if (isOp('++', '--')) {
        const v = value(t.s);
        if (!quiet) vars.set(t.s, String(v + (peek().s === '++' ? 1 : -1)));
        k++;
        return v;
      }
      return value(t.s);
    }
    if (isOp('(')) {
      k++;
      const v = comma();
      if (!isOp(')')) return fail("missing `)'", last().at);
      k++;
      return v;
    }
    return operand();
  };
  const unary = (): number => {
    const t = peek();
    if (isOp('++', '--') && toks[k + 1]?.t === 'name') {
      const name = toks[k + 1]!.s;
      k += 2;
      const v = value(name) + (t.s === '++' ? 1 : -1);
      if (!quiet) vars.set(name, String(v));
      return v;
    }
    if (isOp('!', '~', '-', '+')) {
      k++;
      const v = unary();
      return t.s === '!' ? +!v : t.s === '~' ? -v - 1 : t.s === '-' ? 0 - v : v;
    }
    return primary();
  };
  const power = (): number => {
    const a = unary();
    if (!isOp('**')) return a;
    k++;
    return a ** power();
  };
  const binary = (level: number): number => {
    if (level === LEVELS.length) return power();
    let a = binary(level + 1);
    while (isOp(...LEVELS[level]!)) {
      const op = peek().s;
      k++;
      if (op === '||' || op === '&&') {
        const known = op === '||' ? a !== 0 : a === 0;
        if (known) silently(() => binary(level + 1));
        a = known ? +(op === '||') : +(binary(level + 1) !== 0);
      } else {
        const at = peek().at;
        a = math(op, a, () => binary(level + 1), () => at);
      }
    }
    return a;
  };
  const ternary = (): number => {
    const c = binary(0);
    if (!isOp('?')) return c;
    k++;
    let v = 0;
    if (c) v = assign();
    else silently(assign);
    if (!isOp(':')) return fail("`:' expected for conditional expression", peek().at);
    k++;
    if (c) silently(ternary);
    else v = ternary();
    return v;
  };
  const assign = (): number => {
    const t = peek();
    const next = toks[k + 1];
    if (t.t === 'name' && next?.t === 'op' && ASSIGN.has(next.s)) {
      k += 2;
      const at = peek().at;
      const v = next.s === '=' ? assign() : math(next.s.slice(0, -1), value(t.s), assign, () => at);
      if (!quiet) vars.set(t.s, String(v));
      return v;
    }
    return ternary();
  };
  const comma = (): number => {
    let v = assign();
    while (isOp(',')) {
      k++;
      v = assign();
    }
    return v;
  };

  if (!toks.length) return 0;
  const v = comma();
  const t = peek();
  if (t.t === 'op' && ASSIGN.has(t.s)) return fail('attempted assignment to non-variable', t.at);
  if (t.t !== 'end') return fail(t.t === 'odd' ? 'syntax error: invalid arithmetic operator' : 'syntax error in expression', t.at);
  return v;
}
