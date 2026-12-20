## Based on upstream stable [{{UPSTREAM_TAG}}](https://github.com/pingdotgg/t3code/releases/tag/{{UPSTREAM_TAG}})

### Included patches

- **Custom Updater** — patch versioning, auto-updates locked to Stable, and CLI/SSH installs from `michaelik1/t3code-tuned`.
- **Usage Limits MCP Tool** — adds `t3_usage_limits` to built-in T3 MCP with live provider/hub quota refresh.
- **Telemetry Disabled** — permanently disables PostHog (`ingest.t3.codes`) analytics, owner/provider ID harvesting, and T3 Connect Axiom relay tracing.
- **Codex Shadow Home Fix** — prevents startup failures and config desync on Windows when using multiple Codex accounts.

### Changes

- Rebased fork from `v0.1.13` to upstream stable `v0.1.17` (bringing thread groups, pop-out thread windows, subagents panel, voice notes, terminal browser links, broadcast mode, `/fork`, and major Windows/UI/network performance improvements).
- Retired **Antigravity Usage Limits** and **1-Hour Local Voice Dictation** patches — both are now supported natively in upstream `v0.1.17` (per-profile Antigravity limits and uncapped voice dictation).
- Retired **Tools & Skills** patch in favor of upstream's native `Settings → Tools` MCP management and `:skill` expansion.
- Locked desktop updater track to Stable and adapted `ElectronUpdater` to `electron-updater` 6.8.9.

### Downloads

Builds are unsigned.
