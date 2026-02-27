import { query, getClient } from "../db.js";
import { embedText } from "../ai/ollama.js";
import { chunkText } from "./chunker.js";
import { logger } from "../logger.js";

// Convertit un tableau de floats en string pour pgvector : [0.1,0.2,...]
function toVectorSql(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

/**
 * Ingère un document dans le pipeline RAG :
 *   texte → chunks → embeddings → INSERT sweb_chunks
 *
 * Si un document existant avec le même doc_type et le même titre est passé
 * via existingDocId, ses anciens chunks sont d'abord supprimés.
 */
export async function ingestDocument(
  tenantSlug: string,
  docType: string,
  title: string,
  content: string,
  existingDocId?: number
): Promise<{ document_id: number; vectors_created: number; time_ms: number }> {
  const start = Date.now();

  const client = await getClient();
  try {
    await client.query("BEGIN");

    // 1. Supprimer l'ancien document si on remplace
    if (existingDocId) {
      await client.query("DELETE FROM sweb_documents WHERE id = $1 AND tenant_slug = $2", [
        existingDocId,
        tenantSlug,
      ]);
    }

    // 2. Insérer le nouveau document
    const docResult = await client.query<{ id: number }>(
      `INSERT INTO sweb_documents (tenant_slug, doc_type, title, content)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [tenantSlug, docType, title, content]
    );
    const documentId = docResult.rows[0].id;

    // 3. Découper en chunks
    const chunks = chunkText(content, { doc_type: docType, title, tenant_slug: tenantSlug });

    if (chunks.length === 0) {
      await client.query("COMMIT");
      return { document_id: documentId, vectors_created: 0, time_ms: Date.now() - start };
    }

    logger.info(
      { tenantSlug, docType, title, chunks: chunks.length },
      "Embedding chunks"
    );

    // 4. Embedder + insérer chaque chunk séquentiellement (évite de saturer Ollama)
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const embedding = await embedText(chunk.content);
      const vectorSql = toVectorSql(embedding);

      await client.query(
        `INSERT INTO sweb_chunks (document_id, tenant_slug, chunk_index, content, embedding, token_count)
         VALUES ($1, $2, $3, $4, $5::vector, $6)`,
        [documentId, tenantSlug, i, chunk.content, vectorSql, chunk.token_count]
      );
    }

    await client.query("COMMIT");

    const elapsed = Date.now() - start;
    logger.info(
      { tenantSlug, documentId, vectors_created: chunks.length, time_ms: elapsed },
      "Document ingested"
    );

    return { document_id: documentId, vectors_created: chunks.length, time_ms: elapsed };
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error({ err, tenantSlug, docType }, "Ingestion failed");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Ré-indexe tous les documents d'un tenant :
 * supprime les chunks existants et les recrée depuis le contenu source.
 */
export async function reindexTenant(
  tenantSlug: string
): Promise<{ vectors_created: number; time_ms: number }> {
  const start = Date.now();

  const docs = await query<{ id: number; doc_type: string; title: string; content: string }>(
    "SELECT id, doc_type, title, content FROM sweb_documents WHERE tenant_slug = $1 AND active = true",
    [tenantSlug]
  );

  // Supprimer tous les chunks existants
  await query("DELETE FROM sweb_chunks WHERE tenant_slug = $1", [tenantSlug]);

  let totalVectors = 0;
  for (const doc of docs.rows) {
    const chunks = chunkText(doc.content, { doc_type: doc.doc_type, title: doc.title });

    for (let i = 0; i < chunks.length; i++) {
      const embedding = await embedText(chunks[i].content);
      await query(
        `INSERT INTO sweb_chunks (document_id, tenant_slug, chunk_index, content, embedding, token_count)
         VALUES ($1, $2, $3, $4, $5::vector, $6)`,
        [doc.id, tenantSlug, i, chunks[i].content, toVectorSql(embedding), chunks[i].token_count]
      );
      totalVectors++;
    }
  }

  return { vectors_created: totalVectors, time_ms: Date.now() - start };
}
