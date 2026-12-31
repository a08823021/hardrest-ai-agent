# Changelog

## Unreleased
- Built-in default skills: bug-hunter skill ships with hardrest, loads by default in coding posture
- New bug-hunter posture; /posture cycles coding → bug-hunter → raw; new /skills command
- Bundled bug-hunter MCP server (mcp/bug-hunter, Go, no API key) registers as a default MCP server when its binary is installed; install.sh builds it when Go is present
- Config: "skills" list and HARDREST_SKILLS env (none disables defaults)

## 2026-12-26 — hardrest 0.3.0
- Rename product to hardrest; bin `hardrest` with `opend` aliases kept
- Default provider is GripHub Router (https://griphubrouter.web.id/v1)
- Default model is gpt-6-luna, cheapest up model on the 2026-12-26 status list
- HARDREST_* env vars and .hardrestrc.json config; HARDREST_* and .opendrc.json still work
- Upgrade openai 4→7, dotenv 16→18, chalk 5→6, typescript 5→7, vitest 4→5
- Typed agent events, convergence checkpoint at round 8, AGENTS.md project rules
- Denied or failed mutations are marked NOT APPLIED
- New commands: /model, /copy, /doctor, /resume, /export, /commands
- Approval prompt gains an always-this-session choice
- NO_COLOR / HARDREST_PLAIN plain mode, command completion, status line
- Max tool rounds 50→24, command timeout 30s→60s
- MCP client over stdio: mcpServers config, namespaced tools, confirm before run
- spawn_subagent tool: read-only child agent, depth limit 1, 8 rounds max
- New command: /mcp
- Remove Venice and Ollama providers, env vars, params, and docs
- Biome lint and format, wired into CI
- Markdown render (/render), session search (/search), plan mode (/plan),
  review mode (/review), image input (/image)
- macOS Seatbelt sandbox backend; Windows stays fail-closed with WSL guidance
- install.sh one-line installer with update support
- Parallel read-only tool batches, monolith split into tool-schema and render-session
- Full-screen TUI layout with --tui / HARDREST_TUI=1: header, scrollable
  transcript, hint line, status bar, history, one-key approval

## 2026-08-29
- Prepare public npm distribution as `@sudotsu/opend-ai`, with guarded publishes, `npm install -g @sudotsu/opend-ai`, and `npx @sudotsu/opend-ai`
- Use the owner scope because npm's similarity protection rejects the unscoped `opend-ai` name

## 2026-07-12
- Add workspace-scoped file policy and fail-closed Bubblewrap command isolation
- Add provider profiles, local no-key onboarding, exact provider identity, and context-overflow recovery
- Add bounded file approval previews, Git diff visibility, checkpoints, and standard CLI flags/exec mode
- Harden sessions with private permissions, redaction, retention, and deletion
- Add deterministic evaluations and Node 22/24 Linux/Windows release gates

## 2026-07-06
- Add `/updates` and `/latest` commands backed by `CHANGELOG.md`
- Expand thinking-stream palette: URLs get blue underline, CONSTANT_CASE gets orange, CLI flags get violet
- Remove italic from thinking text — dim gray only, no italic
- Add three new render tests covering url / constant / flag token matching

## 2026-07-05
- Bump vitest 2.1.9 → 4.1.10, resolves esbuild CVE GHSA-67mh-4wv8-2f99
- Zero vulnerabilities after npm audit

## 2026-07-04
- Add semantic color highlighting to thinking stream (paths=green, tools=cyan, quotes=pink, numbers=amber)
- Add custom animated spinner with on-brand phrases and brightness wave
- Add auto-save-on-exit across all exit paths (SIGINT, readline close, natural exit)
- Fix confirm prompt bug where "yy" was accepted as yes (rl.question pattern)

## 2026-07-03
- Add session management: /save, /load, /sessions
- Add /posture toggle (coding ⇄ raw system prompt)
- Add /thinking toggle to show or hide the reasoning panel
- Add token usage tracking and /usage command
- Add config hardening: temperature validation, finite-number guard, null/string → unset
