// Typed agent events. The core emits these; the UI renders them.
// The core never writes to the terminal directly through this channel.

export type AgentEvent =
  | { type: 'turn-start'; model: string; provider: string }
  | { type: 'round-start'; round: number; maxRounds: number }
  | { type: 'thinking'; text: string }
  | { type: 'content'; text: string }
  | { type: 'tool-start'; name: string; args: unknown }
  | { type: 'tool-end'; name: string; result: string; applied: boolean }
  | { type: 'notice'; message: string }
  | { type: 'turn-end'; content: string; rounds: number };

export type AgentEventHandler = (event: AgentEvent) => void;
