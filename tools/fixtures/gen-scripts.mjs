/**
 * Records how REAL bash runs scripts: if, loops, case, functions, read, test, $( ), $(( )), here-documents,
 * and the messages it gives when something is wrong with one.
 *
 *   node tools/fixtures/gen-scripts.mjs
 *
 * Every case gets a fresh copy of tests/unit/fixtures/tree.json in a temporary folder, plus the script files it brings.
 * Output: tests/unit/fixtures/scripts.json, compared by tests/unit/neonos-scripts.test.ts. Normalised as in gen-coreutils.mjs.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FX = join(dirname(fileURLToPath(import.meta.url)), '../../tests/unit/fixtures');
const tree = JSON.parse(readFileSync(join(FX, 'tree.json'), 'utf8'));

/** A line typed at the prompt. */
const L = (cmd, more = {}) => ({ cmd, ...more });
/** A script called t.sh, started with arguments. */
const S = (body, args = '', more = {}) => ({ files: { 't.sh': `#!/bin/bash\n${body}\n` }, cmd: `./t.sh${args ? ` ${args}` : ''}`, ...more });

const CASES = [
  // ---- if
  L('if [ -f notes.txt ]; then echo yes; fi'), L('if [ -f nope ]; then echo yes; fi; echo $?'), L('if [ -d logs ]; then echo folder; else echo none; fi'),
  L('if [ -f nope ]; then echo a; elif [ -d ops ]; then echo b; else echo c; fi'), L('if grep -q relay notes.txt; then echo found; fi'),
  L('if ! grep -q wren notes.txt; then echo missing; fi'), L('if cat nope; then echo a; else echo "exit was $?"; fi'), L('if cd logs; then ls; fi; pwd'),
  L('if [ 1 = 1 ]\nthen\n  echo lines\nfi'), L('if [ 1 = 1 ]; then echo a; fi | cat'), L('if [ 1 = 1 ]; then echo a; cat nope; fi > out.txt 2>&1; cat out.txt'),
  L('true && echo yes'), L('false || echo no'), L('false; echo $?'), L('true --help; echo $?'), L('if false; then echo a; else echo b; fi'), L('while true; do echo once; break; done'), L('! true; echo $?'), S('set -e\ntrue\nfalse\necho never', '; echo $?'),
  L('if [ 1 = 2 ]; then echo a; fi && echo "status 0"'), L('if :; then :; fi; echo $?'), L('! cat notes.txt; echo $?'), L('! cat nope; echo $?'),
  // ---- for
  L('for n in 1 2 3; do echo $n; done'), L('for f in logs/*; do echo "file $f"; done'), L('for f in *.nope; do echo "$f"; done'), L('for x in "a b" c; do echo "[$x]"; done'),
  L('for x in; do echo never; done; echo $?'), L('for i in {1..4}; do echo -n "$i "; done; echo'), L('for d in racks/r0*; do cat "$d/status.txt"; done'), L('for x in $(cat alpha) z; do echo "<$x>"; done'),
  L('for i in 1 2 3; do if [ $i = 2 ]; then continue; fi; echo $i; done'), L('for i in 1 2 3; do if [ $i = 2 ]; then break; fi; echo $i; done'), L('for i in 1 2; do for j in a b; do echo $i$j; done; done'),
  L('for i in 1 2; do for j in a b; do if [ $j = b ]; then continue 2; fi; echo $i$j; done; done'), L('for i in 1 2; do for j in a b; do break 2; done; done; echo "$i$j"'),
  L('for i in 1 2 3; do echo $i; done | grep 2'), L('for i in 1 2; do echo $i; done > n.txt; cat n.txt'), L('for i\nin a b\ndo\necho $i\ndone'), L('for ((i=0; i<3; i++)); do echo $i; done'),
  S('for a; do echo "arg $a"; done', 'one "two three" four'), S('for a in "$@"; do echo "arg $a"; done', 'one "two three"'), S('for a in $@; do echo "arg $a"; done', 'one "two three"'), S('for a in "$*"; do echo "arg $a"; done', 'one "two three"'),
  L('break'), L('continue; echo after'), L('for i in 1 2; do break 0; done'), L('for i in 1; do break x; done'),
  // ---- while and until
  L('n=0; while [ $n -lt 3 ]; do echo $n; n=$((n+1)); done'), L('n=3; until [ $n -eq 0 ]; do echo $n; n=$((n-1)); done'), L('while read line; do echo "> $line"; done < racks/manifest.csv'),
  L('cat racks/manifest.csv | while read line; do echo "> $line"; done'), L('while IFS=, read id rack state; do echo "$rack is $state"; done < racks/manifest.csv'), L('while read a b; do echo "$b|$a"; done < racks/README'),
  L('while cat nope; do echo x; done; echo $?'), L('n=0; while :; do n=$((n+1)); if [ $n -ge 5 ]; then break; fi; done; echo $n'), L('while read l; do last=$l; done < alpha; echo "$last"'),
  L('cat alpha | while read l; do last=$l; done; echo "[$last]"'), L('n=1; while [ $n -le 2 ]\ndo\n  echo "round $n"\n  n=$((n + 1))\ndone'), L('while [ -f alpha ]; do rm alpha; echo gone; done'),
  // ---- case
  L('case abc in a*) echo starts;; esac'), L('case logs in logs|ops) echo known;; *) echo other;; esac'), L('case x in a) echo a;; b) echo b;; esac; echo $?'), L('case "" in "") echo empty;; esac'), L('x=Ada; case $x in [A-Z]*) echo upper;; *) echo lower;; esac'),
  L('case b in (a) echo 1;; (b) echo 2;; esac'), L('case a in a) echo 1;& b) echo 2;; c) echo 3;; esac'), L('case a in a) echo 1;;& [a-z]) echo 2;; *) echo 3;; esac'), L('case "a*" in "a*") echo exact;; esac'), L('case abc in "a*") echo no;; *) echo quoted;; esac'),
  S('case "$1" in\n  start)\n    echo "starting"\n    ;;\n  stop|halt) echo "stopping" ;;\n  *)\n    echo "usage: $0 start|stop" >&2\n    exit 2\nesac', 'halt'), S('case "$1" in\n  start) echo "starting" ;;\n  *)\n    echo "usage: $0 start|stop" >&2\n    exit 2\n    ;;\nesac', 'dance'),
  // ---- read
  L('echo "ada 7" | (read name n; echo "$n:$name")'), L('read x < alpha; echo "[$x]"'), L('read x < relay.cfg; echo "$? [$x]"'), L('echo "a b c d" | (read x y; echo "$y")'), L('echo "  spaced  " | (read x; echo "[$x]")'), L('echo "  spaced  " | (IFS= read x; echo "[$x]")'),
  L("echo 'a\\\\tb' | (read x; echo \"$x\")"), L("echo 'a\\\\tb' | (read -r x; echo \"$x\")"), L('echo hello | (read; echo "$REPLY")'), L('echo abcdef | (read -n 3 x; echo "$x")'), L('echo "a:b:c" | (IFS=: read x y z; echo "$z$y$x")'), L('echo yes | (read -p "Sure? " a; echo "$a")'),
  L('read 1x < alpha'), L('echo "a b" | (read -a list; echo "${list[1]}")', { skip: true }), S('read -r first\nread -r second\necho "2: $second"\necho "1: $first"', '< racks/README'), L('echo x | read v; echo "[$v]"'),
  // ---- test and [
  L('[ -e logs ]; echo $?'), L('[ -f logs ]; echo $?'), L('[ -d logs ]; echo $?'), L('[ -s relay.cfg ]; echo $?'), L('[ -s notes.txt ]; echo $?'), L('[ -r notes.txt ]; echo $?'), L('[ -x notes.txt ]; echo $?', { skip: true }), L('[ -z "" ]; echo $?'), L('[ -n "" ]; echo $?'), L('[ -n x ]; echo $?'),
  L('[ ]; echo $?'), L('[ x ]; echo $?'), L('[ "" ]; echo $?'), L('[ a = a ]; echo $?'), L('[ a == a ]; echo $?'), L('[ a != b ]; echo $?'), L('[ a = b ]; echo $?'), L('[ 3 -gt 2 ]; echo $?'), L('[ 3 -lt 2 ]; echo $?'), L('[ 2 -ge 2 -a 2 -le 2 ]; echo $?'), L('[ 1 -eq 2 -o 1 -ne 2 ]; echo $?'),
  L('[ ! -f nope ]; echo $?'), L('[ ! a = b ]; echo $?'), L('[ \\( a = a \\) -a b = b ]; echo $?'), L('test -f notes.txt && echo there'), L('test; echo $?'), L('test 5 -gt 10 || echo small'), L('[ a \\< b ]; echo $?'), L('[ notes.txt -nt logs/cascade.log ]; echo $?'), L('[ relay.cfg -nt notes.txt ]; echo $?'),
  L('[ a = a'), L('[ -f notes.txt'), L('[-f notes.txt]'), L('[ -f notes.txt]'), L('[ a -eq 1 ]'), L('[ 1 -eq b ]; echo $?'), L('x=; [ $x = a ]; echo $?'), L('x="a b"; [ $x = a ]; echo $?'), L('[ a b ]; echo $?'), L('[ a b c d ]; echo $?'), L('[ -q x ]; echo $?'), L('[ 1 = 1 ] && [ 2 = 2 ] && echo both'), L('test a = a ]; echo $?'), L('[ 1 -xx 2 ]; echo $?'), L('[ -gt 5 ]; echo $?'),
  // ---- [[
  L('[[ a = a ]] && echo same'), L('[[ abc == a* ]] && echo pattern'), L('[[ abc == "a*" ]] || echo literal'), L('[[ -f notes.txt && -d logs ]]; echo $?'), L('[[ a = b || c = c ]]; echo $?'), L('x="a b"; [[ $x = "a b" ]] && echo quoted'), L('x=; [[ $x = a ]]; echo $?'), L('[[ ! -f nope ]] && echo none'), L('[[ relay42 =~ ^relay[0-9]+$ ]] && echo match'), L('[[ 5 -gt 3 ]] && echo more'), L('[[ (a = a) && (b = b) ]]; echo $?'), L('[[ a < b ]] && echo before'), L('[[ -z $nothing ]] && echo empty'), L('[[ relay-42 =~ ([a-z]+)-([0-9]+) ]] && echo ok'),
  // ---- arithmetic
  L('echo $((2 + 3 * 4))'), L('echo $(( (2 + 3) * 4 ))'), L('echo $((7 / 2)) $((7 % 2)) $((-7 / 2)) $((-7 % 3))'), L('echo $((2 ** 10))'), L('x=5; echo $((x + 1)) $(($x * 2))'), L('echo $((nothing + 1))'), L('x=5; ((x++)); echo $x'), L('x=5; echo $((x++)) $x $((++x)) $x'), L('((1 > 2)); echo $?'), L('((3)); echo $?'), L('if (( 4 > 3 )); then echo more; fi'), L('x=2; ((x += 3)); echo $x'), L('echo $((1 < 2 && 2 < 3)) $((1 ? 7 : 8))'), L('echo $((0x1f)) $((010))'), L('echo $((1 / 0))'), L('echo $((2 +))'), L('echo $((08))'), L('x=abc; echo $((x))'), L('echo $((!0)) $((~5)) $((6 & 3)) $((6 | 3)) $((6 ^ 3)) $((1 << 4))'), L('x="3 4"; echo $((x))'), L('a=2; b=3; echo "$((a * b)) is $a times $b"'), L('let x=3+4; echo $x', { skip: true }), L('echo $((3 > 2)) $((3 == 2))'),
  // ---- command substitution
  L('echo "it is $(cat alpha)"'), L('x=$(ls logs); echo "$x"'), L('x=$(ls logs); echo $x'), L('echo `cat alpha`'), L('echo $(echo $(echo deep))'), L('echo "[$(echo "a  b")]"'), L('n=$(grep -c relay logs/cascade.log); echo "$n lines"'), L('x=$(cat nope); echo "$? [$x]"'), L('echo $(cat nope) end; echo $?'), L('cat $(find . -name old.txt)'), L('echo "$(cd logs; pwd)"; pwd'), L('echo $(< alpha)'), L('x=$(echo one; echo two); echo "$x"'), L('echo "a$(echo)b"'), L('x=`echo \\`echo in\\``; echo $x'), L('echo $(echo ")")'), L("echo $(echo ')' '(')"), L('echo "$(echo "$(echo "x y")")"'),
  // ---- parameters
  L('x=relay.cfg; echo ${x%.cfg} ${x#re} ${x##*.}'), L('p=srv/relay/in.log; echo ${p##*/} ${p%/*}'), L('echo ${nothing:-default}'), L('x=; echo "${x-unset}|${x:-empty}"'), L('echo ${y:=set}; echo $y'), L('x=hello; echo ${#x}'), L('x=hello; echo ${x:1:3} ${x:2}'), L('x=a-b-c; echo ${x/-/+} ${x//-/+}'), L('x=neon; echo ${x^^} ${x^}'), L('x=NEON; echo ${x,,}'), L('echo ${x:+yes}none; x=1; echo ${x:+yes}'), L('echo ${gone:?not there}; echo after'), L('x=5; echo "${x}th"'), L('echo ${x y}'), L("x='*'; echo $x | cat; echo \"$x\""), L('x="a   b"; echo $x; echo "$x"'),
  S('echo "$# $1 $2 $0"', 'a "b c"'), S('shift; echo "$1 $#"', 'a b c'), S('shift 2; echo "$@"', 'a b c d'), S('shift 5; echo "$? $@"', 'a b'), S('echo ${10} $10', '1 2 3 4 5 6 7 8 9 ten'), S('echo "${1:-nobody}"'), S('while [ $# -gt 0 ]; do echo "$1"; shift; done', 'x y z'),
  // ---- groups, subshells, functions
  L('(cd logs; pwd); pwd'), L('{ echo a; echo b; } | cat -n'), L('{ echo a; echo b; } > g.txt; cat g.txt'), L('x=1; (x=2); echo $x'), L('x=1; { x=2; }; echo $x'), L('(exit 3); echo $?'), L('greet() { echo "hi $1"; }; greet ada; greet'), L('f() { return 4; }; f; echo $?'), L('f() { echo $1; }; f one > o.txt; cat o.txt'), L('f() { local x=in; echo $x; }; x=out; f; echo $x'), L('f() { x=in; }; x=out; f; echo $x'), L('function f { echo old style; }; f'), L('f() { echo "$# args"; }; f a b c'), L('f() { cat; }; echo piped | f'), L('f() { if [ "$1" -gt 0 ]; then echo $1; f $(($1 - 1)); fi; }; f 3'), L('local x=1'), L('return 3'), L('f() { echo a; return; echo b; }; f; echo $?'), L('f () (cd logs; pwd); f; pwd'), L('{ echo a; }; echo b'), L('{echo a;}'),
  // ---- here-documents
  L('cat <<EOF\none\ntwo\nEOF'), L('x=5; cat <<EOF\nx is $x\nEOF'), L("x=5; cat <<'EOF'\nx is $x\nEOF"), L('cat > new.sh <<EOF\necho made\nEOF\ncat new.sh'), L('cat <<-EOF\n\tindented\n\tEOF\necho after'), L('cat <<EOF | cat -n\na\nb\nEOF'), L('while read l; do echo "<$l>"; done <<EOF\na b\nc\nEOF'), L('cat <<< "a here string"'), L('read a b <<< "one two"; echo $b'), L('cat <<EOF\n$(echo sub) \\$x $((1+1))\nEOF'), L('cat <<A; cat <<B\na\nA\nb\nB'),
  // ---- scripts as files
  S('echo hello'), S('echo a\ncat nope\necho b'), S('nosuch\necho after'), S('cd logs\npwd', '; pwd'), S('exit 3', '; echo $?'), S('cat nope', '; echo $?'), S('echo one\nexit\necho two'), S('# a comment\necho "x" # another\n\necho y'), S('echo "$0"'), S('x=1\necho $x', '; echo "[$x]"'), S('echo $y', '', { pre: 'y=5' }), S('echo $y', '', { pre: 'export y=5' }), S('echo a; echo b >&2', '2> e.txt; cat e.txt'), S('echo $1 | grep -c x', 'xx'), S('set -e\necho a\ncat nope\necho b', '; echo $?'), S('set -u\necho a\necho $nope\necho b', '; echo $?'), S('set -x\nx=1\necho "a $x"\nif [ $x = 1 ]; then echo yes; fi'), S('for f in logs/*.log; do\n  if [ -s "$f" ]; then\n    echo "$f: $(grep -c "" "$f") lines"\n  else\n    echo "$f: empty"\n  fi\ndone'),
  { files: { 'a.sh': 'echo from a\nx=7\n' }, cmd: 'bash a.sh; echo "[$x]"' }, { files: { 'a.sh': 'echo from a\nx=7\n' }, cmd: 'source a.sh; echo "[$x]"' }, { files: { 'a.sh': 'echo from a\nx=7\n' }, cmd: '. ./a.sh; echo "[$x]"' }, { files: { 'a.sh': 'echo "$1"\n' }, cmd: 'bash a.sh one' }, { files: { 'a.sh': 'echo x\n' }, cmd: './a.sh', mode: 0o644 }, L('bash -c "echo in; exit 4"; echo $?'), L("bash -c 'echo $0 $1' name arg"), L('bash nope.sh; echo $?'), L('bash logs; echo $?'), L('source nope.sh; echo $?'), L('source; echo $?'), { files: { 'a.sh': 'x=1\necho "a $x"\n' }, cmd: 'bash -x a.sh' }, { files: { 'a.sh': 'if [ 1 = 1 ]; then\necho a\n' }, cmd: 'bash -n a.sh; echo $?' }, { files: { 'a.sh': 'echo fine\n' }, cmd: 'bash -n a.sh; echo $?' },
  L('echo "echo hi" | bash'), L('echo "read x; echo [\\$x]" > r.sh; echo in | bash r.sh'),
  // ---- broken scripts
  S('echo a\nif [ 1 = 1 ]; then\necho b', '; echo $?'), S('echo a\nif [ 1 = 1 ]\necho b\nfi', '; echo $?'), S('echo a\nfor i in 1 2\necho $i\ndone', '; echo $?'), S('echo a\ndone', '; echo $?'), S('echo a\nfi', '; echo $?'), S('echo "a\necho b', '; echo $?'), S('echo a\nif [ 1 = 1 ]; then\nfi', '; echo $?'), S('echo a )', '; echo $?'), S('while [ 1 = 2 ]; do\necho a', '; echo $?'), S('echo a\n\nif [ 1 = 1 ] then\n  echo b\nfi', '; echo $?'), S('case x in\nx) echo a\n', '; echo $?'), S('f() {\necho a\n', '; echo $?'), S('echo $(echo a', '; echo $?'), S('x = 5\necho $x', '; echo $?'), S('echo a\n[1 = 1]\necho b', '; echo $?'), S('if [ 1 = 1 ]; then echo a; else; echo b; fi', '; echo $?'), S('}', '; echo $?'), S('echo a;;', '; echo $?'), S('echo a\necho b |\n', '; echo $?'), S('echo a &&\necho b', '; echo $?'),
  L('if [ 1 = 1 ]; then echo a; done'), L('for in 1 2; do echo a; done'), L('done'), L('then'), L('do echo a'), L('for 1x in a; do echo b; done'), L('echo a; fi'), L('( echo a'), L('echo a )'), L('{ echo a'), L('if'), L('case a'), L('for i in 1 2; echo $i; done'), L('while'), L('echo if then else fi'), L('echo done'), L('echo {'), L('echo }'),
  // ---- variables and quoting around all this
  L('unset x; x=1; unset x; echo "[$x]"'), L('export z=9; bash -c "echo \\$z"'), L('z=9; bash -c "echo [\\$z]"'), L('z=9 bash -c "echo [\\$z]"; echo "[$z]"'), L('readonly r=1; r=2; echo $r', { skip: true }), L('a=1 b=2; echo $a$b'), L('x=1; x+=2; echo $x'), L("echo $'a\\tb\\n'"), L('echo "a\nb"'), L('echo a \\\n  b'), L('x=$(echo a) y=$x; echo $y'), L('set a b c; echo $2 $#'), L('set -- x y; echo $1'), L('type cd', { skip: true }), L(':; echo $?'), L(': > made.txt; ls made.txt'), L('echo "$(for i in 1 2 3; do echo $i; done)"'), L('for i in 1 2 3; do echo $i; done | while read n; do echo $((n * 2)); done'), L('ls | while read f; do if [ -d "$f" ]; then echo "$f/"; fi; done'), L('n=0; for f in many/*; do n=$((n + 1)); done; echo "$n files"'), L('[ "$(cat alpha)" = a ] && echo equal'), L('x=3; [ $x -gt 2 ] && echo big || echo small'), L('for f in *.txt *.md; do mv "$f" "old-$f"; done; ls'), L('until cat ready; do echo ready > ready; done'), L('echo $((RANDOM >= 0))'), L('[ $$ -gt 0 ] && echo pid'),
  // ---- eval order, exit statuses
  L('cat nope | cat; echo $?'), L('cat nope || echo rescued'), L('x=$(cat nope) || echo rescued'), L('f() { cat nope; }; f || echo rescued'), L('for i in 1 2; do cat nope; done; echo $?'), L('if cat nope; then :; fi; echo $?'), L('{ cat nope; } 2> /dev/null; echo $?', { real: '{ cat nope; } 2> nul; echo $?' }), L('(cat nope) 2>&1 | cat'), L('! :; echo $?'), L('exit 5'), L('(echo a; exit 2; echo b); echo $?'), L('f() { exit 7; echo no; }; f; echo never'),
  // ---- questions before something is lost
  L('echo y | rm -i alpha; ls alpha'), L('echo n | rm -i alpha; ls alpha'), L('echo yes | rm -i relay.cfg; ls relay.cfg'), L('rm -i alpha < relay.cfg; ls alpha'), L('rm -i alpha notes.txt Zeta.md <<EOF\ny\nn\nY\nEOF\nls'), L('echo y | rm -i nope'), L('echo y | rm -fi alpha; ls alpha'), L('echo n | rm -if alpha; ls alpha'),
  L('rm -ri racks/r02 <<EOF\ny\ny\ny\ny\nEOF\nls racks'), L('rm -ri racks/r02 <<EOF\ny\nn\nn\ny\nEOF\nls racks/r02'), L('echo n | rm -ri racks/r02; ls racks/r02'), L('echo y | rm -ri ops; ls -d ops'), L('echo y | rm -iv alpha'),
  L('echo y | cp -i alpha notes.txt; cat notes.txt'), L('echo n | cp -i alpha notes.txt; echo $?; cat notes.txt'), L('echo n | cp -i alpha fresh.txt; cat fresh.txt'), L('echo n | cp -if alpha notes.txt; echo $?; cat notes.txt'), L('cp -ri racks/r01 racks/r02 logs < relay.cfg; ls logs'),
  L('echo y | mv -i alpha notes.txt; cat notes.txt; ls alpha'), L('echo n | mv -i alpha notes.txt; echo $?; ls alpha'), L('echo n | mv -if alpha notes.txt; echo $?; ls alpha'), L('echo n | mv -fi alpha notes.txt; echo $?; ls alpha'), L('echo n | mv -i alpha beta; ls beta'),
  // ---- jobs that end at once
  L('echo a & wait; echo b'), L('(exit 3) & wait $!; echo $?'), L('{ echo late; } & wait'), L('wait; echo $?'), L('kill -l 15'), L('kill -l TERM'), L('kill -l 9 15 1'), L('kill'), L('kill abc'), L('kill -FOO 1'), L('kill %3'), L('kill -9'), L('kill -l 99'), L('jobs'), L('fg'), L('fg %2'), L('bg'), L('wait %4'), L('kill -s'),
];

