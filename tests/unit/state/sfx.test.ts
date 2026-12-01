import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSoundEngine, MUTE_STORAGE_KEY, sfx } from '../../../src/audio/sfx';

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockAudioContext {
  state: AudioContextState;
  currentTime: number;
  destination: object;
  oscillators: MockOscillator[];
  gains: MockGain[];
  createOscillator: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function createMockAudioContext(
  initialState: AudioContextState = 'running',
): MockAudioContext {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];

  const ctx: MockAudioContext = {
    state: initialState,
    currentTime: 1.5,
    destination: { kind: 'destination' },
    oscillators,
    gains,
    createOscillator: vi.fn(() => {
      const osc: MockOscillator = {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain: MockGain = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => {
      ctx.state = 'closed';
      return Promise.resolve();
    }),
  };

  return ctx;
}

describe('Web Audio SFX engine', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).AudioContext;
    delete (window as unknown as Record<string, unknown>).webkitAudioContext;
    window.localStorage.clear();
  });

  it('completes all 7 play methods silently without throwing in default jsdom (no AudioContext)', () => {
    const engine = createSoundEngine({ storage: null });

    expect(() => {
      engine.playPlace();
      engine.playPathStep(0);
      engine.playPathStep(5);
      engine.playImpossible();
      engine.playProofSuccess();
      engine.playProofFail();
      engine.playUiClick();
      engine.playTurnChange();
      engine.dispose();
    }).not.toThrow();

    expect(typeof sfx.playPlace).toBe('function');
  });

  it('lazily creates AudioContext on first unmuted play and schedules all 7 distinct sounds with onended cleanup', () => {
    const mockCtx = createMockAudioContext('running');
    const createAudioContext = vi.fn(() => mockCtx as unknown as AudioContext);
    const engine = createSoundEngine({ createAudioContext, storage: null });

    expect(createAudioContext).not.toHaveBeenCalled();

    engine.playPlace();
    expect(createAudioContext).toHaveBeenCalledTimes(1);
    const afterPlace = mockCtx.oscillators.length;
    expect(afterPlace).toBeGreaterThanOrEqual(2);

    engine.playPathStep(0);
    const afterStep0 = mockCtx.oscillators.length;
    expect(afterStep0).toBeGreaterThan(afterPlace);

    engine.playImpossible();
    const afterImp = mockCtx.oscillators.length;
    expect(afterImp).toBeGreaterThan(afterStep0);

    engine.playProofSuccess();
    const afterSuccess = mockCtx.oscillators.length;
    expect(afterSuccess).toBeGreaterThan(afterImp);

    engine.playProofFail();
    const afterFail = mockCtx.oscillators.length;
    expect(afterFail).toBeGreaterThan(afterSuccess);

    engine.playUiClick();
    const afterClick = mockCtx.oscillators.length;
    expect(afterClick).toBeGreaterThan(afterFail);

    engine.playTurnChange();
    const afterTurn = mockCtx.oscillators.length;
    expect(afterTurn).toBeGreaterThan(afterClick);

    // Every oscillator/gain pair must connect, use positive exponential ramp floors, and disconnect on ended
    for (let i = 0; i < mockCtx.oscillators.length; i += 1) {
      const osc = mockCtx.oscillators[i];
      const gain = mockCtx.gains[i];
      expect(osc.connect).toHaveBeenCalledWith(gain);
      expect(gain.connect).toHaveBeenCalledWith(mockCtx.destination);
      expect(osc.start).toHaveBeenCalledTimes(1);
      expect(osc.stop).toHaveBeenCalledTimes(1);

      const expCalls = gain.gain.exponentialRampToValueAtTime.mock.calls;
      expect(expCalls.length).toBeGreaterThan(0);
      for (const [targetValue] of expCalls) {
        expect(targetValue).toBeGreaterThan(0);
      }

      expect(typeof osc.onended).toBe('function');
      osc.onended?.();
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
      expect(gain.disconnect).toHaveBeenCalledTimes(1);
    }

    expect(createAudioContext).toHaveBeenCalledTimes(1);
  });

  it('escalates pitch on playPathStep(stepIndex) and adds milestone shimmer on step 5 (6th cell)', () => {
    const mockCtx = createMockAudioContext('running');
    const engine = createSoundEngine({
      createAudioContext: () => mockCtx as unknown as AudioContext,
      storage: null,
    });

    engine.playPathStep(0);
    const freq0 = mockCtx.oscillators[0].frequency.setValueAtTime.mock.calls[0][0] as number;

    engine.playPathStep(3);
    const freq3 = mockCtx.oscillators[1].frequency.setValueAtTime.mock.calls[0][0] as number;

    expect(freq3).toBeGreaterThan(freq0);

    const countBeforeMilestone = mockCtx.oscillators.length;
    engine.playPathStep(5);
    expect(mockCtx.oscillators.length - countBeforeMilestone).toBe(2);
    const freq5 =
      mockCtx.oscillators[countBeforeMilestone].frequency.setValueAtTime.mock.calls[0][0] as number;
    expect(freq5).toBeGreaterThan(freq3);
  });

  it('supports webkitAudioContext fallback and resumes suspended contexts safely', () => {
    const mockCtx = createMockAudioContext('suspended');
    mockCtx.resume.mockImplementation(() => Promise.reject(new Error('autoplay blocked')));

    const WebkitCtor = vi.fn(function () {
      return mockCtx;
    });
    (window as unknown as Record<string, unknown>).webkitAudioContext = WebkitCtor;

    const engine = createSoundEngine({ storage: null });
    expect(() => engine.playUiClick()).not.toThrow();
    expect(WebkitCtor).toHaveBeenCalledTimes(1);
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
  });

  it('degrades gracefully when AudioContext constructor throws or returns a partial mock', () => {
    const throwingEngine = createSoundEngine({
      createAudioContext: () => {
        throw new Error('AudioContext denied');
      },
      storage: null,
    });
    expect(() => throwingEngine.playPlace()).not.toThrow();

    const partialEngine = createSoundEngine({
      createAudioContext: () => ({ currentTime: 0 }) as unknown as AudioContext,
      storage: null,
    });
    expect(() => partialEngine.playImpossible()).not.toThrow();
  });

  it('blocks AudioContext creation and playback when muted, persists mute state safely, and notifies subscribers', () => {
    const mockCtx = createMockAudioContext('running');
    const createAudioContext = vi.fn(() => mockCtx as unknown as AudioContext);
    const engine = createSoundEngine({
      createAudioContext,
      storage: window.localStorage,
    });

    const listener = vi.fn();
    const unsubscribe = engine.subscribe(listener);

    expect(engine.isMuted()).toBe(false);

    const mutedNow = engine.toggleMuted();
    expect(mutedNow).toBe(true);
    expect(engine.isMuted()).toBe(true);
    expect(window.localStorage.getItem(MUTE_STORAGE_KEY)).toBe('true');
    expect(listener).toHaveBeenCalledWith(true);

    engine.playPlace();
    engine.playImpossible();
    expect(createAudioContext).not.toHaveBeenCalled();

    // Re-hydrating from storage preserves muted state
    const hydrated = createSoundEngine({
      createAudioContext,
      storage: window.localStorage,
    });
    expect(hydrated.isMuted()).toBe(true);

    unsubscribe();
    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    expect(window.localStorage.getItem(MUTE_STORAGE_KEY)).toBe('false');
    expect(listener).toHaveBeenCalledTimes(1);

    engine.playUiClick();
    expect(createAudioContext).toHaveBeenCalledTimes(1);
  });

  it('survives throwing storage and closes AudioContext cleanly on dispose()', () => {
    const mockCtx = createMockAudioContext('running');
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };

    const engine = createSoundEngine({
      createAudioContext: () => mockCtx as unknown as AudioContext,
      storage: throwingStorage,
    });

    expect(engine.isMuted()).toBe(false);
    expect(() => engine.toggleMuted()).not.toThrow();
    expect(engine.isMuted()).toBe(true);
    engine.setMuted(false);
    engine.playUiClick();

    engine.dispose();
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('snapshots subscribers during notification so re-entrant unsubscribe + resubscribe executes once per mute change', () => {
    const engine = createSoundEngine({ storage: null, initialMuted: true });
    let callCount = 0;
    let unsubscribe = () => {};

    const reentrantListener = () => {
      callCount += 1;
      if (callCount > 5) {
        throw new Error('Infinite re-entrant loop detected');
      }
      unsubscribe();
      unsubscribe = engine.subscribe(reentrantListener);
    };

    unsubscribe = engine.subscribe(reentrantListener);

    engine.setMuted(false);
    expect(callCount).toBe(1);

    engine.setMuted(true);
    expect(callCount).toBe(2);

    unsubscribe();
  });

  it('rejects an initially closed AudioContext and guards against mid-session NaN currentTime', () => {
    const closedCtx = createMockAudioContext('closed');
    const closedEngine = createSoundEngine({
      createAudioContext: () => closedCtx as unknown as AudioContext,
      storage: null,
    });

    expect(() => closedEngine.playUiClick()).not.toThrow();
    expect(closedCtx.createOscillator).not.toHaveBeenCalled();

    const runningCtx = createMockAudioContext('running');
    const runningEngine = createSoundEngine({
      createAudioContext: () => runningCtx as unknown as AudioContext,
      storage: null,
    });

    runningEngine.playUiClick();
    const oscCountBeforeNaN = runningCtx.oscillators.length;
    expect(oscCountBeforeNaN).toBe(1);

    // Corrupt currentTime mid-session -> must not schedule or call osc.start(NaN)
    runningCtx.currentTime = Number.NaN;
    expect(() => {
      runningEngine.playUiClick();
      runningEngine.playPlace();
    }).not.toThrow();

    expect(runningCtx.oscillators.length).toBe(oscCountBeforeNaN);
    for (const osc of runningCtx.oscillators) {
      for (const [startTime] of osc.start.mock.calls) {
        expect(Number.isFinite(startTime as number)).toBe(true);
      }
    }
  });
});
