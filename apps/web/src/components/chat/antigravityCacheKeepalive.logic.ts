import {
  ANTIGRAVITY_CACHE_TTL_MS,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE,
  PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS,
  type AntigravityCacheKeepaliveMode,
  type ProviderInstanceId,
  type RunId,
  type ServerProvider,
} from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

export const CACHE_EXPIRING_THRESHOLD_MS = 60_000;
export const AUTO_PING_RETRY_COOLDOWN_MS = 30_000;

export type AntigravityCachePhase = "active" | "none" | "warm" | "expiring" | "cold";

export type AntigravityAutoPingSkipReason =
  | "disabled"
  | "active"
  | "approval_or_input"
  | "no_completed_turn"
  | "cold"
  | "no_subagents"
  | "cap_reached"
  | "in_flight"
  | "already_pinged"
  | "waiting_threshold";

export interface ThreadCacheKeepaliveRuntimeState {
  readonly modeOverride: AntigravityCacheKeepaliveMode | null;
  readonly consecutiveAutoPings: number;
  readonly lastPingedRunId: RunId | null;
  readonly lastPingAttemptAtMs: number | null;
  readonly lastPingSentAtMs: number | null;
  readonly sending: boolean;
}

export const EMPTY_THREAD_KEEPALIVE_STATE: ThreadCacheKeepaliveRuntimeState = {
  modeOverride: null,
  consecutiveAutoPings: 0,
  lastPingedRunId: null,
  lastPingAttemptAtMs: null,
  lastPingSentAtMs: null,
  sending: false,
};

export interface AntigravityCacheEvaluation {
  readonly phase: AntigravityCachePhase;
  readonly isActive: boolean;
  readonly isBlockedByUserPrompt: boolean;
  readonly hasRunningSubagents: boolean;
  readonly runningSubagentCount: number;
  readonly lastCompletedAtMs: number | null;
  readonly remainingMs: number;
  readonly remainingPercent: number;
  readonly leadMs: number;
  readonly msUntilAutoPing: number | null;
  readonly effectiveMode: AntigravityCacheKeepaliveMode;
  readonly canManualPing: boolean;
  readonly shouldAutoPing: boolean;
  readonly autoPingSkipReason: AntigravityAutoPingSkipReason | null;
}

const ACTIVE_RUNTIME_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);

export function isThreadRuntimeBusy(
  thread: Pick<EnvironmentThreadShell, "runtime" | "remoteWorking">,
): boolean {
  return (
    thread.remoteWorking === true ||
    (thread.runtime !== null && ACTIVE_RUNTIME_STATUSES.has(thread.runtime.status))
  );
}

export function resolveThreadProviderInstanceId(
  thread: Pick<EnvironmentThreadShell, "providerInstanceId" | "modelSelection">,
): ProviderInstanceId {
  return thread.modelSelection?.instanceId ?? thread.providerInstanceId;
}

export function isCacheKeepaliveAllDrivers(enabledDrivers: ReadonlyArray<string>): boolean {
  return enabledDrivers.includes(PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS);
}

export function isCacheKeepaliveProviderEnabled(
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver">>,
  providerInstanceId: ProviderInstanceId | null | undefined,
  enabledDrivers: ReadonlyArray<string>,
): boolean {
  if (!providerInstanceId || enabledDrivers.length === 0) return false;
  if (isCacheKeepaliveAllDrivers(enabledDrivers)) return true;
  const provider = providers.find((candidate) => candidate.instanceId === providerInstanceId);
  if (!provider) return false;
  return enabledDrivers.includes(provider.driver);
}

export function toggleCacheKeepaliveDriver(
  currentDrivers: ReadonlyArray<string>,
  driver: string,
): ReadonlyArray<string> {
  if (driver === PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS) {
    return [PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS];
  }
  if (isCacheKeepaliveAllDrivers(currentDrivers)) {
    return [driver];
  }
  if (currentDrivers.includes(driver)) {
    return currentDrivers.filter((candidate) => candidate !== driver);
  }
  return [...currentDrivers, driver];
}

export function resolveKeepalivePingText(configured: string): string {
  const trimmed = configured.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE;
}

export function formatCacheCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function hasNewUserMessageSinceLastPing(
  latestUserMessageAt: string | null | undefined,
  state: Pick<
    ThreadCacheKeepaliveRuntimeState,
    "consecutiveAutoPings" | "lastPingSentAtMs" | "sending"
  >,
): boolean {
  if (state.consecutiveAutoPings <= 0 || state.sending || !latestUserMessageAt) return false;
  const userMessageMs = Date.parse(latestUserMessageAt);
  if (Number.isNaN(userMessageMs)) return false;
  if (state.lastPingSentAtMs === null) return false;
  // Allow a small clock/server-timestamp window around our own ping dispatch.
  return userMessageMs > state.lastPingSentAtMs + 5_000;
}

