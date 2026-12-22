/**
 * Records how REAL bash and GNU coreutils behave, so NeonOS can be tested against them.
 *
 *   node tools/fixtures/gen-coreutils.mjs
 *
 * Builds tests/unit/fixtures/tree.json on disk in a temporary folder (which stands in for
 * "/"), runs every case with bash in LC_ALL=C.UTF-8 and TZ=UTC, and writes
 * tests/unit/fixtures/coreutils.json. Each case gets a fresh copy of the tree.
 *
 * Normalisation (documented in docs/COMMANDS.md):
 *  - the temporary folder prefix is removed from output, so paths read as in NeonOS;
 *  - "bash: -c: line N: " / "bash: line N: " become "bash: " (what interactive bash prints);
 *  - the extra "bash: `<line>'" that non-interactive bash prints after a syntax error is dropped.
 * Needs Linux with GNU coreutils and bash. Run as the same user every time (owners appear in ls -l).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const tree = JSON.parse(readFileSync(join(ROOT, 'tests/unit/fixtures/tree.json'), 'utf8'));

/** cmd = what the player types in NeonOS; real = what to run in bash if it must differ; tty = NeonOS output to a terminal. */
const CASES = [
  // ---- ls
  { cmd: 'ls' }, { cmd: 'ls -a' }, { cmd: 'ls -A' }, { cmd: 'ls -1' }, { cmd: 'ls -l' }, { cmd: 'ls -la' },
  { cmd: 'ls -lh logs' }, { cmd: 'ls -l logs/cascade.log' }, { cmd: 'ls -R' }, { cmd: 'ls -d logs' },
  { cmd: 'ls logs notes.txt' }, { cmd: 'ls notes.txt logs nope' }, { cmd: 'ls nope' }, { cmd: 'ls -z' },
  { cmd: 'ls --bogus' }, { cmd: 'ls --al' }, { cmd: 'ls -l archive archive/2087' }, { cmd: 'ls ops Ops' },
  { cmd: 'ls many', real: 'ls -C -T 0 -w 80 many', tty: true },
  { cmd: 'ls', real: 'ls -C -T 0 -w 80', tty: true },
  { cmd: 'ls -a', real: 'ls -a -C -T 0 -w 80', tty: true },
  { cmd: 'ls many', real: 'ls -C -T 0 -w 40 many', tty: true, columns: 40 },
  { cmd: 'ls many', real: 'ls -C -T 0 -w 20 many', tty: true, columns: 20 },
  { cmd: 'ls -1 many | cat' },
  // ---- cat
  { cmd: 'cat notes.txt' }, { cmd: 'cat -n notes.txt' }, { cmd: 'cat nope' }, { cmd: 'cat logs' },
  { cmd: 'cat notes.txt nope .kestrel' }, { cmd: 'cat .kestrel notes.txt' }, { cmd: 'cat relay.cfg' },
  { cmd: 'cat -n archive/2087/old.txt notes.txt' },
  // ---- echo, quoting, variables, globs
  { cmd: 'echo hello world' }, { cmd: 'echo -n hi' }, { cmd: "echo -e 'a\\tb\\nc'" }, { cmd: "echo -E 'a\\tb'" },
  { cmd: 'echo -x' }, { cmd: 'echo $HOME' }, { cmd: 'echo "$HOME"' }, { cmd: "echo '$HOME'" }, { cmd: 'echo ~' },
  { cmd: 'echo ~/logs' }, { cmd: 'echo *.md' }, { cmd: 'echo *.xyz' }, { cmd: 'echo .*' }, { cmd: 'echo logs/*' },
  { cmd: 'echo */' }, { cmd: 'echo many/z*' }, { cmd: 'echo "*.md"' }, { cmd: 'echo \\*.md' }, { cmd: 'echo a\\ b' },
  { cmd: 'echo "a  b"   c' }, { cmd: 'echo $NOPE end' }, { cmd: 'echo "x${HOME}y"' }, { cmd: 'X=1; echo $X' },
  { cmd: 'echo $?' }, { cmd: 'ls nope; echo $?' }, { cmd: "echo 'it''s'" }, { cmd: 'echo many/[a-c]*' },
  { cmd: 'echo many/??' }, { cmd: 'echo # comment' },
  // ---- pwd and cd
  { cmd: 'pwd' }, { cmd: 'cd logs && pwd' }, { cmd: 'cd nope' }, { cmd: 'cd notes.txt' }, { cmd: 'cd a b' },
  { cmd: 'cd .. && pwd' }, { cmd: 'cd ../.. && pwd' }, { cmd: 'cd && pwd' }, { cmd: 'cd ~/logs && pwd' },
  { cmd: 'cd logs; cd -' }, { cmd: 'cd -' }, { cmd: 'cd archive/2087 && cd ../.. && pwd' }, { cmd: 'cd "" && pwd' },
  // ---- mkdir
  { cmd: 'mkdir new && ls' }, { cmd: 'mkdir logs' }, { cmd: 'mkdir a/b' }, { cmd: 'mkdir -p a/b/c && ls -R a' },
  { cmd: 'mkdir -pv x/y' }, { cmd: 'mkdir' }, { cmd: 'mkdir -v z' }, { cmd: 'mkdir -p logs && echo ok' },
  { cmd: 'mkdir one two && ls -d one two' }, { cmd: 'mkdir notes.txt' }, { cmd: 'mkdir notes.txt/x' },
  { cmd: 'mkdir -q d' },
  // ---- touch
  { cmd: 'touch t && ls -l t' }, { cmd: 'touch a/b' }, { cmd: 'touch' }, { cmd: 'touch -c ghost && ls ghost' },
  { cmd: 'touch logs && echo ok' }, { cmd: 'touch notes.txt/x' },
  // ---- redirection, pipes, lists, errors
  { cmd: 'echo hi > out.txt && cat out.txt' }, { cmd: 'echo more >> notes.txt && cat notes.txt' },
  { cmd: 'cat < notes.txt' }, { cmd: 'ls nope 2> err.txt; cat err.txt' }, { cmd: 'ls nope > out.txt 2>&1; cat out.txt' },
  { cmd: 'ls | cat' }, { cmd: 'cat notes.txt | cat -n' }, { cmd: 'ls nope || echo failed' },
  { cmd: 'ls notes.txt && echo ok' }, { cmd: 'echo hi > nope/x' }, { cmd: 'echo hi > logs' }, { cmd: '> made.txt; ls made.txt' },
  { cmd: 'frobnicate' }, { cmd: 'frobnicate; echo $?' }, { cmd: 'ls |' }, { cmd: '| ls' }, { cmd: "echo 'unterminated" },
  { cmd: 'echo "unterminated' }, { cmd: 'ls ;; ls' }, { cmd: '; ls' }, { cmd: 'ls ;' }, { cmd: 'echo a; echo b' },
  { cmd: 'true_is_not_here && echo no' },

  // ======== cp mv rm find grep (Act 2). Paths are always relative: these run real rm!
  // ---- cp
  { cmd: 'cp notes.txt copy.txt && cat copy.txt' }, { cmd: 'cp notes.txt logs && ls logs' },
  { cmd: 'cp notes.txt alpha logs && ls logs' }, { cmd: 'cp -v notes.txt n2' }, { cmd: 'cp' }, { cmd: 'cp notes.txt' },
  { cmd: 'cp nope x' }, { cmd: 'cp logs l2' }, { cmd: 'cp -r logs l2 && ls l2' }, { cmd: 'cp -rv archive a2' },
  { cmd: 'cp notes.txt notes.txt' }, { cmd: 'cp -r logs logs/inner' }, { cmd: 'cp notes.txt alpha relay.cfg' },
  { cmd: 'cp notes.txt nope/x' }, { cmd: 'cp -n notes.txt alpha && cat alpha' }, { cmd: 'cp alpha logs/cascade.log && cat logs/cascade.log' },
  { cmd: 'cp notes.txt logs/ && ls logs' }, { cmd: 'cp -r logs notes.txt' }, { cmd: 'cp -z a b' }, { cmd: 'cp -R ops o2 && ls -d o2' },
  { cmd: 'cp .kestrel k && ls -l k' }, { cmd: 'cp notes.txt "spaced name" && ls' }, { cmd: 'cp many/relay-0*.log logs && ls logs' },
  { cmd: 'cp racks/r01/status.txt racks/r02/status.txt archive' }, { cmd: 'cp -r racks r2 && ls -R r2' }, { cmd: 'cp logs/nope.log .' },
  { cmd: 'cp notes.txt logs/cascade.log/x' }, { cmd: 'cp -rn racks archive && ls archive' }, { cmd: 'cp --verbose alpha a3' },
  { cmd: 'cp -r logs archive && cp -rv logs archive', unordered: true }, { cmd: 'cp alpha logs; cp -v alpha logs' },
  // ---- mv
  { cmd: 'mv alpha beta && ls' }, { cmd: 'mv alpha logs && ls logs' }, { cmd: 'mv -v alpha beta' }, { cmd: 'mv nope x' },
  { cmd: 'mv' }, { cmd: 'mv alpha' }, { cmd: 'mv logs archive && ls archive' }, { cmd: 'mv logs logs/x' },
  { cmd: 'mv alpha notes.txt && cat notes.txt' }, { cmd: 'mv logs notes.txt' }, { cmd: 'mv notes.txt logs/ && ls logs' },
  { cmd: 'mv alpha Zeta.md logs && ls logs' }, { cmd: 'mv alpha Zeta.md relay.cfg' }, { cmd: 'mv -n alpha notes.txt && cat notes.txt' },
  { cmd: 'mv ops Ops && ls Ops' }, { cmd: 'mv alpha alpha' }, { cmd: 'mv many/relay-* logs && ls logs' }, { cmd: 'mv logs/ l2 && ls l2' },
  { cmd: 'mv notes.txt nope/x' }, { cmd: 'mv archive/2087 . && ls' }, { cmd: 'mv archive many/z1' }, { cmd: 'mv alpha logs/empty.log/x' },
  { cmd: 'mv notes.txt logs/cascade.log && cat logs/cascade.log' }, { cmd: 'mv racks/r03 racks/r01' }, { cmd: 'mv racks/r01 racks/r03 && ls racks/r03' },
  { cmd: 'mv -z a b' }, { cmd: 'mv ops ../op2 && ls ..' }, { cmd: 'mv . x' }, { cmd: 'mv -v racks/r0* archive' },
  // ---- rm
  { cmd: 'rm alpha && ls' }, { cmd: 'rm nope' }, { cmd: 'rm -f nope; echo $?' }, { cmd: 'rm logs' }, { cmd: 'rm -r logs && ls' },
  { cmd: 'rm -rv archive' }, { cmd: 'rm -d ops && ls -d ops' }, { cmd: 'rm -d archive' }, { cmd: 'rm' }, { cmd: 'rm -f' },
  { cmd: 'rm -v alpha Zeta.md' }, { cmd: 'rm many/z* && ls many' }, { cmd: 'rm .' }, { cmd: 'rm -r .' }, { cmd: 'rm -r ..' },
  { cmd: 'rm -rf archive nope; echo $?' }, { cmd: 'rm -R many && ls' }, { cmd: 'rm ""' }, { cmd: 'rm -r logs/ && ls' },
  { cmd: 'rm logs/cascade.log logs/empty.log && ls logs' }, { cmd: 'rm -dv racks/r03' }, { cmd: 'rm -rv racks', unordered: true }, { cmd: 'rm -z x' },
  { cmd: 'rm -r logs/.' }, { cmd: 'rm notes.txt/x' }, { cmd: 'rm --recursive --verbose ops' }, { cmd: 'rm -fv nope alpha' },
  // ---- find (disk order differs from NeonOS's name order: compared as sorted lines)
  { cmd: 'find', unordered: true }, { cmd: 'find .', unordered: true }, { cmd: 'find logs', unordered: true }, { cmd: 'find racks', unordered: true },
  { cmd: 'find logs/', unordered: true }, { cmd: 'find . -name "*.log"', unordered: true }, { cmd: 'find . -name "*.LOG"' },
  { cmd: 'find . -iname "*.LOG"', unordered: true }, { cmd: 'find . -type d', unordered: true }, { cmd: 'find racks -type f', unordered: true },
  { cmd: 'find . -maxdepth 1', unordered: true }, { cmd: 'find . -maxdepth 1 -type d', unordered: true },
  { cmd: 'find . -mindepth 2 -maxdepth 2', unordered: true }, { cmd: 'find . -empty', unordered: true }, { cmd: 'find racks -empty -type d' },
  { cmd: 'find nope' }, { cmd: 'find logs nope', unordered: true }, { cmd: 'find . -bogus' }, { cmd: 'find . -name' }, { cmd: 'find . -type x' },
  { cmd: 'find -name "relay*"', unordered: true }, { cmd: 'find . -name "*.txt" -o -name "*.csv"', unordered: true },
  { cmd: 'find . ! -name "*.log" -type f', unordered: true }, { cmd: 'find . -not -type d -name "s*"', unordered: true },
  { cmd: 'find . \\( -name "*.csv" -o -name "*.md" \\) -print', unordered: true }, { cmd: 'find racks -path "*r02*"', unordered: true },
  { cmd: 'find . -size +1k', unordered: true }, { cmd: 'find . -size -1 -type f', unordered: true }, { cmd: 'find racks -size +30c', unordered: true },
  { cmd: 'find . -newer notes.txt -type f', unordered: true }, { cmd: 'find logs -name "*.log" -delete && ls logs' },
  { cmd: 'find racks -maxdepth 1 -name README' }, { cmd: 'find notes.txt' }, { cmd: 'find . -type f -name "*.cfg"', unordered: true },
  { cmd: 'find logs -name "*.log" -maxdepth 1', unordered: true }, { cmd: 'find . -name "*.log" -type f | grep relay', unordered: true },
  { cmd: 'find racks -name "status.txt" -type f', unordered: true }, { cmd: 'find . -maxdepth' }, { cmd: 'find . -maxdepth x' },
  { cmd: 'find racks logs -type d', unordered: true }, { cmd: 'find . -name "r0?" -type d', unordered: true }, { cmd: 'find . -name "*.txt" -a -path "*racks*"', unordered: true },
  { cmd: 'find . notes.txt' , unordered: true }, { cmd: 'find racks -type f -empty' }, { cmd: 'find racks \\( -name "*.csv"' },
  { cmd: 'find . -name "[A-Z]*" -maxdepth 1', unordered: true }, { cmd: 'find racks -name ".*"' },
  // ---- grep
  { cmd: 'grep relay notes.txt' }, { cmd: 'grep -i KESTREL notes.txt' }, { cmd: 'grep -n sweep notes.txt' },
  { cmd: 'grep -c "relay\\[101\\]" logs/cascade.log' }, { cmd: 'grep "00:0[0-3]:00 relay\\[102\\]" logs/cascade.log' },
  { cmd: 'grep -v online racks/manifest.csv' }, { cmd: 'grep -w rack racks/README' }, { cmd: 'grep error racks/README' },
  { cmd: 'grep -i error racks/README' }, { cmd: 'grep ^Error racks/README' }, { cmd: 'grep "missing$" racks/README' },
  { cmd: 'grep -E "r0(1|3)" racks/manifest.csv' }, { cmd: 'grep "r0\\(1\\|3\\)" racks/manifest.csv' },
  { cmd: 'grep -E "[0-9]{4} rpm" -r racks' }, { cmd: 'grep -r OFFLINE racks', unordered: true }, { cmd: 'grep -rl rack racks', unordered: true },
  { cmd: 'grep -rn rpm racks', unordered: true }, { cmd: 'grep -R warden racks', unordered: true }, { cmd: 'grep -ri warden racks', unordered: true },
  { cmd: 'grep -r rack', unordered: true }, { cmd: 'grep -l relay notes.txt alpha' }, { cmd: 'grep -L relay notes.txt alpha' },
  { cmd: 'grep -c rack racks/README racks/manifest.csv' }, { cmd: 'grep -h rack racks/README racks/manifest.csv' }, { cmd: 'grep -H rack racks/README' },
  { cmd: 'grep -o "r0[0-9]" racks/manifest.csv' }, { cmd: 'grep -x "2,r02,online" racks/manifest.csv' }, { cmd: 'grep -q rack racks/README; echo $?' },
  { cmd: 'grep nothing notes.txt; echo $?' }, { cmd: 'grep x nope; echo $?' }, { cmd: 'grep -s x nope; echo $?' }, { cmd: 'grep rack racks' },
  { cmd: 'grep rack racks/README nope' }, { cmd: 'grep' }, { cmd: 'grep -E' }, { cmd: 'grep -e rack -e fans racks/r01/status.txt' },
  { cmd: 'grep -F "relay[100]" logs/cascade.log | grep -c ok' }, { cmd: 'cat racks/manifest.csv | grep r02' }, { cmd: 'grep -i "seal" racks/*/status.txt' },
  { cmd: 'grep -k x notes.txt' }, { cmd: 'grep "[" notes.txt' }, { cmd: 'grep -E "(" notes.txt' }, { cmd: 'grep "\\<rack\\>" racks/README' },
  { cmd: 'grep "[[:digit:]]\\+ rpm" -r racks', unordered: true }, { cmd: 'grep -m 1 relay logs/cascade.log' }, { cmd: 'grep --count rack racks/README' },
  { cmd: 'grep -in "WARDEN" -r racks', unordered: true }, { cmd: 'grep "" racks/r02/status.txt' }, { cmd: 'grep -v "" racks/r02/status.txt; echo $?' },
  { cmd: 'grep -c relay logs/empty.log' }, { cmd: 'grep rack < racks/README' }, { cmd: 'grep -r rack racks > out.txt; grep -c rack out.txt' },
  { cmd: 'grep -vc rack racks/README' }, { cmd: 'grep -ow "rack" racks/README' }, { cmd: 'grep -E "^[a-z]+:" racks/r01/status.txt' },
  { cmd: 'grep "a.c" racks/README' }, { cmd: 'grep -E "0+ rpm" racks/r01/status.txt racks/r02/status.txt' }, { cmd: 'grep "s\\." racks/README' },
  { cmd: 'grep -n "" alpha Zeta.md' }, { cmd: 'grep -E "rack|fans" racks/r02/status.txt' }, { cmd: 'grep "rack|fans" racks/r02/status.txt; echo $?' },
  { cmd: 'grep -e' }, { cmd: 'grep -m' }, { cmd: 'grep -m x rack racks/README' }, { cmd: 'grep "*rack" racks/README' }, { cmd: 'grep -E "a{2,}" racks/README; echo $?' },
  { cmd: 'grep -i "^r" racks/README' }, { cmd: 'grep "[^a-z ]" racks/r02/status.txt' }, { cmd: 'grep -c "" logs/cascade.log' }, { cmd: 'grep -rh fans racks', unordered: true },
  { cmd: 'grep -r rack racks/r01 racks/r02', unordered: true }, { cmd: 'grep -rc rack racks/r01', unordered: true }, { cmd: 'grep --bogus x' },
  // ---- edge cases and error wording (second batch)
  { cmd: 'find . -o -name a' }, { cmd: 'find . -name a -o' }, { cmd: 'find . !' }, { cmd: 'find . -not' }, { cmd: 'find . -a' },
  { cmd: 'find . -size x' }, { cmd: 'find . -size 2q' }, { cmd: 'find . -newer nope' }, { cmd: 'find . -name a b' },
  { cmd: 'find . -type ""' }, { cmd: 'find racks -type f,d', unordered: true }, { cmd: 'find racks -print -print', unordered: true },
  { cmd: 'find ""' }, { cmd: 'find . -maxdepth 0' }, { cmd: 'find racks -mindepth 1 -maxdepth 1 -type d', unordered: true },
  { cmd: 'find . -false' }, { cmd: 'find -iname readme', unordered: true }, { cmd: 'find racks -name "*.TXT" -o -iname "*.csv"', unordered: true },
  { cmd: 'find racks/r02 -newer racks/r01/status.txt', unordered: true }, { cmd: 'find racks -type d -empty -delete && ls racks' },
  { cmd: 'grep -E "[" notes.txt' }, { cmd: 'grep "[a" notes.txt' }, { cmd: 'grep "a\\{2" notes.txt' }, { cmd: 'grep "[[:foo:]]" notes.txt' },
  { cmd: 'grep "x\\)" notes.txt' }, { cmd: 'grep -E "*x" notes.txt; echo $?' }, { cmd: 'grep -E "x)" racks/README; echo $?' },
  { cmd: 'grep -lv rack racks/README racks/manifest.csv' }, { cmd: 'grep -n rack racks/README racks/manifest.csv' },
  { cmd: 'grep --regexp=fans racks/r01/status.txt' }, { cmd: 'grep --max-count=1 rack racks/README' }, { cmd: 'grep --count=2 x' },
  { cmd: 'cat racks/README | grep -H rack' }, { cmd: 'grep rack - < racks/README' }, { cmd: 'grep -c rack racks/README - < racks/manifest.csv' },
  { cmd: 'grep -E "a{2" racks/README; echo $?' }, { cmd: 'grep -x "" racks/README; echo $?' }, { cmd: 'grep -i -e RACK -e fans racks/r02/status.txt' },
  { cmd: 'grep "[[:upper:]][[:lower:]]*:" racks/README' }, { cmd: 'grep -E "^(rack|fans)" racks/r01/status.txt' }, { cmd: 'grep "\\(0\\)\\1" racks/README' },
  { cmd: 'cp -r racks/ r3 && ls r3' }, { cmd: 'rm -r racks/r0* && ls racks' }, { cmd: 'mv -n alpha newname && ls newname' },
  { cmd: 'cp -rv racks/r01 racks/r02 archive', unordered: true }, { cmd: 'cp -f -n alpha notes.txt; cat notes.txt' }, { cmd: 'mv -f -n alpha notes.txt; cat notes.txt' }, { cmd: 'mv -n -f alpha notes.txt; cat notes.txt' }, { cmd: 'mv -fn alpha notes.txt' }, { cmd: 'rm -dr racks/r02 && ls racks' },
  { cmd: 'mv racks/r01/status.txt racks/r02/status.txt && cat racks/r02/status.txt' }, { cmd: 'cp racks/r01/status.txt racks/r02 && cat racks/r02/status.txt' },
  // ---- pipes, redirection and wildcards with the new commands
  { cmd: 'grep relay logs/cascade.log | grep -c "sweep in 1 min"' }, { cmd: 'find . -name "*.txt" > list.txt; grep -c txt list.txt' },
  { cmd: 'ls many | grep relay' }, { cmd: 'cat logs/cascade.log | grep "relay\\[103\\]" | grep -c "in [0-9] min"' },
  { cmd: 'grep -h rpm racks/*/status.txt >> notes.txt && cat notes.txt' }, { cmd: 'cp racks/README r && grep -c rack r' },
  { cmd: 'rm nope 2> err.txt; cat err.txt' }, { cmd: 'mv many/*.log logs/ && ls logs' }, { cmd: 'ls racks/r0*' },
  { cmd: 'rm many/[a-c]* && ls many | grep -c ""' }, { cmd: 'grep -l rack racks/* 2>&1', unordered: false },
  { cmd: 'echo "rack 04: new" >> racks/README && grep -c rack racks/README' }, { cmd: 'cp racks/manifest.csv m.csv && grep -v id m.csv > m2.csv && cat m2.csv' },
];

