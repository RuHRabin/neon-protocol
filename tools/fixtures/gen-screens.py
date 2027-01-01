"""
Records what the REAL nano shows, key by key.

    pip install pyte
    python3 tools/fixtures/gen-screens.py        (needs nano 7)

nano runs in a temporary folder on a terminal of its own (80 x 24) that pyte draws. Each scene is a list of
keys; after every one the whole screen, the reversed (inverted) stretches and the cursor are written down, and at
the end the file. Output: tests/unit/fixtures/nano.json, compared by tests/unit/neonos-nano.test.ts.
"""
import fcntl, json, os, pty, select, shutil, struct, subprocess, tempfile, termios, time
import pyte

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../tests/unit/fixtures/nano.json')
KEYS = {
    'Enter': '\r', 'Backspace': '\x7f', 'Delete': '\x1b[3~', 'ArrowUp': '\x1b[A', 'ArrowDown': '\x1b[B', 'ArrowRight': '\x1b[C', 'ArrowLeft': '\x1b[D',
    'Home': '\x1b[H', 'End': '\x1b[F', 'PageUp': '\x1b[5~', 'PageDown': '\x1b[6~', 'Tab': '\t', 'Escape': '\x1b',
}
FILES = {
    'notes.txt': 'first line\nsecond line\nthird line\n',
    'door.sh': '#!/bin/bash\nread name\nif [ "$name" = wren ]; then\n  echo open\nfi\n',
    'long.txt': ''.join(f'line {i}\n' for i in range(1, 61)),
    'wide.txt': 'x' * 70 + 'abcdefghijklmnopqrstuvwxyz\nshort\n',
    'empty.txt': '', 'noend.txt': 'no line end',
}
SCENES = [
    ('a new file', 'nano new.sh', ['e', 'c', 'h', 'o', ' ', 'h', 'i', 'Enter', '^O', 'Enter', '^X']),
    ('open, change, save on the way out', 'nano notes.txt', ['ArrowDown', 'End', '!', '^X', 'y', 'Enter']),
    ('change and don’t save', 'nano notes.txt', ['x', '^X', 'n']),
    ('change, then stay', 'nano notes.txt', ['x', '^X', '^C', 'Backspace', '^X', 'n']),
    ('nothing changed', 'nano notes.txt', ['ArrowRight', 'ArrowDown', '^X']),
    ('moving about', 'nano door.sh', ['ArrowDown', 'ArrowDown', 'End', 'ArrowRight', 'Home', 'ArrowLeft', 'ArrowUp', 'End', 'ArrowDown', '^A', '^E', '^C']),
    ('cut and paste', 'nano notes.txt', ['ArrowDown', '^K', '^U', '^U', '^K', '^K', '^K', '^O', 'Enter', '^X']),
    ('typing in the middle', 'nano notes.txt', ['ArrowRight', 'ArrowRight', 'Enter', 'Tab', 'z', 'Backspace', 'Backspace', 'Backspace', 'Delete', '^O', 'Enter', '^X']),
    ('a long file', 'nano long.txt', ['PageDown', 'PageDown', 'PageUp', 'ArrowDown'] + ['ArrowDown'] * 20 + ['^X']),
    ('a wide line', 'nano wide.txt', ['End', 'ArrowDown', 'ArrowUp', 'End', 'ArrowLeft', 'Home', '^X']),
    ('without a name', 'nano', ['h', 'i', '^O', 'a', '.', 't', 'x', 't', 'Enter', '^X']),
    ('without a name, given up', 'nano', ['h', '^O', '^C', '^X', 'n']),
    ('an empty file', 'nano empty.txt', ['^K', '^U', '^X']),
    ('a file without a last line end', 'nano noend.txt', ['End', '.', '^O', 'Enter', '^X']),
    ('search', 'nano long.txt', ['^W', 'l', 'i', 'n', 'e', ' ', '4', '2', 'Enter', '^W', 'Enter', '^W', 'z', 'z', 'Enter', '^X']),
    ('go to a line', 'nano long.txt', ['^_', '4', '4', 'Enter', '^_', 'x', 'Enter', '^X']),
    ('a folder', 'nano sub', ['^X']),
    ('a file that may not be written', 'nano locked.txt', ['z', '^O', 'Enter', '^X', 'n']),
    ('a folder that is not there', 'nano nowhere/x.txt', ['z', '^O', 'Enter', '^C', '^X', 'n']),
    ('saving under another name', 'nano notes.txt', ['^O', 'Backspace', 'Backspace', 'Backspace', 'm', 'd', 'Enter', 'y', '^X']),
    ('saving over another file', 'nano notes.txt', ['z', '^O'] + ['Backspace'] * 9 + list('door.sh') + ['Enter', 'n', '^C', '^X', 'n']),
    ('starting on a line', 'nano +4 door.sh', ['^X']),
    ('keys it doesn’t know', 'nano notes.txt', ['^B', '^F', '^D', '^P', '^N', '^V', '^Y', '^X', 'n']),
    ('undo', 'nano notes.txt', ['a', 'b', 'Enter', 'M-U', 'M-U', '^X', 'n']),
]


