# hardrest

A local-first CLI coding agent on [GripHub Router](https://griphubrouter.web.id).
It streams reasoning while it works, previews file changes before approval,
restricts tools to the selected workspace, and runs commands inside a
network-off sandbox boundary: Bubblewrap on Linux/WSL, Seatbelt on macOS.

Default model: `gpt-6-luna`. It was the cheapest up model on the GripHub
Router status list checked 2026-12-26, at 0.3 credits per million tokens.
One live tool call was verified. Switch model with `/model <id>` or
`HARDREST_MODEL`. Generic OpenAI-compatible endpoints also work through
`HARDREST_BASE_URL`.

Node 22 or 24 is required.

## Install

One line on Linux or macOS (needs git, Node 22 or 24, and Bubblewrap on Linux):

```bash
curl -fsSL https://raw.githubusercontent.com/a08823021/hardrest-ai-agent/main/install.sh | sh
```

With the key in one line:

```bash
HARDREST_API_KEY=your-key sh -c "$(curl -fsSL https://raw.githubusercontent.com/a08823021/hardrest-ai-agent/main/install.sh)"
```

The installer clones to `~/.hardrest/app`, builds, and links `hardrest`
into `~/.local/bin`. Run it again to update.

Set your key once:

```bash
mkdir -p ~/.hardrest
echo "HARDREST_API_KEY=your-key" > ~/.hardrest/.env
```

From source:

```bash
git clone https://github.com/a08823021/hardrest-ai-agent && cd hardrest-ai-agent
npm install
npm run build
node dist/index.js
```

## Use

```bash
hardrest                 # interactive readline UI
hardrest --tui           # full-screen TUI layout
hardrest exec "fix the failing test"   # one-shot, non-interactive
```

Full-screen TUI: header bar, scrollable transcript (PgUp/PgDn), command
hint line, status bar, editable input with history, one-key approval.

Useful commands: `/doctor` checks provider and sandbox. `/mcp` lists MCP
tools. `/commands` lists commands. `/copy` copies the last answer.
`/resume` loads the last session. `/export` writes the conversation to
markdown. `/diff` reviews changes. `/model` shows or switches the model. `/plan` toggles read-only plan mode. `/review` reviews git changes. `/image <path>` sends an image. `/search <text>` searches saved sessions. `/render` renders the last answer as markdown.

## Built-in skills

hardrest ships its own default skills. The **bug-hunter** skill is
on by default in the coding posture, and `/posture` cycles
coding → bug-hunter → raw for full hunt mode. `/skills` lists the
built-in skills and their state. Pick skills with `"skills"` in
config or `HARDREST_SKILLS` (`none` disables all defaults).

The bug-hunter skill carries its own MCP server (`mcp/bug-hunter`,
Go, no API key): CVE and PoC intel from Exploit-DB, Sploitus,
Rapid7 DB, trickest/cve, PoC-in-GitHub, Nuclei templates, and
Metasploit. install.sh builds it to `~/.hardrest/bin/bug-hunter-mcp`
when Go is present, and hardrest registers it as a default MCP
server automatically. A user-configured `bug-hunter` entry in
`mcpServers` overrides the default.

## MCP and subagents

MCP servers (stdio) plug in through `mcpServers` in `~/.hardrestrc.json`.
Their tools appear as `mcp__<server>__<tool>` and always ask before they run.
The agent can delegate read-only research to a child agent with the
`spawn_subagent` tool. The child cannot write, edit, or run commands.

## Safety model

- Tools are restricted to the selected workspace.
- File writes and commands ask first in ask mode. Bypass mode still
  confirms catastrophic commands.
- Commands run in Bubblewrap on Linux/WSL or Seatbelt on macOS, network
  off by default. The sandbox fails closed when the backend is missing.
  Native Windows has no sandbox backend: use WSL or unsafe-host.
- Checkpoints snapshot the workspace before a task. `/undo <id>` restores.
- A denied or failed mutation is reported to the model as NOT APPLIED.

## Config

Config file: `~/.hardrestrc.json`, or `./.hardrestrc.json` in a project.
The legacy `.opendrc.json` name still works as fallback. See
`.hardrestrc.example.json`. Env vars `HARDREST_API_KEY`, `HARDREST_MODEL`,
`HARDREST_BASE_URL`, `HARDREST_POSTURE`, and `HARDREST_TEMPERATURE` win
over files. Project rules load from `AGENTS.md` in the workspace root.

## Origin

hardrest started as a clean-history copy of the MIT-licensed
[sudotsu/opend-ai](https://github.com/sudotsu/opend-ai). See LICENSE.
