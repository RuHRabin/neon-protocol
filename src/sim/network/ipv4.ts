/** IPv4 arithmetic for the simulated network: addresses are unsigned 32-bit numbers. Pure. */

/** Parses "10.8.0.4". `short` also takes the old short forms ("9.9" is 9.0.0.9), as ping and ssh do. */
export function parseIp(s: string, short = false): number | null {
  const p = s.split('.');
  if (p.length !== 4 && !(short && p.length >= 1 && p.length < 4)) return null;
  if (!p.every((x) => /^\d{1,10}$/.test(x))) return null;
  const n = p.map(Number);
  const last = n.pop()!;
  if (n.some((x) => x > 255) || last >= 2 ** (8 * (4 - n.length))) return null;
  return (n.reduce((a, x, i) => a + x * 2 ** (24 - 8 * i), 0) + last) >>> 0;
}

export function formatIp(ip: number): string {
  return [24, 16, 8, 0].map((b) => (ip >>> b) & 255).join('.');
}

export interface Cidr {
  ip: number;
  len: number;
}

/** "10.8.0.4/24"; without a length it is one single address (/32). */
export function parseCidr(s: string): Cidr | null {
  const [a, l, more] = s.split('/');
  const ip = parseIp(a!);
  if (ip === null || more !== undefined) return null;
  if (l === undefined) return { ip, len: 32 };
  return /^\d{1,2}$/.test(l) && Number(l) <= 32 ? { ip, len: Number(l) } : null;
}

export function formatCidr(c: Cidr): string {
  return `${formatIp(c.ip)}/${c.len}`;
}

export function networkOf(ip: number, len: number): number {
  return len === 0 ? 0 : (ip & (0xffffffff << (32 - len))) >>> 0;
}

export function inNet(ip: number, c: Cidr): boolean {
  return networkOf(ip, c.len) === networkOf(c.ip, c.len);
}
