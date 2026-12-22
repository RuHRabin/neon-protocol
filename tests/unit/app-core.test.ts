import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../src/app/events';
import { StateMachine, TRANSITIONS, type AppStateId } from '../../src/app/state';
import { formatReport, type SystemReport } from '../../src/app/report';

describe('EventBus', () => {
  it('delivers payloads to subscribers and supports unsubscribe', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const off = bus.on('quality:changed', fn);
    bus.emit('quality:changed', { preset: 'medium' });
    off();
    bus.emit('quality:changed', { preset: 'high' });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ preset: 'medium' });
    expect(bus.listenerCount('quality:changed')).toBe(0);
  });

  it('once() fires a single time', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.once('audio:muted', fn);
    bus.emit('audio:muted', { muted: true });
    bus.emit('audio:muted', { muted: false });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a throwing handler does not stop the others', () => {
    const bus = new EventBus();
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const good = vi.fn();
    bus.on('boot:connected', () => {
      throw new Error('boom');
    });
    bus.on('boot:connected', good);
    bus.emit('boot:connected', {});
    expect(good).toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('StateMachine', () => {
  it('starts in boot and follows legal transitions', () => {
    const fsm = new StateMachine();
    const seen: string[] = [];
    fsm.onTransition((f, t) => seen.push(`${f}>${t}`));
    fsm.go('title');
    fsm.go('location');
    fsm.go('terminal');
    fsm.go('location');
    expect(fsm.state).toBe('location');
    expect(seen).toEqual(['boot>title', 'title>location', 'location>terminal', 'terminal>location']);
  });

  it('rejects illegal transitions and keeps its state', () => {
    const fsm = new StateMachine();
    expect(() => fsm.go('terminal')).toThrow(/Illegal state transition/);
    expect(fsm.state).toBe('boot');
  });

  it('every state can reach every other state through some path', () => {
    const states = Object.keys(TRANSITIONS) as AppStateId[];
    for (const from of states) {
      const seen = new Set<AppStateId>([from]);
      const queue = [from];
      while (queue.length) {
        const s = queue.shift() as AppStateId;
        for (const n of TRANSITIONS[s]) {
          if (!seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
        }
      }
      // boot is only the entry state
      for (const to of states.filter((s) => s !== 'boot')) expect(seen.has(to), `${from} -> ${to}`).toBe(true);
    }
  });
});

describe('formatReport', () => {
  const base: SystemReport = {
    build: 'v0.0.1-m0', userAgent: 'UA', renderer: 'Mesa Intel(R) UHD Graphics 620', vendor: 'Intel',
    webgl2: true, software: false, integrated: true, maxTextureSize: 16384, screen: '1920x1080',
    devicePixelRatio: 1, deviceMemoryGb: 4, cpuCores: 4, preset: 'low', presetSource: 'auto',
    view: 'the live Hideout behind the menu', avgFps: 41.26, lowFps: 18.4, storage: true, pointerLock: 'locked', embedded: false,
  };

  it('contains every field a tester needs', () => {
    const t = formatReport(base);
    expect(t).toContain('v0.0.1-m0');
    expect(t).toContain('Mesa Intel(R) UHD Graphics 620 (Intel)');
    expect(t).toContain('software rendering: no');
    expect(t).toContain('4 GB');
    expect(t).toContain('41.3 fps avg');
    expect(t).toContain('the live Hideout behind the menu, last few seconds — not the full benchmark'); // said "boot screen" until M6b
    expect(t).toContain('Mouse capture: locked');
  });

  it('flags blocked storage and missing hints plainly', () => {
    const t = formatReport({ ...base, storage: false, deviceMemoryGb: null, cpuCores: null });
    expect(t).toContain('BLOCKED');
    expect(t).toContain('not reported');
  });
});
