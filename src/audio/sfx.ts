/** LocalStorage key used to persist the SFX mute state. */
export const MUTE_STORAGE_KEY = 'colorlink:muted';

const GAIN_FLOOR = 0.0001;

const PATH_STEP_PENTATONIC_HZ = [
  440.0,
  493.88,
  554.37,
  659.25,
  739.99,
  880.0,
  987.77,
  1108.73,
  1318.51,
] as const;

type AudioContextCtor = typeof AudioContext;

interface GlobalWithWebkitAudio {
  AudioContext?: AudioContextCtor;
  webkitAudioContext?: AudioContextCtor;
}

/** Public synthesized Web Audio SFX interface. */
export interface SoundEngine {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => boolean;
  subscribe: (listener: (muted: boolean) => void) => () => void;
  playPlace: () => void;
  playPathStep: (stepIndex?: number) => void;
  playImpossible: () => void;
  playProofSuccess: () => void;
  playProofFail: () => void;
  playUiClick: () => void;
  playTurnChange: () => void;
  dispose: () => void;
}

/** Optional dependency injection hooks for testing and custom storage. */
export interface SoundEngineOptions {
  createAudioContext?: () => AudioContext | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  storageKey?: string;
  initialMuted?: boolean;
}

interface ToneSpec {
  type: OscillatorType;
  freqStart: number;
  freqEnd?: number;
  startOffsetSec: number;
  durationSec: number;
  peakGain: number;
  attackSec?: number;
}

function safeGetWindowStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readStoredMuted(
  storage: Pick<Storage, 'getItem'> | null,
  storageKey: string,
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const raw = storage.getItem(storageKey);
    return raw === 'true' || raw === '1';
  } catch {
    return false;
  }
}

function writeStoredMuted(
  storage: Pick<Storage, 'setItem'> | null,
  storageKey: string,
  muted: boolean,
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(storageKey, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota or security errors.
  }
}

