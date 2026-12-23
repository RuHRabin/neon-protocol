/**
 * POSIX path helpers for NeonOS (pure, no I/O).
 */

/** Split into components, dropping empty parts ("a//b/" → ["a", "b"]). */
export function parts(path: string): string[] {
  return path.split('/').filter((p) => p.length > 0);
}

/**
 * Lexically resolve `path` against `cwd` into an absolute, normalised path.
 * "." and ".." are folded here; ".." at the root stays at the root, as on Linux.
 * (Symlinks don't exist in NeonOS yet, so lexical resolution matches the kernel's.)
 */
export function resolve(cwd: string, path: string): string {
  const out: string[] = path.startsWith('/') ? [] : parts(cwd);
  for (const p of parts(path)) {
    if (p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return '/' + out.join('/');
}

export function basename(path: string): string {
  const p = parts(path);
  return p.length ? p[p.length - 1]! : '/';
}

export function dirname(path: string): string {
  const abs = path.startsWith('/');
  const p = parts(path);
  if (p.length <= 1) return abs ? '/' : '.';
  return (abs ? '/' : '') + p.slice(0, -1).join('/');
}

export function join(...segments: string[]): string {
  return segments.filter((s) => s.length > 0).join('/').replace(/\/{2,}/g, '/');
}

/** Replace a leading home directory with "~" (for the prompt). */
export function tildify(path: string, home: string): string {
  if (home === '/' || !home) return path;
  if (path === home) return '~';
  if (path.startsWith(home + '/')) return '~' + path.slice(home.length);
  return path;
}
