// Phase 1 — RAG retrieval
// Semantic search in pgvector filtered by tenant_id

import { logger } from "../logger.js";
import type { RagResult } from "./types.js";

// TODO Phase 1: Implement vector search
// 1. Embed the query via Ollama
// 2. SELECT ... WHERE tenant_id = $1 ORDER BY embedding <=> $2 LIMIT $3
// 3. Filter by similarity threshold (> 0.7)

export async function retrieveContext(
  _tenantId: string,
  _query: string,
  _topK: number = 5
): Promise<RagResult[]> {
  logger.debug("Retrieval not yet implemented (Phase 1)");
  return [];
}
