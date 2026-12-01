import { useEffect } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n';

export type ConfirmDialogKind = 'impossible' | 'forfeit' | 'leave-game';

export interface ConfirmDialogProps {
  kind: ConfirmDialogKind;
  onAccept: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ kind, onAccept, onCancel }: ConfirmDialogProps) {
  const { t } = useI18n();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const title =
    kind === 'impossible'
      ? t('place.declareImpossibleConfirmTitle')
      : kind === 'forfeit'
        ? t('proof.forfeitConfirmTitle')
        : t('nav.leaveGameTitle');

  const body =
    kind === 'impossible'
      ? t('place.declareImpossibleConfirmBody')
      : kind === 'forfeit'
        ? t('proof.forfeitConfirmBody')
        : t('nav.leaveGameMessage');

  const isCrimson = kind === 'impossible' || kind === 'forfeit';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-obsidian-950/80 p-3 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-body"
        data-testid="confirm-dialog"
        data-confirm-kind={kind}
        onClick={(e) => e.stopPropagation()}
        className="dp-glass-panel-elevated dp-animate-fade-in w-[calc(100vw-24px)] max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl p-6"
      >
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isCrimson
                ? 'border-crimson-500/50 bg-crimson-950/80 text-crimson-400'
                : 'border-gold-400/50 bg-gold-400/15 text-gold-300'
            }`}
          >
            {isCrimson ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="confirm-dialog-title"
              className="font-display text-lg font-bold text-gold-100"
            >
              {title}
            </h2>
            <p
              id="confirm-dialog-body"
              className="mt-2 text-sm leading-relaxed text-ink-secondary"
            >
              {body}
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            data-testid="confirm-dialog-cancel"
            onClick={onCancel}
            className="dp-btn-ghost cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold"
          >
            {t('common.cancel')}
          </button>

          <button
            type="button"
            data-testid="confirm-dialog-accept"
            onClick={onAccept}
            className={`${
              isCrimson ? 'dp-btn-crimson' : 'dp-btn-gold'
            } cursor-pointer rounded-xl px-5 py-2.5 text-sm font-bold`}
          >
            {t('common.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
