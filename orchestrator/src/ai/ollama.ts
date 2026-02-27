// Phase 1 — Ollama client
// Uses OpenAI-compatible API for chat completions and embeddings

import { logger } from "../logger.js";
import { config } from "../config/env.js";

// TODO Phase 1: Implement with openai package (compatible with Ollama)
// - Chat: POST /v1/chat/completions
// - Embed: POST /v1/embeddings

export async function chatCompletion(
  _messages: { role: string; content: string }[],
  _options?: { temperature?: number; maxTokens?: number }
): Promise<string> {
  logger.debug("Ollama chat not yet implemented (Phase 1)");
  throw new Error("Not implemented — Phase 1");
}

export async function embedText(text: string): Promise<number[]> {
  logger.debug("Ollama embeddings not yet implemented (Phase 1)");
  throw new Error("Not implemented — Phase 1");
}
