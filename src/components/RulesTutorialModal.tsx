import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Infinity as InfinityIcon,
  PencilLine,
  ShieldAlert,
  X,
} from 'lucide-react';
import { FIXED_COLORS, POOL_COLORS, getPieceColorMeta } from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';

export interface RulesTutorialModalProps {
  onClose: () => void;
}

const TOTAL_STEPS = 5;

function StepVisual({ step }: { step: number }) {
  const { locale, t } = useI18n();

  if (step === 1) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-board-line bg-board-frame p-4">
        <div className="flex flex-wrap justify-center gap-1.5">
          {POOL_COLORS.map((color) => {
            const meta = getPieceColorMeta(color);
            return (
              <span
                key={color}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/35 font-mono text-xs font-extrabold shadow-xs"
                style={{
                  backgroundColor: meta.hex,
                  color: meta.textHex,
                  boxShadow: `0 0 8px ${meta.glowHex}66`,
                }}
              >
                {color}
              </span>
            );
          })}
        </div>
        <div className="flex items-center justify-center gap-2 pt-1">
          {FIXED_COLORS.map((color) => {
            const meta = getPieceColorMeta(color);
            return (
              <span
                key={color}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E5C67A] font-mono text-xs font-extrabold"
                style={{ backgroundColor: meta.hex, color: meta.textHex }}
              >
                {color}
              </span>
            );
          })}
          <span className="font-mono text-[11px] text-[#d6d3cb]">
            14 × 2 = 28 + X / Y / Z
          </span>
        </div>
      </div>
    );
  }

  if (step === 2) {
    const aMeta = getPieceColorMeta('A');
    const bMeta = getPieceColorMeta('B');
    const dMeta = getPieceColorMeta('D');
    return (
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-line-subtle bg-paper-200/75 p-4 text-center">
        <div className="flex flex-col items-center gap-2 rounded-lg border border-line-subtle bg-paper-50 p-3">
          <span className="font-mono text-[11px] font-semibold text-ink-primary">
            {locale === 'ko' ? '1턴' : 'TURN 1'}
          </span>
          <span
            className="flex h-9 w-9 items-center justify-center rounded-full border border-black/15 font-mono text-sm font-extrabold"
            style={{ backgroundColor: aMeta.hex, color: aMeta.textHex }}
          >
            A
          </span>
          <span className="font-mono text-[11px] text-ink-secondary">
            {locale === 'ko' ? '말 1개 배치' : '1 Piece'}
          </span>
        </div>

        <div className="flex flex-col items-center gap-2 rounded-lg border border-line-subtle bg-paper-50 p-3">
          <span className="font-mono text-[11px] font-semibold text-cobalt-700">
            {locale === 'ko' ? '2턴 이후' : 'TURN 2+'}
          </span>
          <div className="flex items-center gap-2">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-full border border-black/15 font-mono text-sm font-extrabold"
              style={{ backgroundColor: bMeta.hex, color: bMeta.textHex }}
            >
              B
            </span>
            <span className="font-mono text-xs font-bold text-ink-muted">≠</span>
            <span
              className="flex h-9 w-9 items-center justify-center rounded-full border border-black/15 font-mono text-sm font-extrabold"
              style={{ backgroundColor: dMeta.hex, color: dMeta.textHex }}
            >
              D
            </span>
          </div>
          <span className="font-mono text-[11px] text-ink-secondary">
            {locale === 'ko' ? '서로 다른 2색' : '2 Different Colors'}
          </span>
        </div>
      </div>
    );
  }

  if (step === 3) {
    // Iconic 3x2 adjacent U-turn 6-cell detour illustration (NEVER uses board-grid / cell-* testids!)
    const aMeta = getPieceColorMeta('A');
    const numberedCells = [
      { r: 0, c: 0, n: 1, isPiece: true },
      { r: 0, c: 1, n: 2, isPiece: false },
      { r: 0, c: 2, n: 3, isPiece: false },
      { r: 1, c: 0, n: 6, isPiece: true },
      { r: 1, c: 1, n: 5, isPiece: false },
      { r: 1, c: 2, n: 4, isPiece: false },
    ];

    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-line-subtle bg-paper-200/75 p-4">
        <div
          data-testid="tutorial-demo-grid"
          className="relative grid w-52 grid-cols-3 grid-rows-2 overflow-hidden rounded-xl border-4 border-board-frame bg-board-bg shadow-md"
          style={{ aspectRatio: '3 / 2' }}
        >
          {numberedCells.map((cell) => (
            <div
              key={`${cell.r}-${cell.c}`}
              className="relative flex items-center justify-center border border-board-line bg-board-cell"
            >
              {cell.isPiece ? (
                <span
                  className="relative z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/45 font-mono text-sm font-extrabold shadow-md"
                  style={{
                    backgroundColor: aMeta.hex,
                    color: aMeta.textHex,
                    boxShadow: `0 0 12px ${aMeta.glowHex}88`,
                  }}
                >
                  A
                </span>
              ) : (
                <span className="relative z-20 rounded-full bg-board-bg/95 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {cell.n}
                </span>
              )}
              {cell.isPiece && (
                <span className="absolute right-1 bottom-0.5 z-30 font-mono text-[9px] font-bold text-[#34d399]">
                  {cell.n}
                </span>
              )}
            </div>
          ))}

          {/* Glowing 6-cell U-turn detour path: (0,0)->(0,1)->(0,2)->(1,2)->(1,1)->(1,0) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 300 200"
            className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          >
            <polyline
              points="50,50 150,50 250,50 250,150 150,150 50,150"
              fill="none"
              stroke={aMeta.glowHex}
              strokeWidth={28}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.55}
            />
            <polyline
              points="50,50 150,50 250,50 250,150 150,150 50,150"
              fill="none"
              stroke={aMeta.hex}
              strokeWidth={12}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <p className="text-center text-xs font-medium leading-snug text-emerald-700">
          {t('rules.step3.exampleCaption')}
        </p>
      </div>
    );
  }

  if (step === 4) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-line-subtle bg-paper-200/75 p-4 text-xs">
        <div className="flex items-center gap-1.5 rounded-lg border border-crimson-200 bg-crimson-50 px-3 py-2 font-semibold text-crimson-700">
          <ShieldAlert className="h-4 w-4 text-crimson-500" aria-hidden="true" />
          <span>{t('place.declareImpossible')}</span>
        </div>
        <span className="font-mono text-ink-muted">→</span>
        <div className="flex items-center gap-1.5 rounded-lg border border-line-strong bg-paper-50 px-3 py-2 font-semibold text-ink-primary">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          <span>{t('proof.bannerTitle')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl border border-line-subtle bg-paper-200/75 p-4 text-xs">
      <div className="flex items-center gap-2 rounded-lg border border-cobalt-200 bg-cobalt-50 px-3 py-2.5 text-cobalt-700">
        <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="font-semibold">{t('place.scratchpadToggle')}</span>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-line-strong bg-paper-50 px-3 py-2.5 text-ink-primary">
        <InfinityIcon className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="font-semibold">{t('hud.timerUnlimited')}</span>
      </div>
    </div>
  );
}

export function RulesTutorialModal({ onClose }: RulesTutorialModalProps) {
  const { t } = useI18n();
  const { soundEngine } = useGame();
  const [step, setStep] = useState(1);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const titleKey = `rules.step${step}.title` as TranslationKey;
  const bodyKey = `rules.step${step}.body` as TranslationKey;

  const handlePrev = () => {
    if (step > 1) {
      soundEngine.playUiClick();
      setStep((s) => Math.max(1, s - 1));
    }
  };

  const handleNext = () => {
    if (step < TOTAL_STEPS) {
      soundEngine.playUiClick();
      setStep((s) => Math.min(TOTAL_STEPS, s + 1));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161513]/45 p-3 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-modal-title"
        data-testid="rules-modal"
        data-step={String(step)}
        onClick={(e) => e.stopPropagation()}
        className="dp-paper-modal dp-animate-fade-in dp-scroll w-[calc(100vw-24px)] max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl p-5 sm:p-6"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-medium tracking-wider text-ink-muted uppercase">
              {t('rules.stepIndicator', { step, total: TOTAL_STEPS })}
            </p>
            <h2
              id="rules-modal-title"
              className="mt-1 text-xl font-bold tracking-tight text-ink-primary sm:text-2xl"
            >
              {t('rules.modalTitle')}
            </h2>
          </div>

          <button
            type="button"
            data-testid="rules-close-btn"
            aria-label={t('common.close')}
            onClick={() => {
              soundEngine.playUiClick();
              onClose();
            }}
            className="dp-btn-quiet flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-secondary hover:text-ink-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Step Progress Bars */}
        <div className="mt-4 flex items-center gap-1.5">
          {Array.from({ length: TOTAL_STEPS }, (_, idx) => {
            const n = idx + 1;
            const active = n === step;
            return (
              <button
                key={n}
                type="button"
                aria-label={t('rules.stepIndicator', {
                  step: n,
                  total: TOTAL_STEPS,
                })}
                onClick={() => {
                  soundEngine.playUiClick();
                  setStep(n);
                }}
                className={`h-1.5 flex-1 cursor-pointer rounded-full transition-all ${
                  active
                    ? 'bg-ink-primary'
                    : n < step
                      ? 'bg-ink-secondary/45'
                      : 'bg-paper-400'
                }`}
              />
            );
          })}
        </div>

        {/* Step Content */}
        <div className="mt-5 flex flex-col gap-4">
          <h3 className="text-base font-bold text-ink-primary sm:text-lg">
            {t(titleKey)}
          </h3>

          <StepVisual step={step} />

          <p className="text-sm leading-relaxed text-ink-secondary">
            {t(bodyKey)}
          </p>
        </div>

        {/* Footer Navigation */}
        <div className="mt-6 flex items-center justify-between gap-2 border-t border-line-subtle pt-4">
          <button
            type="button"
            data-testid="rules-prev-btn"
            disabled={step <= 1}
            onClick={handlePrev}
            className="dp-btn-secondary inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-sm font-medium"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t('common.prev')}</span>
          </button>

          <span className="dp-tabular font-mono text-xs text-ink-muted">
            {step} / {TOTAL_STEPS}
          </span>

          <button
            type="button"
            data-testid="rules-next-btn"
            disabled={step >= TOTAL_STEPS}
            onClick={handleNext}
            className="dp-btn-primary inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-sm"
          >
            <span>{t('common.next')}</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
