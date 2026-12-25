import { useSyncExternalStore } from "react";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  ANTIGRAVITY_CACHE_TTL_MS,
  AntigravityCacheKeepaliveMode,
  AuthOrchestrationOperateScope,
  type AntigravityCacheKeepaliveMode as AntigravityCacheKeepaliveModeType,
  type EnvironmentId,
  type ProviderInstanceId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { FlameIcon, SendHorizontalIcon } from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import {
  sendAntigravityCachePing,
  setThreadCacheKeepaliveModeOverride,
  useThreadCacheKeepaliveState,
} from "../../state/antigravityCacheKeepalive";
import { useQuietThreadShell } from "../../state/entities";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  evaluateAntigravityCacheKeepalive,
  formatCacheCountdown,
  isCacheKeepaliveProviderEnabled,
  isThreadRuntimeBusy,
  resolveThreadProviderInstanceId,
  type AntigravityCachePhase,
} from "./antigravityCacheKeepalive.logic";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "./threadDetailsPanelStyles";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

const MODE_LABELS: Record<AntigravityCacheKeepaliveModeType, string> = {
  off: msg("Off"),
  subagents: msg("Subagents"),
  always: msg("Always"),
};

const isKeepaliveMode = Schema.is(AntigravityCacheKeepaliveMode);

const activeDeadlineByListener = new Map<() => void, number>();
let secondTimer: ReturnType<typeof setInterval> | null = null;
let secondNowMs = Date.now();

function stopTimerIfIdle() {
  if (secondTimer === null) return;
  if (activeDeadlineByListener.size === 0) {
    clearInterval(secondTimer);
    secondTimer = null;
  }
}

function tickClock() {
  secondNowMs = Date.now();
  for (const [listener, expiresAtMs] of activeDeadlineByListener) {
    listener();
    if (secondNowMs >= expiresAtMs) {
      activeDeadlineByListener.delete(listener);
    }
  }
  stopTimerIfIdle();
}

function subscribeUntilDeadline(expiresAtMs: number): (listener: () => void) => () => void {
  return (listener) => {
    secondNowMs = Date.now();
    if (secondNowMs >= expiresAtMs) {
      return () => {};
    }
    activeDeadlineByListener.set(listener, expiresAtMs);
    if (secondTimer === null) {
      secondTimer = setInterval(tickClock, 1000);
    }
    return () => {
      activeDeadlineByListener.delete(listener);
      stopTimerIfIdle();
    };
  };
}

function noopSubscribe(): () => void {
  return () => {};
}

function readClockSnapshot(): number {
  return secondNowMs;
}

function useCountdownNowMs(expiresAtMs: number | null): number {
  return useSyncExternalStore(
    expiresAtMs === null ? noopSubscribe : subscribeUntilDeadline(expiresAtMs),
    readClockSnapshot,
    readClockSnapshot,
  );
}

const PHASE_DOT_CLASS: Record<AntigravityCachePhase, string> = {
  active: "bg-sky-500",
  warm: "bg-emerald-500",
  expiring: "bg-amber-500",
  cold: "bg-muted-foreground/40",
  none: "bg-muted-foreground/40",
};

const PHASE_BAR_CLASS: Record<AntigravityCachePhase, string> = {
  active: "bg-sky-500",
  warm: "bg-emerald-500",
  expiring: "bg-amber-500",
  cold: "bg-muted-foreground/40",
  none: "bg-muted-foreground/40",
};

