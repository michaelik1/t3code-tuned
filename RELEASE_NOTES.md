## Based on upstream stable [{{UPSTREAM_TAG}}](https://github.com/pingdotgg/t3code/releases/tag/{{UPSTREAM_TAG}})

### Included patches

- **Custom Updater** — patch versioning, auto-updates locked to Stable, and CLI/SSH installs from `michaelik1/t3code-tuned`.
- **Usage Limits MCP Tool** — adds `t3_usage_limits` to built-in T3 MCP with live provider/hub quota refresh.
- **Telemetry Disabled** — permanently disables PostHog (`ingest.t3.codes`) analytics, owner/provider ID harvesting, and T3 Connect Axiom relay tracing.
- **Codex Shadow Home Fix** — prevents startup failures and config desync on Windows when using multiple Codex accounts.
- **Codex WindowsApps Auto-Repair** — automatically updates stale `WindowsApps\OpenAI.Codex_*` paths in Codex config and bundled plugin manifests on Windows so Computer Use / Skydive (`cua_repl`, `node_repl`) keep working after Microsoft Store updates.
- **Blue Image Chips** — restores the blue accent color on inline image attachment chips in the composer and chat timeline.
- **Unified Usage Limit Bars** — replaces chunky quota pills in Thread Details with sleek thin progress bars matching Context/CPU/Memory/Disk, adds a 1-click refresh button, defaults groups to expanded, and shows `5h · Weekly` percentages when collapsed.

### Changes

- Added **Unified Usage Limit Bars** in Thread Details: restores native `UsageRow` thin bars with 1px pace ticks and original truncated labels, defaults usage groups to open, displays `5h · Weekly` percentages in the collapsed header, and adds a 1-click refresh button beside the collapse chevron.

### Downloads

Builds are unsigned.
