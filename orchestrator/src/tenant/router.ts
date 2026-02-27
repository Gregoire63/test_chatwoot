// Phase 1 — Router multi-tenant
// Maps inbox_id -> tenant_id and orchestrates the RAG + LLM pipeline

import { logger } from "../logger.js";
import type { TenantConfig } from "./types.js";

// TODO Phase 1: Implement with real database queries
// This is a placeholder that will be completed in Phase 1

export async function resolveTenant(inboxId: number): Promise<TenantConfig | null> {
  logger.debug({ inboxId }, "Resolving tenant for inbox");

  // TODO: SELECT * FROM tenant_config WHERE chatwoot_inbox_id = $1
  return null;
}
