import { useAtomValue } from "@effect/atom-react";
import {
  AntigravityCacheKeepaliveMode,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_DRIVERS,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE,
  DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MODE,
  MAX_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
  MAX_ANTIGRAVITY_CACHE_KEEPALIVE_MAX_PINGS,
  MIN_ANTIGRAVITY_CACHE_KEEPALIVE_LEAD_SECONDS,
  PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS,
  PROVIDER_DISPLAY_NAMES,
  ProviderDriverKind,
  type AntigravityCacheKeepaliveMode as AntigravityCacheKeepaliveModeType,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";
import { useRef } from "react";

import { getClientSettings, useClientSettings } from "../../hooks/useSettings";
import { primaryServerProvidersAtom } from "../../state/server";
import {
  isCacheKeepaliveAllDrivers,
  toggleCacheKeepaliveDriver,
} from "../chat/antigravityCacheKeepalive.logic";
import {
  resolveThreadDetailsVisibility,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "../chat/threadDetailsItems";
import { Button } from "../ui/button";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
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

const CORE_DRIVERS: ReadonlyArray<string> = [
  ProviderDriverKind.make("antigravity"),
  ProviderDriverKind.make("claudeAgent"),
  ProviderDriverKind.make("codex"),
];

const isKeepaliveMode = Schema.is(AntigravityCacheKeepaliveMode);

const CACHE_KEEPALIVE_DETAILS_ITEM = THREAD_DETAILS_ITEMS.find(
  (item) => item.id === "cacheKeepalive",
)!;

function isDefaultDrivers(drivers: ReadonlyArray<string>): boolean {
  return (
    drivers.length === DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_DRIVERS.length &&
    drivers.every((driver, index) => driver === DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_DRIVERS[index])
  );
}

function driverDisplayName(driver: string, fallbackName?: string): string {
  const known = PROVIDER_DISPLAY_NAMES[ProviderDriverKind.make(driver)];
  if (known) return known;
  if (fallbackName && fallbackName.trim().length > 0) return fallbackName;
  return driver;
}

export function AntigravityCacheKeepaliveSettings() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const updateSettings = useUpdateScopedSettings();
  const visible = useClientSettings(resolveThreadDetailsVisibility);
  const enabledDrivers = useClientSettings((settings) => settings.antigravityCacheKeepaliveDrivers);
  const mode = useClientSettings((settings) => settings.antigravityCacheKeepaliveMode);
  const leadSeconds = useClientSettings(
    (settings) => settings.antigravityCacheKeepaliveLeadSeconds,
  );
  const maxPings = useClientSettings((settings) => settings.antigravityCacheKeepaliveMaxPings);
  const pingMessage = useClientSettings((settings) => settings.antigravityCacheKeepaliveMessage);
  const primaryProviders = useAtomValue(primaryServerProvidersAtom);
  const editedMessage = useRef(false);

  const enabled = visible.cacheKeepalive;
  const allSelected = isCacheKeepaliveAllDrivers(enabledDrivers);

  const driverOptions: Array<{ readonly driver: string; readonly label: string }> = [];
  const seenDrivers = new Set<string>();
  for (const driver of CORE_DRIVERS) {
    seenDrivers.add(driver);
    driverOptions.push({ driver, label: driverDisplayName(driver) });
  }
  for (const provider of primaryProviders) {
    if (seenDrivers.has(provider.driver)) continue;
    seenDrivers.add(provider.driver);
    driverOptions.push({
      driver: provider.driver,
      label: driverDisplayName(provider.driver, provider.displayName ?? undefined),
    });
  }
  for (const driver of enabledDrivers) {
    if (driver === PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS || seenDrivers.has(driver)) continue;
    seenDrivers.add(driver);
    driverOptions.push({ driver, label: driverDisplayName(driver) });
  }

  return (
    <SettingsSection id="prompt-cache" title={gt`Prompt cache`}>
      <SettingsRow
        {...setting("antigravity-cache-keepalive")}
        description={
          <T>
            Show a 5-minute warm-cache timer with manual and automatic keepalive pings in the thread
            details panel for selected providers.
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
            aria-label={gt`Prompt cache panel`}
          />
        }
      />

      {enabled ? (
        <>
          <SettingsRow
            {...setting("antigravity-cache-keepalive-providers")}
            description={
              <T>
                Choose which providers show the prompt cache timer and receive automatic keepalive
                pings.
              </T>
            }
            resetAction={
              !isDefaultDrivers(enabledDrivers) ? (
                <SettingResetButton
                  ariaLabel={gt`Reset enabled providers to default`}
                  onClick={() =>
                    updateSettings({
                      antigravityCacheKeepaliveDrivers: [
                        ...DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_DRIVERS,
                      ],
                    })
                  }
                />
              ) : null
            }
          >
            <div className="mt-2.5 flex flex-wrap gap-1.5 pb-3">
              <Button
                size="xs"
                variant={allSelected ? "default" : "outline"}
                aria-pressed={allSelected}
                onClick={() =>
                  updateSettings({
                    antigravityCacheKeepaliveDrivers: allSelected
                      ? [...DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_DRIVERS]
                      : [PROMPT_CACHE_KEEPALIVE_ALL_DRIVERS],
                  })
                }
              >
                <T>All providers</T>
              </Button>
              {driverOptions.map((option) => {
                const selected = !allSelected && enabledDrivers.includes(option.driver);
                return (
                  <Button
                    key={option.driver}
                    size="xs"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    onClick={() =>
                      updateSettings({
                        antigravityCacheKeepaliveDrivers: [
                          ...toggleCacheKeepaliveDriver(enabledDrivers, option.driver),
                        ],
                      })
                    }
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>
          </SettingsRow>

          <SettingsRow
            {...setting("antigravity-cache-keepalive-mode")}
            description={
              <T>
                Default auto-ping mode for enabled providers. You can also override it per thread in
                the right panel.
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
          >
            <div className="mt-3 max-w-2xl pb-3.5">
              <Textarea
                key={pingMessage}
                dir="auto"
                rows={4}
                defaultValue={pingMessage}
                placeholder={DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE}
                aria-label={gt`Keepalive ping message`}
                onChange={() => {
                  editedMessage.current = true;
                }}
                onBlur={(event) => {
                  if (!editedMessage.current) return;
                  editedMessage.current = false;
                  const trimmed = event.target.value.trim();
                  const resolved =
                    trimmed.length > 0 ? trimmed : DEFAULT_ANTIGRAVITY_CACHE_KEEPALIVE_MESSAGE;
                  if (resolved !== pingMessage) {
                    updateSettings({ antigravityCacheKeepaliveMessage: resolved });
                  }
                }}
              />
            </div>
          </SettingsRow>
        </>
      ) : null}
    </SettingsSection>
  );
}