export function evaluateAntigravityCacheKeepalive(input: {
  readonly thread: Pick<
    EnvironmentThreadShell,
    | "latestRun"
    | "runtime"
    | "remoteWorking"
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "runningSubagentCount"
  >;
  readonly state: ThreadCacheKeepaliveRuntimeState;
  readonly defaultMode: AntigravityCacheKeepaliveMode;
  readonly leadSeconds: number;
  readonly maxPings: number;
  readonly nowMs: number;
  readonly canOperate: boolean;
  readonly ttlMs?: number;
}): AntigravityCacheEvaluation {
  const ttlMs = input.ttlMs ?? ANTIGRAVITY_CACHE_TTL_MS;
  const leadMs = Math.min(ttlMs - 1_000, Math.max(1_000, input.leadSeconds * 1000));
  const effectiveMode = input.state.modeOverride ?? input.defaultMode;
  const isActive = isThreadRuntimeBusy(input.thread);
  const isBlockedByUserPrompt =
    input.thread.hasPendingApprovals ||
    input.thread.hasPendingUserInput ||
    (input.thread.pendingSubagentRequest ?? null) !== null;
  const runningSubagentCount = input.thread.runningSubagentCount ?? 0;
  const hasRunningSubagents = runningSubagentCount > 0;

  const parsedCompletedAt =
    input.thread.latestRun?.completedAt != null
      ? Date.parse(input.thread.latestRun.completedAt)
      : Number.NaN;
  const lastCompletedAtMs = Number.isNaN(parsedCompletedAt) ? null : parsedCompletedAt;

  const elapsedMs =
    lastCompletedAtMs === null ? ttlMs : Math.max(0, input.nowMs - lastCompletedAtMs);
  const remainingMs = lastCompletedAtMs === null ? 0 : Math.max(0, ttlMs - elapsedMs);
  const remainingPercent = isActive
    ? 100
    : lastCompletedAtMs === null
      ? 0
      : Math.min(100, Math.max(0, (remainingMs / ttlMs) * 100));

  let phase: AntigravityCachePhase;
  if (isActive) {
    phase = "active";
  } else if (lastCompletedAtMs === null) {
    phase = "none";
  } else if (remainingMs <= 0) {
    phase = "cold";
  } else if (remainingMs <= CACHE_EXPIRING_THRESHOLD_MS) {
    phase = "expiring";
  } else {
    phase = "warm";
  }

  const canManualPing =
    input.canOperate &&
    !input.state.sending &&
    !isActive &&
    !isBlockedByUserPrompt &&
    lastCompletedAtMs !== null;

  const currentRunId = input.thread.latestRun?.runId ?? null;
  const alreadyPingedCurrentRun =
    currentRunId !== null && input.state.lastPingedRunId === currentRunId;
  const inRetryCooldown =
    input.state.lastPingAttemptAtMs !== null &&
    input.nowMs - input.state.lastPingAttemptAtMs < AUTO_PING_RETRY_COOLDOWN_MS;

  let autoPingSkipReason: AntigravityAutoPingSkipReason | null = null;
  if (effectiveMode === "off" || !input.canOperate) {
    autoPingSkipReason = "disabled";
  } else if (input.state.sending) {
    autoPingSkipReason = "in_flight";
  } else if (isActive) {
    autoPingSkipReason = "active";
  } else if (isBlockedByUserPrompt) {
    autoPingSkipReason = "approval_or_input";
  } else if (lastCompletedAtMs === null) {
    autoPingSkipReason = "no_completed_turn";
  } else if (remainingMs <= 0) {
    autoPingSkipReason = "cold";
  } else if (effectiveMode === "subagents" && !hasRunningSubagents) {
    autoPingSkipReason = "no_subagents";
  } else if (
    effectiveMode === "always" &&
    input.maxPings > 0 &&
    input.state.consecutiveAutoPings >= input.maxPings
  ) {
    autoPingSkipReason = "cap_reached";
  } else if (alreadyPingedCurrentRun || inRetryCooldown) {
    autoPingSkipReason = "already_pinged";
  } else if (remainingMs > leadMs) {
    autoPingSkipReason = "waiting_threshold";
  }

  const shouldAutoPing = autoPingSkipReason === null;
  const msUntilAutoPing =
    autoPingSkipReason === "waiting_threshold" ? Math.max(0, remainingMs - leadMs) : null;

  return {
    phase,
    isActive,
    isBlockedByUserPrompt,
    hasRunningSubagents,
    runningSubagentCount,
    lastCompletedAtMs,
    remainingMs,
    remainingPercent,
    leadMs,
    msUntilAutoPing,
    effectiveMode,
    canManualPing,
    shouldAutoPing,
    autoPingSkipReason,
  };
}
