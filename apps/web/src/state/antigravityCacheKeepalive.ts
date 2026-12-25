import { useSyncExternalStore } from "react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  isListedThreadLineage,
  type AntigravityCacheKeepaliveMode,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import type { AtomRegistry } from "effect/reactivity";

import {
  EMPTY_THREAD_KEEPALIVE_STATE,
  evaluateAntigravityCacheKeepalive,
  hasNewUserMessageSinceLastPing,
  isCacheKeepaliveProviderEnabled,
  resolveKeepalivePingText,
  resolveThreadProviderInstanceId,
  type ThreadCacheKeepaliveRuntimeState,
} from "../components/chat/antigravityCacheKeepalive.logic";
import { resolveThreadDetailsVisibility } from "../components/chat/threadDetailsItems";
import { getClientSettings, subscribeClientSettings } from "../hooks/useSettings";
import { newMessageId } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "./server";
import { readEnvironmentScope } from "./session";
import { liveShellEnvironmentIdsAtom } from "./shell";
import { environmentThreadShells, threadEnvironment } from "./threads";

const threadStates = new Map<string, ThreadCacheKeepaliveRuntimeState>();
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeThreadCacheKeepaliveState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readThreadCacheKeepaliveState(
  ref: ScopedThreadRef,
): ThreadCacheKeepaliveRuntimeState {
  return threadStates.get(scopedThreadKey(ref)) ?? EMPTY_THREAD_KEEPALIVE_STATE;
}

function updateThreadCacheKeepaliveState(
  key: string,
  updater: (current: ThreadCacheKeepaliveRuntimeState) => ThreadCacheKeepaliveRuntimeState,
): void {
  const current = threadStates.get(key) ?? EMPTY_THREAD_KEEPALIVE_STATE;
  const next = updater(current);
  if (next === current) return;
  threadStates.set(key, next);
  emitChange();
}

export function setThreadCacheKeepaliveModeOverride(
  ref: ScopedThreadRef,
  mode: AntigravityCacheKeepaliveMode | null,
): void {
  const key = scopedThreadKey(ref);
  updateThreadCacheKeepaliveState(key, (current) => ({
    ...current,
    modeOverride: mode,
    consecutiveAutoPings: 0,
  }));
}

export function useThreadCacheKeepaliveState(
  ref: ScopedThreadRef,
): ThreadCacheKeepaliveRuntimeState {
  const key = scopedThreadKey(ref);
  return useSyncExternalStore(
    subscribeThreadCacheKeepaliveState,
    () => threadStates.get(key) ?? EMPTY_THREAD_KEEPALIVE_STATE,
  );
}

export type CachePingSendResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "unavailable" | "interrupted" | "error";
      readonly error?: unknown;
    };

export async function sendAntigravityCachePing(
  ref: ScopedThreadRef,
  options: { readonly kind: "manual" | "auto"; readonly registry?: AtomRegistry.AtomRegistry },
): Promise<CachePingSendResult> {
  const registry = options.registry ?? appAtomRegistry;
  const key = scopedThreadKey(ref);
  const current = threadStates.get(key) ?? EMPTY_THREAD_KEEPALIVE_STATE;
  if (current.sending) return { ok: false, reason: "unavailable" };
  if (!readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)) {
    return { ok: false, reason: "unavailable" };
  }

  const threads = registry.get(environmentThreadShells.quietThreadShellsAtom);
  const thread = threads.find(
    (candidate) => candidate.environmentId === ref.environmentId && candidate.id === ref.threadId,
  );
  if (!thread || thread.archivedAt !== null || thread.deletedAt !== null) {
    return { ok: false, reason: "unavailable" };
  }

  const settings = getClientSettings();
  const text = resolveKeepalivePingText(settings.antigravityCacheKeepaliveMessage);
  const attemptAtMs = Date.now();
  const triggerRunId = thread.latestRun?.runId ?? null;

  updateThreadCacheKeepaliveState(key, (state) => ({
    ...state,
    sending: true,
    lastPingAttemptAtMs: attemptAtMs,
  }));

  const result = await runAtomCommand(registry, threadEnvironment.startTurn, {
    environmentId: ref.environmentId,
    input: {
      threadId: ref.threadId,
      message: {
        messageId: newMessageId(),
        role: "user",
        text,
        attachments: [],
      },
      runtimeMode: thread.runtimeMode,
      interactionMode: thread.interactionMode,
      dispatchMode: "start",
    },
  });

  if (result._tag === "Success") {
    const sentAtMs = Date.now();
    updateThreadCacheKeepaliveState(key, (state) => ({
      ...state,
      sending: false,
      lastPingedRunId: triggerRunId,
      lastPingSentAtMs: sentAtMs,
      consecutiveAutoPings: options.kind === "auto" ? state.consecutiveAutoPings + 1 : 0,
    }));
    return { ok: true };
  }

  updateThreadCacheKeepaliveState(key, (state) => ({
    ...state,
    sending: false,
  }));

  if (isAtomCommandInterrupted(result)) {
    return { ok: false, reason: "interrupted" };
  }
  return {
    ok: false,
    reason: "error",
    error: squashAtomCommandFailure(result),
  };
}

