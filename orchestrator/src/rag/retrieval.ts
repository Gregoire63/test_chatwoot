import { query } from "../db.js";
import { embedText } from "../ai/ollama.js";
import { config } from "../config/env.js";
import { logger } from "../logger.js";
import type { RagResult } from "./types.js";

function toVectorSql(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

/**
 * Recherche sémantique dans les chunks du tenant.
 * Retourne les topK chunks les plus proches de la requête,
 * filtrés par similarité cosinus > similarityThreshold.
 */
export async function retrieveContext(
  tenantSlug: string,
  userQuery: string,
  topK: number = config.rag.topK
): Promise<RagResult[]> {
  const start = Date.now();

  // 1. Vectoriser la question
  const queryEmbedding = await embedText(userQuery);
  const vectorSql = toVectorSql(queryEmbedding);

  // 2. Recherche cosinus dans pgvector — isolée par tenant_slug
  const result = await query<{
    content: string;
    metadata: Record<string, unknown>;
    source_type: string;
    similarity: number;
  }>(
    `SELECT
       c.content,
       d.metadata,
       d.doc_type AS source_type,
       1 - (c.embedding <=> $1::vector) AS similarity
     FROM sweb_chunks c
     JOIN sweb_documents d ON d.id = c.document_id
     WHERE c.tenant_slug = $2
       AND (1 - (c.embedding <=> $1::vector)) > $3
     ORDER BY similarity DESC
     LIMIT $4`,
    [vectorSql, tenantSlug, config.rag.similarityThreshold, topK]
  );

  logger.debug(
    { tenantSlug, query: userQuery.slice(0, 60), results: result.rows.length, latency_ms: Date.now() - start },
    "RAG retrieval"
  );

  return result.rows.map((row) => ({
    content: row.content,
    metadata: row.metadata ?? {},
    similarity: row.similarity,
    source_type: row.source_type,
  }));
}
