import {
  AlertOctagon,
  CheckCircle2,
  Flag,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import {
  MIN_PATH_LENGTH,
  getPieceColorMeta,
  isPoolColor,
  type PieceColor,
  type PoolColor,
  type ProofPairChecklistItem,
} from '../engine';
import { useI18n, type TranslationKey } from '../i18n';
import { useGame } from '../state';

export interface ProofChecklistProps {
  partnerPlacementColor: PoolColor | null;
  onSelectPartnerPlacement: (color: PoolColor | null) => void;
  onRequestForfeit: () => void;
}

function getStatusLabelKey(status: ProofPairChecklistItem['status']): TranslationKey {
  switch (status) {
    case 'valid':
      return 'proof.statusValid';
    case 'too-short':
      return 'proof.statusTooShort';
    case 'unpaired':
      return 'proof.statusUnpaired';
    default:
      return 'proof.statusNotConnected';
  }
}

function getStatusBadgeClass(status: ProofPairChecklistItem['status']): string {
  switch (status) {
    case 'valid':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'too-short':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    case 'unpaired':
      return 'border-line-strong bg-paper-200 text-ink-primary';
    default:
      return 'border-crimson-200 bg-crimson-50 text-crimson-700';
  }
}

export function ProofChecklist({
  partnerPlacementColor,
  onSelectPartnerPlacement,
  onRequestForfeit,
}: ProofChecklistProps) {
  const { t } = useI18n();
  const {
    proofChecklist,
    activeProofColor,
    proofErrors,
    clearProofColor,
    clearAllProof,
    submitCurrentProof,
    isAiThinking,
    soundEngine,
  } = useGame();

  const validCount = proofChecklist.filter((item) => item.status === 'valid').length;

  const handleRowSelect = (item: ProofPairChecklistItem) => {
    if (isAiThinking) {
      return;
    }
    soundEngine.playUiClick();
    if (item.needsPartner && !item.hasPartner && isPoolColor(item.color)) {
      onSelectPartnerPlacement(
        partnerPlacementColor === item.color ? null : item.color,
      );
      return;
    }
    onSelectPartnerPlacement(null);
  };

  const handleClearColor = (color: PieceColor) => {
    soundEngine.playUiClick();
    if (partnerPlacementColor === color) {
      onSelectPartnerPlacement(null);
    }
    clearProofColor(color);
  };

  return (
    <section className="dp-paper-panel flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-crimson-700 uppercase">
          {t('proof.checklistTitle')}
        </h2>
        <span className="dp-tabular rounded-lg border border-line-subtle bg-paper-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-ink-primary">
          {validCount} / {proofChecklist.length}
        </span>
      </div>

      {/* Hints */}
      <div className="space-y-1 rounded-xl border border-line-subtle bg-paper-200/75 px-3 py-2 text-[11px] leading-snug text-ink-secondary">
        <p>{t('proof.drawHint')}</p>
        <p className="font-medium text-ink-primary">{t('proof.partnerHint')}</p>
      </div>

      {/* Per-color Checklist */}
      <div
        data-testid="proof-checklist"
        className="dp-scroll flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1"
      >
        {proofChecklist.map((item) => {
          const meta = getPieceColorMeta(item.color);
          const isValid = item.status === 'valid';
          const isSelected =
            partnerPlacementColor === item.color || activeProofColor === item.color;

          return (
            <div
              key={item.color}
              data-testid={`proof-pair-${item.color}`}
              data-valid={isValid ? 'true' : 'false'}
              data-length={String(item.length)}
              data-status={item.status}
              data-needs-partner={item.needsPartner ? 'true' : 'false'}
              data-selected={isSelected ? 'true' : 'false'}
              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-all ${
                isValid
                  ? 'border-emerald-200 bg-emerald-50/75'
                  : isSelected
                    ? 'border-ink-primary bg-paper-50 ring-1 ring-ink-primary'
                    : 'border-line-subtle bg-paper-50/75 hover:border-line-strong'
              }`}
            >
              <button
                type="button"
                disabled={isAiThinking}
                onClick={() => handleRowSelect(item)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left disabled:cursor-not-allowed"
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center border border-black/15 font-mono text-xs font-extrabold ${
                    item.isFixed ? 'rounded-md' : 'rounded-full'
                  }`}
                  style={{
                    backgroundColor: meta.hex,
                    color: meta.textHex,
                  }}
                >
                  {item.color}
                </span>

                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${getStatusBadgeClass(item.status)}`}
                  >
                    {t(getStatusLabelKey(item.status))}
                  </span>

                  <span
                    className={`dp-tabular flex items-center gap-1 font-mono text-xs font-semibold ${
                      isValid ? 'text-emerald-700' : 'text-ink-secondary'
                    }`}
                  >
                    {isValid && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    )}
                    <span>
                      {item.length}/{MIN_PATH_LENGTH}
                    </span>
                  </span>
                </div>
              </button>

              <button
                type="button"
                aria-label={`${t('proof.clearColor')} ${item.color}`}
                disabled={isAiThinking || (item.length === 0 && !item.hasPartner)}
                onClick={() => handleClearColor(item.color)}
                className="dp-btn-quiet flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:text-crimson-600 disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Proof Error Banner (shown whenever proofErrors.length > 0) */}
      {proofErrors.length > 0 && (
        <div
          role="alert"
          data-testid="proof-error-banner"
          className="flex flex-col gap-1.5 rounded-xl border border-crimson-200 bg-crimson-50 px-3 py-2.5 text-xs text-crimson-700"
        >
          <div className="flex items-center gap-1.5 font-semibold text-crimson-700">
            <AlertOctagon className="h-4 w-4 shrink-0 text-crimson-500" aria-hidden="true" />
            <span>{t('proof.errorTitle')}</span>
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {proofErrors.map((err, idx) => (
              <li key={`${err.code}-${err.color ?? 'all'}-${idx}`}>
                {err.color && (
                  <span className="mr-1.5 inline-block rounded bg-paper-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-primary border border-crimson-200">
                    {err.color}
                  </span>
                )}
                <span>{t(err.messageKey as TranslationKey)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Primary Proof Submission — NEVER disabled for human Prover! */}
      <button
        type="button"
        data-testid="proof-submit-btn"
        disabled={isAiThinking}
        onClick={() => submitCurrentProof()}
        className="dp-btn-primary inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm tracking-wide"
      >
        <Send className="h-4 w-4" aria-hidden="true" />
        <span>{t('proof.submit')}</span>
      </button>

      {/* Secondary Proof Actions: Clear All + Forfeit */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="proof-clear-all-btn"
          disabled={isAiThinking}
          onClick={() => {
            soundEngine.playUiClick();
            onSelectPartnerPlacement(null);
            clearAllProof();
          }}
          className="dp-btn-secondary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('proof.clearAll')}</span>
        </button>

        <button
          type="button"
          data-testid="proof-forfeit-btn"
          disabled={isAiThinking}
          onClick={() => {
            soundEngine.playUiClick();
            onRequestForfeit();
          }}
          className="dp-btn-danger-soft inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs"
        >
          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('proof.forfeit')}</span>
        </button>
      </div>
    </section>
  );
}
