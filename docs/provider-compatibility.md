# Provider compatibility contract

Provider support is evidence-based, not inferred from an “OpenAI-compatible” label.

| Profile | Authentication | Request behavior | Context budget | Verification |
|---|---|---|---:|---|
| GripHub Router | API key required | Streaming tools, usage chunks, model status and pricing at /api/user-usage | Default: 128,000 | Live tool call verified 2026-12-26 (gpt-6-luna) |
| Local endpoint | No key required on loopback | Streaming tools | Default: 32,768 unless configured | Mock verified |
| Generic OpenAI-compatible | Key required when remote | Conservative common request shape; no provider extensions | Default: 32,768 unless configured | Experimental/unverified |
| Deterministic mock | No secret | Scripted local behavior | Fixture-defined | Automated |

The CLI parses the base URL and matches exact hostnames; a hostname merely containing the router domain is not treated as GripHub Router. Every remote profile displays that prompts and tool results leave the machine. Local loopback profiles are labeled local.

A profile is not advertised as supported until it passes tool calls, usage handling, cancellation, retry/fault behavior, summarization, authentication, malformed arguments, and near-context recovery through the live harness. `npm run eval:live` refuses to run without an explicit profile and its normal environment configuration.