const cases = CASES.filter((c) => !c.skip);
for (const c of cases) {
  // relative paths only: nothing may reach outside the temporary folder
  const text = `${c.real ?? c.cmd}\n${Object.values(c.files ?? {}).join('\n')}`.replace(/#!\/bin\/bash/g, '');
  if (/(^|[\s=<>|;&("])\/[a-z]/m.test(text) || /\.\.\/\.\.\/\.\./.test(text)) throw new Error(`unsafe case (absolute path or escape): ${text}`);
}
const now = Math.floor(Date.now() / 1000) * 1000;
const results = [];
for (const c of cases) {
  const base = mkdtempSync(join(tmpdir(), 'neon-fx-'));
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
  for (const [n, text] of Object.entries(c.files ?? {})) {
    writeFileSync(join(home, n), text);
    chmodSync(join(home, n), c.mode ?? 0o755);
  }
  const line = `${c.pre ? `${c.pre}; ` : ''}${c.real ?? c.cmd}`;
  const env = { PATH: '/usr/bin:/bin', HOME: home, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8', TZ: 'UTC', TERM: 'dumb' };
  const r = spawnSync('bash', ['--norc', '--noprofile', '-c', line], { cwd: home, env, encoding: 'utf8', input: '', timeout: 10_000 });
  if (r.error) throw new Error(`${line}: ${r.error.message}`);
  const norm = (s) =>
    s
      .split(base + '/').join('/')
      .split(base).join('/')
      .replace(/^bash: (-c: )?line \d+: /gm, 'bash: ')
      .replace(/^bash: `[^]*?'\n/gm, ''); // the bad line, shown again after a syntax error on a command line
  const { files, mode, pre } = c;
  results.push({ ...(files ? { files } : {}), ...(mode ? { mode } : {}), cmd: `${pre ? `${pre}; ` : ''}${c.cmd}`, stdout: norm(r.stdout), stderr: norm(r.stderr), exit: r.status });
  execFileSync('rm', ['-rf', '--', base]);
}
const out = {
  _about: 'How real bash runs each script or line. Generated by tools/fixtures/gen-scripts.mjs. Do not edit by hand.',
  generated: new Date(now).toISOString(),
  now,
  versions: { bash: execFileSync('bash', ['--version'], { encoding: 'utf8' }).split('\n')[0] },
  cases: results,
};
writeFileSync(join(FX, 'scripts.json'), JSON.stringify(out, null, 1));
console.log(`${results.length} cases recorded (${out.versions.bash})`);
