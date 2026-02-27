import OpenAI from "openai";
import { config } from "../config/env.js";
import { logger } from "../logger.js";

// Ollama expose un endpoint compatible OpenAI — on réutilise le même SDK
const client = new OpenAI({
  baseURL: `${config.ollama.baseUrl}/v1`,
  apiKey: "ollama", // Ollama n'exige pas de vraie clé
});

// Qwen3-8B peut émettre des blocs <think>...</think> (mode thinking).
// On les supprime pour ne retourner que la réponse finale.
function stripThinkingTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

export async function chatCompletion(
  messages: { role: string; content: string }[],
  options?: { temperature?: number; maxTokens?: number }
): Promise<string> {
  const start = Date.now();
  logger.debug({ model: config.ollama.chatModel, messages: messages.length }, "LLM request");

  const response = await client.chat.completions.create({
    model: config.ollama.chatModel,
    messages: messages as OpenAI.Chat.ChatCompletionMessageParam[],
    temperature: options?.temperature ?? 0.7,
    max_tokens: options?.maxTokens ?? 500,
  });

  const raw = response.choices[0]?.message?.content ?? "";
  const content = stripThinkingTags(raw);

  logger.debug(
    { latency_ms: Date.now() - start, tokens: response.usage?.total_tokens },
    "LLM response"
  );

  return content;
}

export async function embedText(text: string): Promise<number[]> {
  const response = await client.embeddings.create({
    model: config.ollama.embedModel,
    input: text,
  });

  const embedding = response.data[0]?.embedding;
  if (!embedding || embedding.length === 0) {
    throw new Error("Empty embedding returned by Ollama");
  }

  return embedding;
}
