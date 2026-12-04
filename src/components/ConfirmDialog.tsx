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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161513]/45 p-3 backdrop-blur-xs"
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
        className="dp-paper-modal dp-animate-fade-in w-[calc(100vw-24px)] max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl p-6"
      >
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isCrimson
                ? 'border-crimson-200 bg-crimson-50 text-crimson-600'
                : 'border-amber-200 bg-amber-50 text-amber-700'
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
              className="text-lg font-bold tracking-tight text-ink-primary"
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

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="confirm-dialog-cancel"
            onClick={onCancel}
            className="dp-btn-secondary h-10 cursor-pointer rounded-xl px-4 text-sm font-medium"
          >
            {t('common.cancel')}
          </button>

          <button
            type="button"
            data-testid="confirm-dialog-accept"
            onClick={onAccept}
            className={`${
              isCrimson ? 'dp-btn-danger-solid' : 'dp-btn-primary'
            } h-10 cursor-pointer rounded-xl px-5 text-sm`}
          >
            {t('common.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
