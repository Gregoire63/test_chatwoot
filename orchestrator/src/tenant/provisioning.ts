import { Router, type Request, type Response } from "express";
import { query } from "../db.js";
import { chatwoot } from "../chatwoot/client.js";
import { ingestDocument, reindexTenant } from "../rag/ingestion.js";
import { invalidateTenantCache } from "./router.js";
import { logger } from "../logger.js";
import { config } from "../config/env.js";

export const tenantsRouter = Router();

// ── Helpers ──────────────────────────────────────────────────────────────────

function buildWidgetScript(websiteToken: string): string {
  const baseUrl = config.chatwoot.baseUrl;
  return `<script>
window.chatwootSettings={"position":"right","locale":"fr","type":"standard","darkMode":"auto"};
(function(d,t){var BASE_URL="${baseUrl}";var g=d.createElement(t),s=d.getElementsByTagName(t)[0];g.src=BASE_URL+"/packs/js/sdk.js";g.defer=true;g.async=true;s.parentNode.insertBefore(g,s);g.onload=function(){window.chatwootSDK.run({websiteToken:"${websiteToken}",baseUrl:BASE_URL})}})(document,"script");
</script>`;
}

// ── GET /api/tenants ─────────────────────────────────────────────────────────

tenantsRouter.get("/", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT slug, business_name, inbox_id, language, ai_enabled,
              ai_personality, widget_color, active, created_at, updated_at
       FROM sweb_tenants
       WHERE active = true
       ORDER BY created_at DESC`
    );
    res.json({ tenants: result.rows });
  } catch (err) {
    logger.error({ err }, "GET /tenants failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /api/tenants ─────────────────────────────────────────────────────────

tenantsRouter.post("/", async (req: Request, res: Response) => {
  const {
    slug,
    business_name,
    language = "fr",
    ai_personality,
    widget_color = "#1F93FF",
    welcome_msg,
    escalation_msg,
    documents = [],
  } = req.body as {
    slug: string;
    business_name: string;
    language?: string;
    ai_personality?: string;
    widget_color?: string;
    welcome_msg?: string;
    escalation_msg?: string;
    documents?: Array<{ type: string; title: string; content: string }>;
  };

  if (!slug || !business_name) {
    res.status(400).json({ error: "slug and business_name are required" });
    return;
  }

  try {
    // 1. Vérifier que le slug n'existe pas déjà
    const existing = await query("SELECT slug FROM sweb_tenants WHERE slug = $1", [slug]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: `Tenant '${slug}' already exists` });
      return;
    }

    // 2. Créer l'inbox Chatwoot (WebWidget)
    const inboxData = await chatwoot.createInbox({
      name: business_name,
      channel: {
        type: "web_widget",
        website_url: `https://sweb.fr/${slug}`,
        welcome_title: `Bienvenue chez ${business_name}`,
        welcome_tagline: "Comment puis-je vous aider ?",
      },
    }) as { id: number; name: string; website_token?: string };

    const inboxId = inboxData.id;
    const websiteToken = inboxData.website_token ?? "";

    // 3. Insérer le tenant en base
    await query(
      `INSERT INTO sweb_tenants
         (slug, business_name, inbox_id, language, ai_personality, widget_color, welcome_msg, escalation_msg)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        slug,
        business_name,
        inboxId,
        language,
        ai_personality ?? null,
        widget_color,
        welcome_msg ?? "Bonjour ! Comment puis-je vous aider ?",
        escalation_msg ?? "Je vais transmettre votre demande à l'artiste.",
      ]
    );

    logger.info({ slug, inboxId }, "Tenant created");

    // 4. Ingérer les documents initiaux (RAG)
    let totalVectors = 0;
    let totalIngestionMs = 0;
    for (const doc of documents) {
      const result = await ingestDocument(slug, doc.type, doc.title, doc.content);
      totalVectors += result.vectors_created;
      totalIngestionMs += result.time_ms;
    }

    const widgetScript = buildWidgetScript(websiteToken);

    res.status(201).json({
      tenant_id: slug,
      chatwoot_inbox_id: inboxId,
      widget_token: websiteToken,
      widget_script: widgetScript,
      rag_status: {
        vectors_created: totalVectors,
        ingestion_time_ms: totalIngestionMs,
      },
    });
  } catch (err) {
    logger.error({ err, slug }, "POST /tenants failed");
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/tenants/:slug ────────────────────────────────────────────────────

tenantsRouter.get("/:slug", async (req: Request, res: Response) => {
  const { slug } = req.params;
  try {
    const result = await query(
      `SELECT t.*, COUNT(c.id) AS chunk_count
       FROM sweb_tenants t
       LEFT JOIN sweb_chunks c ON c.tenant_slug = t.slug
       WHERE t.slug = $1
       GROUP BY t.id`,
      [slug]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: "Tenant not found" });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    logger.error({ err, slug }, "GET /tenants/:slug failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PATCH /api/tenants/:slug ──────────────────────────────────────────────────

tenantsRouter.patch("/:slug", async (req: Request, res: Response) => {
  const { slug } = req.params;
  const { business_name, language, ai_personality, widget_color, welcome_msg, escalation_msg, ai_enabled } =
    req.body as Partial<{
      business_name: string;
      language: string;
      ai_personality: string;
      widget_color: string;
      welcome_msg: string;
      escalation_msg: string;
      ai_enabled: boolean;
    }>;

  try {
    const result = await query(
      `UPDATE sweb_tenants SET
         business_name  = COALESCE($2, business_name),
         language       = COALESCE($3, language),
         ai_personality = COALESCE($4, ai_personality),
         widget_color   = COALESCE($5, widget_color),
         welcome_msg    = COALESCE($6, welcome_msg),
         escalation_msg = COALESCE($7, escalation_msg),
         ai_enabled     = COALESCE($8, ai_enabled),
         updated_at     = now()
       WHERE slug = $1
       RETURNING *`,
      [slug, business_name, language, ai_personality, widget_color, welcome_msg, escalation_msg, ai_enabled]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: "Tenant not found" });
      return;
    }

    // Invalider le cache pour forcer un rechargement
    const row = result.rows[0] as { inbox_id: number };
    invalidateTenantCache(row.inbox_id);

    res.json(result.rows[0]);
  } catch (err) {
    logger.error({ err, slug }, "PATCH /tenants/:slug failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── DELETE /api/tenants/:slug ─────────────────────────────────────────────────

tenantsRouter.delete("/:slug", async (req: Request, res: Response) => {
  const { slug } = req.params;
  try {
    const result = await query(
      "UPDATE sweb_tenants SET active = false, updated_at = now() WHERE slug = $1 RETURNING inbox_id",
      [slug]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: "Tenant not found" });
      return;
    }
    invalidateTenantCache((result.rows[0] as { inbox_id: number }).inbox_id);
    res.json({ message: `Tenant '${slug}' deactivated` });
  } catch (err) {
    logger.error({ err, slug }, "DELETE /tenants/:slug failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /api/tenants/:slug/documents ─────────────────────────────────────────

tenantsRouter.get("/:slug/documents", async (req: Request, res: Response) => {
  const { slug } = req.params;
  try {
    const result = await query(
      `SELECT d.id, d.doc_type, d.title, d.active, d.created_at, d.updated_at,
              COUNT(c.id) AS chunk_count
       FROM sweb_documents d
       LEFT JOIN sweb_chunks c ON c.document_id = d.id
       WHERE d.tenant_slug = $1
       GROUP BY d.id
       ORDER BY d.created_at DESC`,
      [slug]
    );
    res.json({ documents: result.rows });
  } catch (err) {
    logger.error({ err, slug }, "GET /tenants/:slug/documents failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /api/tenants/:slug/documents ────────────────────────────────────────

tenantsRouter.post("/:slug/documents", async (req: Request, res: Response) => {
  const slug = String(req.params.slug);
  const { type, title, content } = req.body as {
    type: string;
    title: string;
    content: string;
  };

  if (!type || !title || !content) {
    res.status(400).json({ error: "type, title and content are required" });
    return;
  }

  try {
    const result = await ingestDocument(slug, type, title, content);
    res.status(201).json({
      document_id: result.document_id,
      vectors_created: result.vectors_created,
      ingestion_time_ms: result.time_ms,
    });
  } catch (err) {
    logger.error({ err, slug, type }, "POST /tenants/:slug/documents failed");
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── DELETE /api/tenants/:slug/documents/:id ───────────────────────────────────

tenantsRouter.delete("/:slug/documents/:id", async (req: Request, res: Response) => {
  const { slug, id } = req.params;
  try {
    const result = await query(
      "DELETE FROM sweb_documents WHERE id = $1 AND tenant_slug = $2 RETURNING id",
      [id, slug]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: "Document not found" });
      return;
    }
    res.json({ message: `Document ${id} deleted` });
  } catch (err) {
    logger.error({ err, slug, id }, "DELETE /tenants/:slug/documents/:id failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /api/tenants/:slug/reindex ──────────────────────────────────────────

tenantsRouter.post("/:slug/reindex", async (req: Request, res: Response) => {
  const slug = String(req.params.slug);
  try {
    logger.info({ slug }, "Starting reindex");
    const result = await reindexTenant(slug);
    res.json({
      message: "Reindex complete",
      vectors_created: result.vectors_created,
      time_ms: result.time_ms,
    });
  } catch (err) {
    logger.error({ err, slug }, "POST /tenants/:slug/reindex failed");
    res.status(500).json({ error: (err as Error).message });
  }
});