/**
 * Watches all live Antigravity threads across connected environments and schedules a single
 * timer for the next due auto-ping, so parent threads stay warm even while viewing subagents.
 */
export function startAntigravityCacheKeepaliveWatcher(
  registry: AtomRegistry.AtomRegistry = appAtomRegistry,
): () => void {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const providerUnsubscribes = new Map<string, () => void>();

  const syncProviderSubscriptions = (liveEnvironmentIds: ReadonlySet<EnvironmentId>) => {
    for (const [envId, unsubscribe] of providerUnsubscribes) {
      if (!liveEnvironmentIds.has(envId as EnvironmentId)) {
        unsubscribe();
        providerUnsubscribes.delete(envId);
      }
    }
    for (const envId of liveEnvironmentIds) {
      if (providerUnsubscribes.has(envId)) continue;
      providerUnsubscribes.set(
        envId,
        registry.subscribe(serverEnvironment.providersValueAtom(envId), evaluateAll),
      );
    }
  };

  const evaluateAll = () => {
    if (disposed) return;
    clearTimer();

    const settings = getClientSettings();
    if (!resolveThreadDetailsVisibility(settings).cacheKeepalive) return;

    const threads = registry.get(environmentThreadShells.quietThreadShellsAtom);
    const liveEnvironmentIds = registry.get(liveShellEnvironmentIdsAtom);
    syncProviderSubscriptions(liveEnvironmentIds);
    const nowMs = Date.now();
    let nextWakeupDelayMs: number | null = null;

    for (const thread of threads) {
      if (
        thread.archivedAt !== null ||
        thread.deletedAt !== null ||
        !isListedThreadLineage(thread.lineage)
      ) {
        continue;
      }
      if (!liveEnvironmentIds.has(thread.environmentId)) continue;

      const providers =
        registry.get(serverEnvironment.providersValueAtom(thread.environmentId)) ??
        EMPTY_SERVER_PROVIDERS;
      if (
        !isCacheKeepaliveProviderEnabled(
          providers,
          resolveThreadProviderInstanceId(thread),
          settings.antigravityCacheKeepaliveDrivers,
        )
      ) {
        continue;
      }

      const ref = scopeThreadRef(thread.environmentId, thread.id);
      const key = scopedThreadKey(ref);
      let state = threadStates.get(key) ?? EMPTY_THREAD_KEEPALIVE_STATE;

      if (hasNewUserMessageSinceLastPing(thread.latestUserMessageAt, state)) {
        state = { ...state, consecutiveAutoPings: 0 };
        threadStates.set(key, state);
        emitChange();
      }

      const evaluation = evaluateAntigravityCacheKeepalive({
        thread,
        state,
        defaultMode: settings.antigravityCacheKeepaliveMode,
        leadSeconds: settings.antigravityCacheKeepaliveLeadSeconds,
        maxPings: settings.antigravityCacheKeepaliveMaxPings,
        nowMs,
        canOperate: readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope),
      });

      if (evaluation.shouldAutoPing) {
        void sendAntigravityCachePing(ref, { kind: "auto", registry });
        continue;
      }

      if (evaluation.msUntilAutoPing !== null) {
        // Wake 100ms past the threshold so timer jitter does not schedule a 0ms retry loop.
        const candidateDelay = evaluation.msUntilAutoPing + 100;
        if (nextWakeupDelayMs === null || candidateDelay < nextWakeupDelayMs) {
          nextWakeupDelayMs = candidateDelay;
        }
      }
    }

    if (nextWakeupDelayMs !== null && !disposed) {
      timerId = setTimeout(evaluateAll, nextWakeupDelayMs);
    }
  };

  const unsubscribes = [
    registry.subscribe(environmentThreadShells.quietThreadShellsAtom, evaluateAll),
    registry.subscribe(liveShellEnvironmentIdsAtom, evaluateAll),
    subscribeClientSettings(evaluateAll),
    subscribeThreadCacheKeepaliveState(evaluateAll),
  ];

  evaluateAll();

  return () => {
    disposed = true;
    clearTimer();
    for (const unsubscribe of providerUnsubscribes.values()) {
      unsubscribe();
    }
    providerUnsubscribes.clear();
    for (const unsubscribe of unsubscribes) {
      unsubscribe();
    }
  };
}
