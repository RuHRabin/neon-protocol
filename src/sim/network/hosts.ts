/** Names of machines: what /etc/hosts says. */
import { ROOT } from '../vfs';
import type { Machine } from '../machine';
import { parseIp } from './ipv4';

export interface HostEntry {
  ip: number;
  /** The machine's main name; the others are aliases. */
  name: string;
  aliases: string[];
}

export function hostEntries(m: Machine): HostEntry[] {
  if (!m.vfs.exists('/etc/hosts') || m.vfs.isDir('/etc/hosts')) return [];
  const out: HostEntry[] = [];
  for (const line of m.vfs.readFile('/etc/hosts', ROOT, { peek: true }).split('\n')) {
    const [a, name, ...aliases] = line.replace(/#.*/, '').trim().split(/\s+/);
    const ip = parseIp(a ?? '');
    if (ip !== null && name) out.push({ ip, name, aliases });
  }
  return out;
}

/** The address of a name, or of an address written as text. */
export function resolveHost(m: Machine, name: string): { ip: number; name: string; numeric: boolean } | null {
  const ip = parseIp(name, true);
  if (ip !== null) return { ip, name, numeric: true };
  const want = name.toLowerCase();
  const e = hostEntries(m).find((x) => [x.name, ...x.aliases].some((n) => n.toLowerCase() === want));
  return e ? { ip: e.ip, name: e.name, numeric: false } : null;
}

/** The name of an address, if /etc/hosts has one. */
export function nameOf(m: Machine, ip: number): string | null {
  return hostEntries(m).find((x) => x.ip === ip)?.name ?? null;
}