export function ThreadDetailsCacheKeepalive(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly isServerThread: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const thread = useQuietThreadShell(props.isServerThread ? threadRef : null);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(props.environmentId)) ??
    EMPTY_SERVER_PROVIDERS;
  const canOperate = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const enabledDrivers = useClientSettings((settings) => settings.antigravityCacheKeepaliveDrivers);
  const defaultMode = useClientSettings((settings) => settings.antigravityCacheKeepaliveMode);
  const leadSeconds = useClientSettings(
    (settings) => settings.antigravityCacheKeepaliveLeadSeconds,
  );
  const maxPings = useClientSettings((settings) => settings.antigravityCacheKeepaliveMaxPings);
  const keepaliveState = useThreadCacheKeepaliveState(threadRef);

  const activeProviderInstanceId =
    props.providerInstanceId ?? (thread !== null ? resolveThreadProviderInstanceId(thread) : null);
  const isEnabledForProvider = isCacheKeepaliveProviderEnabled(
    providers,
    activeProviderInstanceId,
    enabledDrivers,
  );
  const completedAtMs =
    thread?.latestRun?.completedAt != null ? Date.parse(thread.latestRun.completedAt) : Number.NaN;
  const expiresAtMs =
    isEnabledForProvider &&
    thread !== null &&
    !isThreadRuntimeBusy(thread) &&
    !Number.isNaN(completedAtMs)
      ? completedAtMs + ANTIGRAVITY_CACHE_TTL_MS
      : null;

  const nowMs = useCountdownNowMs(expiresAtMs);

  if (!isEnabledForProvider) return null;

  const evaluation = evaluateAntigravityCacheKeepalive({
    thread: thread ?? {
      latestRun: null,
      runtime: null,
      remoteWorking: false,
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      pendingSubagentRequest: null,
      runningSubagentCount: 0,
    },
    state: keepaliveState,
    defaultMode,
    leadSeconds,
    maxPings,
    nowMs,
    canOperate: props.isServerThread && canOperate,
  });

  const handleManualPing = async () => {
    if (!props.isServerThread) return;
    const result = await sendAntigravityCachePing(threadRef, { kind: "manual" });
    if (!result.ok && result.reason === "error") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not send cache ping`,
          description: thrownErrorMessage(result.error, m) ?? String(result.error),
        }),
      );
    }
  };

  const handleModeChange = (value: string | null) => {
    if (!isKeepaliveMode(value)) return;
    setThreadCacheKeepaliveModeOverride(threadRef, value === defaultMode ? null : value);
  };

  const statusLabel =
    evaluation.phase === "active"
      ? gt`Active`
      : evaluation.phase === "none"
        ? gt`Idle`
        : evaluation.phase === "cold"
          ? gt`Cold`
          : evaluation.phase === "expiring"
            ? gt`Cooling`
            : gt`Warm`;

  const countdownLabel =
    evaluation.phase === "active" || evaluation.phase === "none"
      ? formatCacheCountdown(ANTIGRAVITY_CACHE_TTL_MS)
      : formatCacheCountdown(evaluation.remainingMs);

  const leadMarkerPercent = Math.min(
    99,
    Math.max(1, (evaluation.leadMs / ANTIGRAVITY_CACHE_TTL_MS) * 100),
  );

  let hintText: string | null = null;
  if (keepaliveState.sending) {
    hintText = gt`Sending keepalive ping…`;
  } else if (evaluation.phase === "none") {
    hintText = gt`Send a message to start the 5-minute cache timer.`;
  } else if (evaluation.phase === "active") {
    hintText = gt`Agent working. Cache stays warm.`;
  } else if (evaluation.autoPingSkipReason === "approval_or_input") {
    hintText = gt`Paused while waiting for approval or input`;
  } else if (
    evaluation.autoPingSkipReason === "waiting_threshold" &&
    evaluation.msUntilAutoPing !== null
  ) {
    const nextPingIn = formatCacheCountdown(evaluation.msUntilAutoPing);
    if (evaluation.effectiveMode === "subagents") {
      const count = evaluation.runningSubagentCount;
      hintText = gt`Waiting on ${plural(
        { count },
        { one: part`${{ count }} subagent`, other: part`${{ count }} subagents` },
      )} · ping in ${{ nextPingIn }}`;
    } else if (maxPings > 0) {
      const used = keepaliveState.consecutiveAutoPings;
      hintText = gt`Auto-ping in ${{ nextPingIn }} (${{ used }}/${{ maxPings }})`;
    } else {
      hintText = gt`Auto-ping in ${{ nextPingIn }}`;
    }
  } else if (evaluation.autoPingSkipReason === "no_subagents") {
    hintText = gt`Auto-pings automatically while subagents run`;
  } else if (evaluation.autoPingSkipReason === "cap_reached") {
    const used = keepaliveState.consecutiveAutoPings;
    hintText = gt`Auto-ping limit reached (${{ used }}/${{ maxPings }})`;
  } else if (evaluation.phase === "cold") {
    hintText = gt`Window elapsed. Send a turn or ping to warm.`;
  }

  return (
    <ThreadDetailsSection
      headingId="thread-details-cache-keepalive-heading"
      title={gt`Prompt cache`}
      data-thread-cache-keepalive-panel
      actions={
        <SharedTooltipTrigger
          render={
            <ThreadDetailsControl
              size="xs"
              variant="ghost"
              part="secondary"
              disabled={!evaluation.canManualPing}
              onClick={() => void handleManualPing()}
              aria-label={gt`Send cache warmup ping`}
            >
              <SendHorizontalIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
              <span>
                <T>Ping</T>
              </span>
            </ThreadDetailsControl>
          }
          label={
            <>
              <T>Send a keepalive ping to keep the 5-minute cache warm</T>
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-2 px-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn("size-1.5 shrink-0 rounded-full", PHASE_DOT_CLASS[evaluation.phase])}
              aria-hidden
            />
            <FlameIcon className="size-3 shrink-0 text-muted-foreground/80" aria-hidden />
            <span className="truncate font-medium text-foreground/90">{statusLabel}</span>
          </div>
          <span className="shrink-0 font-mono text-2xs font-medium text-muted-foreground tabular-nums">
            {countdownLabel}
          </span>
        </div>

        <div className="relative h-[3px] w-full rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20">
          {evaluation.remainingPercent > 0 ? (
            <span
              className={cn(
                "absolute inset-y-0 left-0 rounded-full",
                PHASE_BAR_CLASS[evaluation.phase],
              )}
              style={{ width: `max(${evaluation.remainingPercent}%, 4px)` }}
            />
          ) : null}
          {evaluation.effectiveMode !== "off" ? (
            <span
              aria-hidden
              className="absolute -top-[2px] h-[7px] w-px -translate-x-1/2 bg-foreground/60"
              style={{ left: `${leadMarkerPercent}%` }}
            />
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-2xs text-muted-foreground">
            <T>Auto-ping</T>
          </span>
          <div className="w-28">
            <Select value={evaluation.effectiveMode} onValueChange={handleModeChange}>
              <SelectTrigger size="sm" aria-label={gt`Auto-ping mode`}>
                <SelectValue>{m(MODE_LABELS[evaluation.effectiveMode])}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {AntigravityCacheKeepaliveMode.literals.map((mode) => (
                  <SelectItem hideIndicator key={mode} value={mode}>
                    {m(MODE_LABELS[mode])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>

        {hintText !== null ? (
          <p className="text-2xs leading-snug text-muted-foreground/90">{hintText}</p>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}
