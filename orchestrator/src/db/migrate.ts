import { query } from "../db.js";
import { logger } from "../logger.js";

const MIGRATION_SQL = `
-- pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- ── Tenants ──────────────────────────────────────────────────────────────────
-- Un tenant = un tatoueur professionnel sur la plateforme Sweb
CREATE TABLE IF NOT EXISTS sweb_tenants (
  id              serial PRIMARY KEY,
  slug            varchar(100) UNIQUE NOT NULL,
  business_name   varchar(255) NOT NULL,
  inbox_id        integer NOT NULL DEFAULT 0,
  language        varchar(10) DEFAULT 'fr',
  ai_personality  text,
  escalation_msg  text DEFAULT 'Je vais transmettre votre demande à l''artiste.',
  welcome_msg     text DEFAULT 'Bonjour ! Comment puis-je vous aider ?',
  widget_color    varchar(7) DEFAULT '#1F93FF',
  ai_enabled      boolean DEFAULT true,
  active          boolean DEFAULT true,
  created_at      timestamptz DEFAULT now(),
  updated_at      timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sweb_tenants_inbox ON sweb_tenants(inbox_id);
CREATE INDEX IF NOT EXISTS idx_sweb_tenants_slug  ON sweb_tenants(slug);

-- ── Documents ────────────────────────────────────────────────────────────────
-- Textes sources (tarifs, FAQ, bio, services) — avant découpage en chunks
CREATE TABLE IF NOT EXISTS sweb_documents (
  id          serial PRIMARY KEY,
  tenant_slug varchar(100) NOT NULL REFERENCES sweb_tenants(slug) ON DELETE CASCADE,
  doc_type    varchar(50)  NOT NULL,
  title       varchar(255) NOT NULL,
  content     text         NOT NULL,
  metadata    jsonb        DEFAULT '{}',
  active      boolean      DEFAULT true,
  created_at  timestamptz  DEFAULT now(),
  updated_at  timestamptz  DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sweb_documents_tenant ON sweb_documents(tenant_slug);

-- ── Chunks + Embeddings ──────────────────────────────────────────────────────
-- Fragments vectorisés — base de la recherche sémantique RAG
CREATE TABLE IF NOT EXISTS sweb_chunks (
  id           serial PRIMARY KEY,
  document_id  integer      NOT NULL REFERENCES sweb_documents(id) ON DELETE CASCADE,
  tenant_slug  varchar(100) NOT NULL REFERENCES sweb_tenants(slug)  ON DELETE CASCADE,
  chunk_index  integer      NOT NULL,
  content      text         NOT NULL,
  embedding    vector(768)  NOT NULL,
  token_count  integer,
  created_at   timestamptz  DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sweb_chunks_tenant   ON sweb_chunks(tenant_slug);
CREATE INDEX IF NOT EXISTS idx_sweb_chunks_document ON sweb_chunks(document_id);

-- Index IVFFlat (à activer en prod quand >= 1000 chunks sont présents)
-- CREATE INDEX IF NOT EXISTS idx_sweb_chunks_embedding ON sweb_chunks
--   USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
`;

export async function runMigrations(): Promise<void> {
  logger.info("Running database migrations...");
  try {
    await query(MIGRATION_SQL);
    logger.info("Migrations completed");
  } catch (err) {
    logger.error({ err }, "Migration failed");
    throw err;
  }
}
