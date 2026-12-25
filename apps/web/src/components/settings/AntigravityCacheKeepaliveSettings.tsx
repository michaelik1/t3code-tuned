import {
  AntigravityCacheKeepaliveMode,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MODE,
  MAX_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
  MAX_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS,
  MIN_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
  type AntigravityCacheKeepaliveMode as AntigravityCacheKeepaliveModeType,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";

import { getClientSettings, useClientSettings } from "../../hooks/useSettings";
import {
  resolveThreadDetailsVisibility,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "../chat/threadDetailsItems";
import { DraftInput } from "../ui/draft-input";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useUpdateScopedSettings } from "./useScopedSettings";

const NO_GROUPING = { useGrouping: false } as const;

const MODE_LABELS: Record<AntigravityCacheKeepaliveModeType, string> = {
  off: msg("Off (manual only)"),
  subagents: msg("While subagents run"),
  always: msg("Always (up to limit)"),
};

const isKeepaliveMode = Schema.is(AntigravityCacheKeepaliveMode);

const CACHE_KEEPALIVE_DETAILS_ITEM = THREAD_DETAILS_ITEMS.find(
  (item) => item.id === "cacheKeepalive",
)!;

export function AntigravityCacheKeepaliveSettings() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const updateSettings = useUpdateScopedSettings();
  const visible = useClientSettings(resolveThreadDetailsVisibility);
  const mode = useClientSettings((settings) => settings.antigravityCacheKeepaliveMode);
  const leadSeconds = useClientSettings(
    (settings) => settings.antigravityCacheKeepaliveLeadSeconds,
  );
  const maxPings = useClientSettings((settings) => settings.antigravityCacheKeepaliveMaxPings);
  const pingMessage = useClientSettings((settings) => settings.antigravityCacheKeepaliveMessage);

  const enabled = visible.cacheKeepalive;

  return (
    <SettingsSection id="prompt-cache" title={gt`Prompt cache`}>
      <SettingsRow
        {...setting("antigravity-cache-keepalive")}
        description={
          <T>
            Show a 5-minute warm-cache timer with manual and automatic keepalive pings in the thread
            details panel for Antigravity threads.
          </T>
        }
        control={
          <Switch
            checked={enabled}
            onCheckedChange={(checked) =>
              updateSettings({
                threadDetailsItems: setThreadDetailsItem(
                  getClientSettings(),
                  CACHE_KEEPALIVE_DETAILS_ITEM,
                  Boolean(checked),
                ),
              })
            }
            aria-label={gt`Antigravity prompt cache panel`}
          />
        }
      />

      {enabled ? (
        <>
          <SettingsRow
            {...setting("antigravity-cache-keepalive-mode")}
            description={
              <T>
                Default auto-ping mode for Antigravity threads. You can also override it per thread
                in the right panel.
              </T>
            }
            resetAction={
              mode !== DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MODE ? (
                <SettingResetButton
                  ariaLabel={gt`Reset default auto-ping mode`}
                  onClick={() =>
                    updateSettings({
                      antigravityCacheKeepaliveMode: DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MODE,
                    })
                  }
                />
              ) : null
            }
            control={
              <div className="w-full sm:w-48">
                <Select
                  value={mode}
                  onValueChange={(value) => {
                    if (isKeepaliveMode(value)) {
                      updateSettings({ antigravityCacheKeepaliveMode: value });
                    }
                  }}
                >
                  <SelectTrigger size="sm" aria-label={gt`Default auto-ping mode`}>
                    <SelectValue>{m(MODE_LABELS[mode])}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup align="end" alignItemWithTrigger={false}>
                    {AntigravityCacheKeepaliveMode.literals.map((option) => (
                      <SelectItem hideIndicator key={option} value={option}>
                        {m(MODE_LABELS[option])}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            }
          />

          <SettingsRow
            {...setting("antigravity-cache-keepalive-lead")}
            description={
              <T>
                How many seconds before the 5-minute window expires to send an automatic keepalive
                ping.
              </T>
            }
            resetAction={
              leadSeconds !== DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS ? (
                <SettingResetButton
                  ariaLabel={gt`Reset ping lead time to default`}
                  onClick={() =>
                    updateSettings({
                      antigravityCacheKeepaliveLeadSeconds:
                        DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
                    })
                  }
                />
              ) : null
            }
            control={
              <div className="w-24">
                <NumberField
                  value={leadSeconds}
                  min={MIN_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS}
                  max={MAX_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS}
                  format={NO_GROUPING}
                  size="sm"
                  onValueCommitted={(value) => {
                    if (value === null || !Number.isInteger(value) || value === leadSeconds) return;
                    updateSettings({ antigravityCacheKeepaliveLeadSeconds: value });
                  }}
                >
                  <NumberFieldGroup>
                    <NumberFieldInput
                      aria-label={gt`Ping lead seconds`}
                      onKeyDown={commitNumberFieldOnEnter}
                    />
                  </NumberFieldGroup>
                </NumberField>
              </div>
            }
          />

          <SettingsRow
            {...setting("antigravity-cache-keepalive-max-pings")}
            description={
              <T>
                Maximum consecutive automatic pings in Always mode before waiting for your next
                message. Set to 0 for unlimited.
              </T>
            }
            resetAction={
              maxPings !== DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS ? (
                <SettingResetButton
                  ariaLabel={gt`Reset max auto-pings to default`}
                  onClick={() =>
                    updateSettings({
                      antigravityCacheKeepaliveMaxPings:
                        DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS,
                    })
                  }
                />
              ) : null
            }
            control={
              <div className="w-24">
                <NumberField
                  value={maxPings}
                  min={0}
                  max={MAX_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS}
                  format={NO_GROUPING}
                  size="sm"
                  onValueCommitted={(value) => {
                    if (value === null || !Number.isInteger(value) || value === maxPings) return;
                    updateSettings({ antigravityCacheKeepaliveMaxPings: value });
                  }}
                >
                  <NumberFieldGroup>
                    <NumberFieldInput
                      aria-label={gt`Max consecutive auto-pings`}
                      onKeyDown={commitNumberFieldOnEnter}
                    />
                  </NumberFieldGroup>
                </NumberField>
              </div>
            }
          />

          <SettingsRow
            {...setting("antigravity-cache-keepalive-message")}
            description={
              <T>
                Message sent to the chat for manual and automatic keepalive pings. Blank falls back
                to the default prompt.
              </T>
            }
            resetAction={
              pingMessage !== DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE ? (
                <SettingResetButton
                  ariaLabel={gt`Reset ping message to default`}
                  onClick={() =>
                    updateSettings({
                      antigravityCacheKeepaliveMessage: DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE,
                    })
                  }
                />
              ) : null
            }
            control={
              <div className="w-full sm:w-72">
                <DraftInput
                  size="sm"
                  value={pingMessage}
                  placeholder={DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE}
                  aria-label={gt`Keepalive ping message`}
                  onCommit={(nextValue) => {
                    const trimmed = nextValue.trim();
                    const resolved =
                      trimmed.length > 0 ? trimmed : DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE;
                    if (resolved !== pingMessage) {
                      updateSettings({ antigravityCacheKeepaliveMessage: resolved });
                    }
                  }}
                />
              </div>
            }
          />
        </>
      ) : null}
    </SettingsSection>
  );
}
