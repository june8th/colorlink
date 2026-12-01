import { useEffect, useMemo, useRef, useState } from 'react';
import { createAiWorkerClient, type AiWorkerClient } from './ai';
import { ConfirmDialog, type ConfirmDialogKind } from './components/ConfirmDialog';
import { GameScreen } from './components/GameScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { RulesTutorialModal } from './components/RulesTutorialModal';
import { TopBar } from './components/TopBar';
import { isActiveMatchPhase } from './components/uiHelpers';
import type { GameSettings, RngFn } from './engine';
import { I18nProvider, type Locale } from './i18n';
import { GameProvider, useGame, type AiBridge } from './state';

interface PendingConfirmState {
  kind: ConfirmDialogKind;
  contextKey: string;
}

function useAiBridge(externalBridge?: AiBridge): AiBridge {
  const clientRef = useRef<AiWorkerClient | null>(null);

  useEffect(() => {
    if (externalBridge) {
      return;
    }
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, [externalBridge]);

  const internalBridge = useMemo<AiBridge>(() => {
    const ensureClient = (): AiWorkerClient => {
      const existing = clientRef.current;
      if (existing) {
        return existing;
      }
      const created = createAiWorkerClient();
      clientRef.current = created;
      return created;
    };

    return {
      computeTurn: (state, difficulty) =>
        ensureClient().computeTurn(state, difficulty),
      computeProof: (state, difficulty) =>
        ensureClient().computeProof(state, difficulty),
      solveBoard: (board, options) =>
        ensureClient().solveBoard(board, options),
      chooseOrder: (state, difficulty) =>
        ensureClient().chooseOrder(state, difficulty),
      cancel: () => {
        clientRef.current?.cancel();
      },
      dispose: () => {
        clientRef.current?.dispose();
        clientRef.current = null;
      },
    };
  }, []);

  return externalBridge ?? internalBridge;
}

function AppShell() {
  const {
    match,
    currentRound,
    declareImpossible,
    forfeitCurrentProof,
    returnToLobby,
    soundEngine,
  } = useGame();

  const [rulesOpen, setRulesOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmState | null>(null);

  const confirmContextKey = `${match.roundNumber}:${match.phase}:${currentRound?.turnNumber ?? 0}:${currentRound?.startedAtMs ?? 0}:${match.scores[0]}-${match.scores[1]}`;

  const effectiveConfirm: ConfirmDialogKind | null =
    pendingConfirm === null || pendingConfirm.contextKey !== confirmContextKey
      ? null
      : pendingConfirm.kind === 'impossible'
        ? match.phase === 'place'
          ? 'impossible'
          : null
        : pendingConfirm.kind === 'forfeit'
          ? match.phase === 'prove'
            ? 'forfeit'
            : null
          : pendingConfirm.kind === 'leave-game'
            ? isActiveMatchPhase(match.phase)
              ? 'leave-game'
              : null
            : null;

  const openConfirm = (kind: ConfirmDialogKind) => {
    setPendingConfirm({ kind, contextKey: confirmContextKey });
  };

  const handleConfirmAccept = () => {
    const kind = effectiveConfirm;
    setPendingConfirm(null);
    if (kind === 'impossible') {
      declareImpossible();
    } else if (kind === 'forfeit') {
      forfeitCurrentProof();
    } else if (kind === 'leave-game') {
      soundEngine.playUiClick();
      returnToLobby();
    }
  };

  const handleConfirmCancel = () => {
    soundEngine.playUiClick();
    setPendingConfirm(null);
  };

  return (
    <div className="flex min-h-dvh w-full max-w-full flex-col overflow-x-clip text-ink-primary">
      <TopBar
        rulesOpen={rulesOpen}
        onOpenRules={() => setRulesOpen(true)}
        onRequestLeaveGame={() => openConfirm('leave-game')}
      />

      {match.phase === 'lobby' ? (
        <LobbyScreen onOpenRules={() => setRulesOpen(true)} />
      ) : (
        <GameScreen
          onRequestImpossible={() => openConfirm('impossible')}
          onRequestForfeit={() => openConfirm('forfeit')}
        />
      )}

      {rulesOpen && <RulesTutorialModal onClose={() => setRulesOpen(false)} />}

      {effectiveConfirm !== null && (
        <ConfirmDialog
          kind={effectiveConfirm}
          onAccept={handleConfirmAccept}
          onCancel={handleConfirmCancel}
        />
      )}
    </div>
  );
}

export interface AppProps {
  aiBridge?: AiBridge;
  initialSettings?: Partial<GameSettings>;
  rng?: RngFn;
  now?: () => number;
  timerTickMs?: number;
  initialLocale?: Locale;
}

export function App({
  aiBridge: externalBridge,
  initialSettings,
  rng,
  now,
  timerTickMs,
  initialLocale,
}: AppProps = {}) {
  const resolvedBridge = useAiBridge(externalBridge);

  return (
    <I18nProvider initialLocale={initialLocale}>
      <GameProvider
        aiBridge={resolvedBridge}
        initialSettings={initialSettings}
        rng={rng}
        now={now}
        timerTickMs={timerTickMs}
      >
        <AppShell />
      </GameProvider>
    </I18nProvider>
  );
}

export default App;
