// Phase 1 — Provisioning automatique
// Creates Chatwoot inbox + RAG collection when a new pro signs up

import { logger } from "../logger.js";
import type { CreateTenantRequest, CreateTenantResponse } from "./types.js";

// TODO Phase 1: Implement full provisioning pipeline
// 1. Create Chatwoot inbox
// 2. Configure widget
// 3. Insert tenant_config
// 4. Ingest initial RAG data
// 5. Return widget script

export async function provisionTenant(
  _request: CreateTenantRequest
): Promise<CreateTenantResponse> {
  logger.info("Tenant provisioning not yet implemented (Phase 1)");
  throw new Error("Not implemented — Phase 1");
}
