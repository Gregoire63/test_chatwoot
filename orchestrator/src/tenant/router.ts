import { query } from "../db.js";
import { config } from "../config/env.js";
import { logger } from "../logger.js";
import type { TenantConfig } from "./types.js";

// Cache en mémoire : inbox_id → { tenant, expiresAt }
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const cache = new Map<number, { tenant: TenantConfig; expiresAt: number }>();

interface TenantRow {
  slug: string;
  inbox_id: number;
  business_name: string;
  language: string;
  ai_enabled: boolean;
  ai_personality: string | null;
  escalation_msg: string;
  welcome_msg: string;
  widget_color: string;
  created_at: Date;
  updated_at: Date;
}

function rowToTenantConfig(row: TenantRow): TenantConfig {
  return {
    tenant_id: row.slug,
    chatwoot_inbox_id: row.inbox_id,
    chatwoot_account_id: parseInt(config.chatwoot.accountId),
    business_name: row.business_name,
    language: row.language,
    ai_enabled: row.ai_enabled,
    ai_personality: row.ai_personality,
    escalation_message: row.escalation_msg,
    // welcome_msg est disponible dans la row mais pas dans TenantConfig —
    // on l'expose via une propriété étendue utilisée dans handler.ts
    widget_color: row.widget_color,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Résout un inbox_id en TenantConfig.
 * Résultat mis en cache 5 minutes pour éviter les requêtes DB répétées.
 */
export async function resolveTenant(inboxId: number): Promise<(TenantConfig & { welcome_msg: string }) | null> {
  const now = Date.now();

  // Vérification cache
  const cached = cache.get(inboxId);
  if (cached && cached.expiresAt > now) {
    return cached.tenant as TenantConfig & { welcome_msg: string };
  }

  logger.debug({ inboxId }, "Resolving tenant (cache miss)");

  const result = await query<TenantRow & { welcome_msg: string }>(
    `SELECT slug, inbox_id, business_name, language, ai_enabled,
            ai_personality, escalation_msg, welcome_msg, widget_color,
            created_at, updated_at
     FROM sweb_tenants
     WHERE inbox_id = $1 AND active = true
     LIMIT 1`,
    [inboxId]
  );

  if (result.rows.length === 0) {
    logger.debug({ inboxId }, "No tenant found for inbox");
    return null;
  }

  const row = result.rows[0];
  const tenant = {
    ...rowToTenantConfig(row),
    welcome_msg: row.welcome_msg,
  };

  cache.set(inboxId, { tenant, expiresAt: now + CACHE_TTL_MS });
  logger.debug({ inboxId, slug: tenant.tenant_id }, "Tenant resolved and cached");

  return tenant;
}

/**
 * Invalide le cache pour un inbox spécifique (après update de la config d'un tenant)
 * ou vide tout le cache si aucun inboxId n'est passé.
 */
export function invalidateTenantCache(inboxId?: number): void {
  if (inboxId !== undefined) {
    cache.delete(inboxId);
    logger.debug({ inboxId }, "Tenant cache invalidated");
  } else {
    cache.clear();
    logger.debug("Tenant cache cleared");
  }
}
