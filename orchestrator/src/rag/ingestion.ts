// Phase 1 — RAG ingestion pipeline
// Sweb data -> chunks -> embeddings -> pgvector

import { logger } from "../logger.js";

// TODO Phase 1: Implement full ingestion pipeline
// 1. Receive data from Sweb webhook
// 2. Chunk into ~200 token segments
// 3. Embed via Ollama nomic-embed-text
// 4. Upsert into pgvector with tenant_id

export async function ingestTenantData(
  _tenantId: string,
  _sourceType: string,
  _data: unknown
): Promise<{ vectors_created: number; time_ms: number }> {
  logger.info("Ingestion pipeline not yet implemented (Phase 1)");
  throw new Error("Not implemented — Phase 1");
}
