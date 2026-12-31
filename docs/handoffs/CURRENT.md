# Current handoff

Updated: 2026-12-31

## hardrest 0.3.0 redesign

- Repo: a08823021/hardrest-ai-agent, public, main only.
- Origin: clean-history copy of sudotsu/opend-ai main ba46a899 (MIT, LICENSE kept).
- Default provider: GripHub Router, https://griphubrouter.web.id/v1.
- Default model: gpt-6-luna. Cheapest up model on the 2026-12-26
  /api/user-usage status list: 0.3 credits per million tokens, available.
  One live tool call verified in 2.39s. Fallbacks: gpt-5.6-luna,
  deepseek-v4.1-flash.
- Plan: docs/plans/2026-12-26-hardrest-redesign.md.
- Decision: docs/decisions/2026-12-26-hardrest-identity.md.

## Done

- 2026-12-31: built-in default skills. bug-hunter skill ships with
  hardrest (src/skills.ts), loads by default in coding posture, new
  bug-hunter posture, /skills command, config "skills" and
  HARDREST_SKILLS. Bundled bug-hunter MCP server in mcp/bug-hunter
  (Go, no API key, 16 tools over Exploit-DB, Sploitus, Rapid7 DB,
  trickest/cve, PoC-in-GitHub, Nuclei, Metasploit) registers as a
  default MCP server when its binary exists; install.sh builds it
  to ~/.hardrest/bin when Go is present. Verified: 288 tests pass,
  CLI /skills and /posture smoke, McpManager connectAll lists 16
  tools and a live nuclei_cves call returns CVE-2021-44228.

- Fase 0: plan and identity decision in repo.
- Fase 1: dependency majors upgraded, hardrest identity, HARDREST_* env,
  .hardrestrc.json, GripHub provider profile, actions v6, dependabot.
- Fase 2: typed agent events, convergence checkpoint, AGENTS.md rules,
  NOT APPLIED marking, HardrestAgent name with HardrestAgent name.
- Full-screen TUI layout (--tui): header, scrollable transcript, hint line,
  status bar, input history, one-key approval. Readline stays default.
- MCP stdio client with confirm-before-run tools, and a read-only
  spawn_subagent tool with depth limit 1.
- Fase 4 and 3: banner, status line, command palette and completion,
  /model, /copy, /doctor, /resume, /export, /commands, approval always
  choice, NO_COLOR plain mode.

## Verification

- Unit and integration tests pass. Count is in the final report.
- Deterministic evals: 20/20.
- CLI smoke passes. Interactive /doctor smoke passes.

## Still open

- Native Windows sandbox backend. macOS Seatbelt is implemented but not live-verified on a Mac. Windows fails closed; use WSL.
- Promptfoo live probe rerun. It needs a provider key in the environment. The deterministic harness policy test runs in the suite.
- npm publish: skipped by owner order on 2026-12-26.
- npm audit: registry audit endpoint returns an error from this environment. No vulnerability result yet.

## Next step

Pick Windows sandbox research or a live Promptfoo run with a key. Keep one commit per unit. Keep CI green.
