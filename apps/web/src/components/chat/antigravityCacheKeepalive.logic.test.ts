import {
  ANTIGRAVITY_CACHE_TTL_MS,
  PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  type ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_THREAD_KEEPALIVE_STATE,
  evaluateAntigravityCacheKeepalive,
  formatCacheCountdown,
  hasNewUserMessageSinceLastPing,
  isCacheKeepaliveProviderEnabled,
  resolveKeepalivePingText,
  toggleCacheKeepaliveDriver,
  type ThreadCacheKeepaliveRuntimeState,
} from "./antigravityCacheKeepalive.logic";

const BASE_MS = Date.parse("2026-12-25T06:00:00.000Z");

function makeThread(
  overrides: Partial<Parameters<typeof evaluateAntigravityCacheKeepalive>[0]["thread"]> = {},
) {
  return {
    latestRun: {
      runId: RunId.make("run-1"),
      status: "completed" as const,
      requestedAt: new Date(BASE_MS - 5_000).toISOString(),
      startedAt: new Date(BASE_MS - 4_000).toISOString(),
      completedAt: new Date(BASE_MS).toISOString(),
      assistantMessageId: null,
    },
    runtime: null,
    remoteWorking: false,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    runningSubagentCount: 0,
    ...overrides,
  };
}

describe("antigravityCacheKeepalive.logic", () => {
  it("matches selected provider drivers or all providers", () => {
    const claudeDriver = ProviderDriverKind.make("claudeAgent");
    const codexDriver = ProviderDriverKind.make("codex");
    const providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver">> = [
      {
        instanceId: ProviderInstanceId.make("agy_v2"),
        driver: ProviderDriverKind.make("antigravity"),
      },
      { instanceId: ProviderInstanceId.make("claude_1"), driver: claudeDriver },
      { instanceId: ProviderInstanceId.make("codex_1"), driver: codexDriver },
    ];
    expect(
      isCacheKeepaliveProviderEnabled(providers, ProviderInstanceId.make("agy_v2"), [
        "antigravity",
      ]),
    ).toBe(true);
    expect(
      isCacheKeepaliveProviderEnabled(providers, ProviderInstanceId.make("codex_1"), [
        "antigravity",
      ]),
    ).toBe(false);
    expect(
      isCacheKeepaliveProviderEnabled(providers, ProviderInstanceId.make("claude_1"), [
        "antigravity",
        claudeDriver,
      ]),
    ).toBe(true);
    expect(
      isCacheKeepaliveProviderEnabled(providers, ProviderInstanceId.make("codex_1"), [
        PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS,
      ]),
    ).toBe(true);
    expect(isCacheKeepaliveProviderEnabled(providers, null, ["*"])).toBe(false);
    expect(isCacheKeepaliveProviderEnabled(providers, ProviderInstanceId.make("agy_v2"), [])).toBe(
      false,
    );

    expect(toggleCacheKeepaliveDriver(["antigravity"], codexDriver)).toEqual([
      "antigravity",
      codexDriver,
    ]);
    expect(toggleCacheKeepaliveDriver(["antigravity", codexDriver], "antigravity")).toEqual([
      codexDriver,
    ]);
    expect(toggleCacheKeepaliveDriver(["*"], claudeDriver)).toEqual([claudeDriver]);
    expect(toggleCacheKeepaliveDriver(["antigravity"], "*")).toEqual(["*"]);
  });

  it("formats countdown as m:ss with ceiling seconds", () => {
    expect(formatCacheCountdown(ANTIGRAVITY_CACHE_TTL_MS)).toBe("5:00");
    expect(formatCacheCountdown(20_100)).toBe("0:21");
    expect(formatCacheCountdown(19_900)).toBe("0:20");
    expect(formatCacheCountdown(0)).toBe("0:00");
  });

  it("triggers auto-ping in subagents mode only while subagents run and within lead window", () => {
    const idleWaitingOnSubagent = makeThread({
      runtime: {
        status: "idle",
        providerInstanceId: ProviderInstanceId.make("agy_v2"),
        providerName: "antigravity",
        activeRunId: null,
        activityStartedAt: null,
        lastError: null,
        lastErrorClass: null,
        updatedAt: new Date(BASE_MS).toISOString(),
      },
      runningSubagentCount: 2,
    });

    // 4m00s elapsed -> 1m00s remaining > 20s lead -> wait 40s
    const beforeLead = evaluateAntigravityCacheKeepalive({
      thread: idleWaitingOnSubagent,
      state: EMPTY_THREAD_KEEPALIVE_STATE,
      defaultMode: "subagents",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + 240_000,
      canOperate: true,
    });
    expect(beforeLead.phase).toBe("expiring");
    expect(beforeLead.shouldAutoPing).toBe(false);
    expect(beforeLead.autoPingSkipReason).toBe("waiting_threshold");
    expect(beforeLead.msUntilAutoPing).toBe(40_000);

    // 4m40s elapsed -> 20s remaining <= 20s lead -> fire!
    const atLead = evaluateAntigravityCacheKeepalive({
      thread: idleWaitingOnSubagent,
      state: EMPTY_THREAD_KEEPALIVE_STATE,
      defaultMode: "subagents",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + 280_000,
      canOperate: true,
    });
    expect(atLead.shouldAutoPing).toBe(true);
    expect(atLead.autoPingSkipReason).toBeNull();

    // Without running subagents, subagents mode skips auto-ping
    const noSubagents = evaluateAntigravityCacheKeepalive({
      thread: makeThread({ runningSubagentCount: 0 }),
      state: EMPTY_THREAD_KEEPALIVE_STATE,
      defaultMode: "subagents",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + 280_000,
      canOperate: true,
    });
    expect(noSubagents.shouldAutoPing).toBe(false);
    expect(noSubagents.autoPingSkipReason).toBe("no_subagents");
  });

  it("never auto-pings while agent is active, waiting on approval, or already cold", () => {
    const running = evaluateAntigravityCacheKeepalive({
      thread: makeThread({
        runtime: {
          status: "running",
          providerInstanceId: ProviderInstanceId.make("agy_v2"),
          providerName: "antigravity",
          activeRunId: RunId.make("run-2"),
          activityStartedAt: new Date(BASE_MS + 270_000).toISOString(),
          lastError: null,
          lastErrorClass: null,
          updatedAt: new Date(BASE_MS + 270_000).toISOString(),
        },
        runningSubagentCount: 1,
      }),
      state: EMPTY_THREAD_KEEPALIVE_STATE,
      defaultMode: "always",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + 285_000,
      canOperate: true,
    });
    expect(running.phase).toBe("active");
    expect(running.shouldAutoPing).toBe(false);
    expect(running.canManualPing).toBe(false);

    const approval = evaluateAntigravityCacheKeepalive({
      thread: makeThread({ hasPendingApprovals: true, runningSubagentCount: 1 }),
      state: EMPTY_THREAD_KEEPALIVE_STATE,
      defaultMode: "subagents",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + 285_000,
      canOperate: true,
    });
    expect(approval.shouldAutoPing).toBe(false);
    expect(approval.autoPingSkipReason).toBe("approval_or_input");
    expect(approval.canManualPing).toBe(false);

    const cold = evaluateAntigravityCacheKeepalive({
      thread: makeThread({ runningSubagentCount: 1 }),
      state: EMPTY_THREAD_KEEPALIVE_STATE,
      defaultMode: "always",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + ANTIGRAVITY_CACHE_TTL_MS + 5_000,
      canOperate: true,
    });
    expect(cold.phase).toBe("cold");
    expect(cold.shouldAutoPing).toBe(false);
    expect(cold.autoPingSkipReason).toBe("cold");
    expect(cold.canManualPing).toBe(true);
  });

  it("enforces max consecutive auto-pings in always mode and resets on new user message", () => {
    const cappedState: ThreadCacheKeepaliveRuntimeState = {
      modeOverride: "always",
      consecutiveAutoPings: 3,
      lastPingedRunId: RunId.make("run-0"),
      lastPingAttemptAtMs: BASE_MS - 60_000,
      lastPingSentAtMs: BASE_MS - 50_000,
      sending: false,
    };

    const capped = evaluateAntigravityCacheKeepalive({
      thread: makeThread(),
      state: cappedState,
      defaultMode: "subagents",
      leadSeconds: 20,
      maxPings: 3,
      nowMs: BASE_MS + 285_000,
      canOperate: true,
    });
    expect(capped.shouldAutoPing).toBe(false);
    expect(capped.autoPingSkipReason).toBe("cap_reached");

    expect(
      hasNewUserMessageSinceLastPing(new Date(BASE_MS - 48_000).toISOString(), cappedState),
    ).toBe(false);
    expect(
      hasNewUserMessageSinceLastPing(new Date(BASE_MS - 40_000).toISOString(), cappedState),
    ).toBe(true);
  });

  it("falls back to default keepalive prompt when configured text is blank", () => {
    expect(resolveKeepalivePingText("   ")).toContain("[keepalive]");
    expect(resolveKeepalivePingText("  ping  ")).toBe("ping");
  });
});
