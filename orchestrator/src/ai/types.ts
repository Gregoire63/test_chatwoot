export type Intent =
  | "booking"
  | "pricing"
  | "faq"
  | "human_handoff"
  | "general";

export interface AiResponse {
  content: string;
  intent: Intent;
  confidence: number;
  should_escalate: boolean;
  tokens_used: number;
  latency_ms: number;
}