function resolveDefaultAudioContext(): AudioContext | null {
  const scope: GlobalWithWebkitAudio | undefined =
    typeof window !== 'undefined'
      ? (window as unknown as GlobalWithWebkitAudio)
      : typeof globalThis !== 'undefined'
        ? (globalThis as unknown as GlobalWithWebkitAudio)
        : undefined;

  if (!scope) {
    return null;
  }

  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (typeof Ctor !== 'function') {
    return null;
  }

  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function isUsableAudioContext(ctx: unknown): ctx is AudioContext {
  if (!ctx || typeof ctx !== 'object') {
    return false;
  }
  const candidate = ctx as Partial<AudioContext>;
  return (
    candidate.state !== 'closed' &&
    typeof candidate.createOscillator === 'function' &&
    typeof candidate.createGain === 'function' &&
    candidate.destination !== undefined &&
    candidate.destination !== null &&
    typeof candidate.currentTime === 'number' &&
    Number.isFinite(candidate.currentTime)
  );
}

function scheduleTone(ctx: AudioContext, spec: ToneSpec): void {
  try {
    if (!Number.isFinite(ctx.currentTime)) {
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    if (!osc || !gain || !osc.frequency || !gain.gain) {
      return;
    }

    const t0 = ctx.currentTime + Math.max(0, spec.startOffsetSec);
    const duration = Math.max(0.015, spec.durationSec);
    const attack = Math.min(spec.attackSec ?? 0.006, duration * 0.4);
    const tEnd = t0 + duration;
    const peak = Math.max(GAIN_FLOOR * 2, spec.peakGain);

    osc.type = spec.type;
    osc.frequency.setValueAtTime(Math.max(20, spec.freqStart), t0);
    if (spec.freqEnd !== undefined && spec.freqEnd > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.freqEnd), tEnd);
    }

    gain.gain.setValueAtTime(GAIN_FLOOR, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, tEnd);
    gain.gain.setValueAtTime(0, tEnd + 0.002);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.onended = () => {
      try {
        osc.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
      try {
        gain.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
    };

    osc.start(t0);
    osc.stop(tEnd + 0.01);
  } catch {
    // Graceful no-op on partial or restricted Web Audio implementations.
  }
}

/**
 * Creates a zero-asset synthesized Web Audio SFX engine with lazy AudioContext
 * initialization, mute persistence, and listener subscriptions.
 */
export function createSoundEngine(options: SoundEngineOptions = {}): SoundEngine {
  const storageKey = options.storageKey ?? MUTE_STORAGE_KEY;
  const storage =
    options.storage !== undefined ? options.storage : safeGetWindowStorage();
  const createCtx = options.createAudioContext ?? resolveDefaultAudioContext;

  let muted =
    options.initialMuted !== undefined
      ? Boolean(options.initialMuted)
      : readStoredMuted(storage, storageKey);
  let audioCtx: AudioContext | null = null;
  const listeners = new Set<(nextMuted: boolean) => void>();

  function notifyListeners(): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener(muted);
      } catch {
        // Isolate listener failures.
      }
    }
  }

  function ensureContext(): AudioContext | null {
    if (muted) {
      return null;
    }

    if (audioCtx && audioCtx.state === 'closed') {
      audioCtx = null;
    }

    if (!audioCtx) {
      let created: AudioContext | null;
      try {
        created = createCtx();
      } catch {
        return null;
      }
      if (!isUsableAudioContext(created)) {
        return null;
      }
      audioCtx = created;
    }

    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try {
        void Promise.resolve(audioCtx.resume()).catch(() => {});
      } catch {
        // Ignore synchronous resume failures.
      }
    }

    if (!Number.isFinite(audioCtx.currentTime)) {
      return null;
    }

    return audioCtx;
  }

  function playTones(tones: readonly ToneSpec[]): void {
    if (muted) {
      return;
    }
    const ctx = ensureContext();
    if (!ctx) {
      return;
    }
    for (const tone of tones) {
      scheduleTone(ctx, tone);
    }
  }

  return {
    isMuted(): boolean {
      return muted;
    },

    setMuted(nextMuted: boolean): void {
      const normalized = Boolean(nextMuted);
      if (normalized === muted) {
        return;
      }
      muted = normalized;
      writeStoredMuted(storage, storageKey, muted);
      notifyListeners();
    },

    toggleMuted(): boolean {
      muted = !muted;
      writeStoredMuted(storage, storageKey, muted);
      notifyListeners();
      return muted;
    },

    subscribe(listener: (nextMuted: boolean) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    playPlace(): void {
      playTones([
        {
          type: 'triangle',
          freqStart: 260,
          freqEnd: 115,
          startOffsetSec: 0,
          durationSec: 0.085,
          peakGain: 0.15,
          attackSec: 0.004,
        },
        {
          type: 'sine',
          freqStart: 880,
          freqEnd: 440,
          startOffsetSec: 0,
          durationSec: 0.03,
          peakGain: 0.07,
          attackSec: 0.002,
        },
      ]);
    },

    playPathStep(stepIndex = 0): void {
      const idx = Number.isFinite(stepIndex)
        ? Math.max(0, Math.floor(stepIndex))
        : 0;
      const clampedIdx = Math.min(idx, PATH_STEP_PENTATONIC_HZ.length - 1);
      const baseFreq = PATH_STEP_PENTATONIC_HZ[clampedIdx];
      const tones: ToneSpec[] = [
        {
          type: 'sine',
          freqStart: baseFreq,
          freqEnd: baseFreq * 1.03,
          startOffsetSec: 0,
          durationSec: 0.055,
          peakGain: 0.09,
          attackSec: 0.003,
        },
      ];

      // Subtle harmonic shimmer when the 6th cell (minimum valid path length) is reached.
      if (idx === 5) {
        tones.push({
          type: 'triangle',
          freqStart: baseFreq * 1.5,
          freqEnd: baseFreq * 1.52,
          startOffsetSec: 0.01,
          durationSec: 0.09,
          peakGain: 0.05,
          attackSec: 0.004,
        });
      }

      playTones(tones);
    },

    playImpossible(): void {
      playTones([
        {
          type: 'sawtooth',
          freqStart: 110,
          freqEnd: 98,
          startOffsetSec: 0,
          durationSec: 0.58,
          peakGain: 0.12,
          attackSec: 0.012,
        },
        {
          type: 'triangle',
          freqStart: 155.56,
          freqEnd: 146.83,
          startOffsetSec: 0.015,
          durationSec: 0.52,
          peakGain: 0.09,
          attackSec: 0.01,
        },
        {
          type: 'sine',
          freqStart: 466.16,
          freqEnd: 233.08,
          startOffsetSec: 0,
          durationSec: 0.24,
          peakGain: 0.07,
          attackSec: 0.004,
        },
      ]);
    },

    playProofSuccess(): void {
      playTones([
        {
          type: 'sine',
          freqStart: 523.25,
          startOffsetSec: 0,
          durationSec: 0.26,
          peakGain: 0.1,
          attackSec: 0.005,
        },
        {
          type: 'sine',
          freqStart: 659.25,
          startOffsetSec: 0.07,
          durationSec: 0.28,
          peakGain: 0.1,
          attackSec: 0.005,
        },
        {
          type: 'sine',
          freqStart: 783.99,
          startOffsetSec: 0.14,
          durationSec: 0.32,
          peakGain: 0.11,
          attackSec: 0.005,
        },
        {
          type: 'triangle',
          freqStart: 1046.5,
          startOffsetSec: 0.21,
          durationSec: 0.45,
          peakGain: 0.12,
          attackSec: 0.006,
        },
      ]);
    },

    playProofFail(): void {
      playTones([
        {
          type: 'triangle',
          freqStart: 311.13,
          freqEnd: 277.18,
          startOffsetSec: 0,
          durationSec: 0.15,
          peakGain: 0.11,
          attackSec: 0.006,
        },
        {
          type: 'triangle',
          freqStart: 220.0,
          freqEnd: 174.61,
          startOffsetSec: 0.14,
          durationSec: 0.26,
          peakGain: 0.12,
          attackSec: 0.008,
        },
      ]);
    },

    playUiClick(): void {
      playTones([
        {
          type: 'sine',
          freqStart: 680,
          freqEnd: 520,
          startOffsetSec: 0,
          durationSec: 0.028,
          peakGain: 0.06,
          attackSec: 0.002,
        },
      ]);
    },

    playTurnChange(): void {
      playTones([
        {
          type: 'sine',
          freqStart: 392.0,
          startOffsetSec: 0,
          durationSec: 0.09,
          peakGain: 0.07,
          attackSec: 0.004,
        },
        {
          type: 'sine',
          freqStart: 523.25,
          startOffsetSec: 0.06,
          durationSec: 0.14,
          peakGain: 0.08,
          attackSec: 0.004,
        },
      ]);
    },

    dispose(): void {
      const ctx = audioCtx;
      audioCtx = null;
      listeners.clear();
      if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
        try {
          void Promise.resolve(ctx.close()).catch(() => {});
        } catch {
          // Ignore synchronous close failures.
        }
      }
    },
  };
}

/** Shared application sound engine singleton. */
export const sfx: SoundEngine = createSoundEngine();
