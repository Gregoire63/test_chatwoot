// Phase 1 — Document chunker
// Splits documents into ~200 token chunks with 50 token overlap

import { logger } from "../logger.js";
import type { ChunkResult } from "./types.js";

// TODO Phase 1: Implement intelligent chunking
// Strategy: split by paragraph, then by sentence, with overlap

export function chunkText(
  _text: string,
  _metadata: Record<string, unknown> = {}
): ChunkResult[] {
  logger.debug("Chunker not yet implemented (Phase 1)");
  return [];
}