// Safety: every case runs for real inside a temporary folder. Never let one reach outside it.
for (const c of CASES) {
  const line = c.real ?? c.cmd;
  if (/(^|[\s=<>|;&(])\//.test(line) || /\.\.\/\.\.\/\.\./.test(line)) throw new Error(`unsafe fixture case (absolute path or escape): ${line}`);
}

const now = Math.floor(Date.now() / 1000) * 1000;
const results = [];
for (const c of CASES) {
  const base = mkdtempSync(join(tmpdir(), 'neon-fx-'));
  // build entries, then set times deepest-first so directory times stick
  for (const e of tree.entries) {
    const p = join(base, e.path);
    if (e.type === 'dir') mkdirSync(p, { recursive: true });
    else writeFileSync(p, e.content);
  }
  for (const e of [...tree.entries].sort((a, b) => b.path.split('/').length - a.path.split('/').length)) {
    const t = (now - e.age * 1000) / 1000;
    utimesSync(join(base, e.path), t, t);
  }
  const home = join(base, 'home/op');
  const env = { PATH: '/usr/bin:/bin', HOME: home, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8', TZ: 'UTC', TERM: 'dumb' };
  const r = spawnSync('bash', ['--norc', '--noprofile', '-c', c.real ?? c.cmd], { cwd: home, env, encoding: 'utf8' });
  const norm = (s) =>
    s
      .split(base + '/').join('/') // the temporary folder stands in for "/"
      .split(base).join('/')
      .replace(/^bash: (-c: )?line \d+: /gm, 'bash: ')
      .replace(/^bash: `.*'\n/gm, ''); // non-interactive bash echoes the bad line after a syntax error
  results.push({ ...c, stdout: norm(r.stdout), stderr: norm(r.stderr), exit: r.status });
  execFileSync('rm', ['-rf', '--', base]);
}

const out = {
  _about: 'Real bash + GNU coreutils output for each case. Generated by tools/fixtures/gen-coreutils.mjs. Do not edit by hand.',
  generated: new Date(now).toISOString(),
  now,
  versions: {
    bash: execFileSync('bash', ['--version'], { encoding: 'utf8' }).split('\n')[0],
    coreutils: execFileSync('ls', ['--version'], { encoding: 'utf8' }).split('\n')[0],
  },
  user: execFileSync('id', ['-un'], { encoding: 'utf8' }).trim(),
  cases: results,
};
writeFileSync(join(ROOT, 'tests/unit/fixtures/coreutils.json'), JSON.stringify(out, null, 1));
console.log(`${results.length} cases recorded (${out.versions.bash}; ${out.versions.coreutils})`);
