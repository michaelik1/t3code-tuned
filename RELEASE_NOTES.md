## Based on upstream stable [{{UPSTREAM_TAG}}](https://github.com/pingdotgg/t3code/releases/tag/{{UPSTREAM_TAG}})

### Included patches

- **Custom Updater** — patch versioning, auto-updates locked to Stable, and CLI/SSH installs from `michaelik1/t3code-tuned`.
- **Usage Limits MCP Tool** — adds `t3_usage_limits` to built-in T3 MCP with live provider/hub quota refresh.
- **Telemetry Disabled** — permanently disables PostHog (`ingest.t3.codes`) analytics, owner/provider ID harvesting, and T3 Connect Axiom relay tracing.
- **Codex Shadow Home Fix** — prevents startup failures and config desync on Windows when using multiple Codex accounts.
- **Codex WindowsApps Auto-Repair** — automatically updates stale `WindowsApps\OpenAI.Codex_*` paths in Codex config and bundled plugin manifests on Windows so Computer Use / Skydive (`cua_repl`, `node_repl`) keep working after Microsoft Store updates.
- **Blue Image Chips** — restores the blue accent color on inline image attachment chips in the composer and chat timeline.

### Changes

- Added **Codex WindowsApps Auto-Repair** on Windows: queries the installed `OpenAI.Codex` package via Win32 registry (`advapi32.dll`) whenever a referenced `WindowsApps\OpenAI.Codex_*` folder is missing and updates `~/.codex/config.toml` and `openai-bundled` `.mcp.json` files automatically.
- Added **Blue Image Chips**: restored `kind="image"` on `ImageChipButton` so inline image attachments stand out in blue again.

### Downloads

Builds are unsigned.
