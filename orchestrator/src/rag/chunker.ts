import { config } from "../config/env.js";
import type { ChunkResult } from "./types.js";

// Estimation tokens pour du texte français : ~1.3 token/mot (sous-mots BPE)
function estimateTokens(text: string): number {
  return Math.ceil(text.split(/\s+/).filter(Boolean).length * 1.3);
}

// Découpe le texte en segments atomiques (paragraphes puis phrases)
function splitIntoSegments(text: string): string[] {
  return text
    .split(/\n\n+/)                           // paragraphes d'abord
    .flatMap((para) =>
      para
        .split(/(?<=[.!?])\s+/)               // puis découpe par phrase
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    );
}

export function chunkText(
  text: string,
  metadata: Record<string, unknown> = {}
): ChunkResult[] {
  const { chunkSize, chunkOverlap } = config.rag;
  const segments = splitIntoSegments(text);
  const chunks: ChunkResult[] = [];

  let window: string[] = [];   // segments dans le chunk courant
  let windowTokens = 0;

  for (const segment of segments) {
    const segTokens = estimateTokens(segment);

    // Si ajouter ce segment dépasse chunkSize et qu'on a déjà du contenu → flush
    if (windowTokens + segTokens > chunkSize && window.length > 0) {
      chunks.push({
        content: window.join(" "),
        metadata,
        token_count: windowTokens,
      });

      // Overlap : conserver les derniers segments qui rentrent dans chunkOverlap
      const overlap: string[] = [];
      let overlapTokens = 0;
      for (let i = window.length - 1; i >= 0; i--) {
        const t = estimateTokens(window[i]);
        if (overlapTokens + t > chunkOverlap) break;
        overlap.unshift(window[i]);
        overlapTokens += t;
      }

      window = overlap;
      windowTokens = overlapTokens;
    }

    window.push(segment);
    windowTokens += segTokens;
  }

  // Dernier chunk résiduel
  if (window.length > 0) {
    chunks.push({
      content: window.join(" "),
      metadata,
      token_count: windowTokens,
    });
  }

  return chunks;
}
