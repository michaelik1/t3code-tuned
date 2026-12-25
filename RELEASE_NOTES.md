## Based on upstream stable [{{UPSTREAM_TAG}}](https://github.com/pingdotgg/t3code/releases/tag/{{UPSTREAM_TAG}})

### Included patches

- **Custom Updater** — patch versioning, auto-updates locked to Stable, and CLI/SSH installs from `michaelik1/t3code-tuned`.
- **Usage Limits MCP Tool** — adds `t3_usage_limits` to built-in T3 MCP with live provider/hub quota refresh.
- **Telemetry Disabled** — permanently disables PostHog (`ingest.t3.codes`) analytics, owner/provider ID harvesting, and T3 Connect Axiom relay tracing.
- **Codex Shadow Home Fix** — prevents startup failures and config desync on Windows when using multiple Codex accounts.
- **Codex WindowsApps Auto-Repair** — automatically updates stale `WindowsApps\OpenAI.Codex_*` paths in Codex config and bundled plugin manifests on Windows so Computer Use / Skydive (`cua_repl`, `node_repl`) keep working after Microsoft Store updates.
- **Blue Image Chips** — restores the blue accent color on inline image attachment chips in the composer and chat timeline.
- **Unified Usage Limit Bars** — replaces chunky quota pills in Thread Details with sleek thin progress bars matching Context/CPU/Memory/Disk, adds a 1-click refresh button, defaults groups to expanded, and shows `5h · Weekly` percentages when collapsed.
- **Prompt Cache Keepalive** — adds an opt-in 5-minute warm-cache countdown and manual/automatic keepalive ping card in Thread Details with per-provider filtering (defaults to Antigravity), per-thread `Off` / `Subagents` / `Always` auto-ping modes, and background tracking while waiting on subagents.

### Changes

- Added **Prompt Cache Keepalive** (`Settings → General → Prompt cache` and Thread Details card): tracks the 5-minute warm prompt-cache window with a manual `Ping` button, per-thread `Auto-ping` mode selector (`Off` / `Subagents` / `Always`, default `Subagents`), configurable provider filter (`All providers`, `Antigravity`, `Claude`, `Codex`, etc.), lead time, consecutive ping cap, and customizable multi-line ping message.

### Downloads

Builds are unsigned.