def play(command, keys):
    work = tempfile.mkdtemp(prefix='neon-nano-')
    for n, t in FILES.items():
        with open(os.path.join(work, n), 'w') as f:
            f.write(t)
    os.mkdir(os.path.join(work, 'sub'))
    with open(os.path.join(work, 'locked.txt'), 'w') as f:
        f.write('locked\n')
    os.chmod(os.path.join(work, 'locked.txt'), 0o444)
    os.chmod(work, 0o755)
    if os.getuid() == 0:
        subprocess.run(['chown', '-R', 'nobody', work], check=True)
        os.chown(os.path.join(work, 'locked.txt'), 0, 0)
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(work)
        if os.getuid() == 0:
            os.setgid(65534)
            os.setuid(65534)
        os.execvpe('nano', command.split(), {'PATH': '/usr/bin:/bin', 'HOME': work, 'TERM': 'linux', 'LC_ALL': 'C.UTF-8'})
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
    screen = pyte.Screen(80, 24)
    stream = pyte.ByteStream(screen)

    def settle(first=0.35):
        end = time.time() + first
        while time.time() < end:
            if select.select([fd], [], [], 0.06)[0]:
                try:
                    data = os.read(fd, 65536)
                except OSError:
                    return False
                if not data:
                    return False
                stream.feed(data)
                end = max(end, time.time() + 0.08)
        return True

    def shot():
        rows = [''.join(screen.buffer[y][x].data for x in range(80)).rstrip() for y in range(24)]
        inverted = []
        for y in range(24):
            on = [screen.buffer[y][x].reverse for x in range(80)]
            if any(on):
                inverted.append([y, on.index(True), 80 - on[::-1].index(True)])
        return {'rows': rows, 'inverted': inverted, 'cursor': [screen.cursor.y, screen.cursor.x]}

    settle(0.8)
    shots = [shot()]
    for k in keys:
        if k in KEYS:
            data = KEYS[k]
        elif len(k) == 2 and k[0] == '^':
            data = chr(ord(k[1]) & 31)
        elif k.startswith('M-'):
            data = '\x1b' + k[2].lower()
        else:
            data = k
        try:
            os.write(fd, data.encode())
        except OSError:
            shots.append(None)
            continue
        shots.append(shot() if settle(0.6 if k == 'Escape' else 0.25) else None)
    try:
        os.kill(pid, 9)
    except ProcessLookupError:
        pass
    os.waitpid(pid, 0)
    os.close(fd)
    files = {}
    for n in sorted(os.listdir(work)):
        p = os.path.join(work, n)
        if os.path.isfile(p) and not n.startswith('.'):
            text = open(p).read()
            if FILES.get(n) != text and n != 'locked.txt':
                files[n] = text
    shutil.rmtree(work)
    return shots, files


scenes = []
for name, command, keys in SCENES:
    shots, files = play(command, keys)
    scenes.append({'name': name, 'command': command, 'keys': keys, 'shots': shots, 'files': files})
version = subprocess.run(['nano', '--version'], capture_output=True, text=True).stdout.split('\n')[0].strip()
with open(OUT, 'w') as f:
    json.dump({'_about': 'What the real nano showed after every key. Generated by tools/fixtures/gen-screens.py. Do not edit by hand.', 'version': version, 'files': {**FILES, 'locked.txt': 'locked\n'}, 'scenes': scenes}, f, ensure_ascii=False, separators=(',', ':'))
print(len(scenes), 'scenes,', sum(len(s['shots']) for s in scenes), 'screens recorded', f'({version})')
