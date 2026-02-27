# 09 — Plan Phase 1 — Orchestration Multi-Tenant

> Plan technique detaille pour implementer le pipeline IA complet avec isolation multi-tenant.

---

## 1. Objectifs Phase 1

| # | Objectif | Critere de succes |
|---|---------|-------------------|
| P1.1 | Pipeline IA fonctionnel | Message → Intent → RAG → LLM → Reponse en < 10s (CPU) |
| P1.2 | Multi-tenant isole | Aucune fuite de donnees entre tenants (verifie par tests) |
| P1.3 | Provisioning automatise | API REST pour CRUD tenants + ingestion RAG |
| P1.4 | Escalade humaine | Detournement automatique vers un agent quand le bot ne sait pas |
| P1.5 | Intent routing | Reponses differentes selon l'intention (tarifs, rdv, FAQ, etc.) |

## 2. Schema de donnees multi-tenant

### Nouvelles tables (dans la DB `chatwoot`)

```sql
-- ═══════════════════════════════════════════════════════════
-- TENANTS — Un tenant = un tatoueur professionnel
-- ═══════════════════════════════════════════════════════════
CREATE TABLE sweb_tenants (
    id              serial PRIMARY KEY,
    slug            varchar(100) UNIQUE NOT NULL,    -- "ink-studio-paris"
    business_name   varchar(255) NOT NULL,           -- "Ink Studio Paris"
    inbox_id        integer NOT NULL,                -- FK → chatwoot inboxes
    owner_email     varchar(255),
    language        varchar(10) DEFAULT 'fr',
    ai_personality  text,                            -- "Decontracte et passionné"
    escalation_msg  text DEFAULT 'Je transfere votre demande a l artiste.',
    welcome_msg     text DEFAULT 'Bonjour ! Comment puis-je vous aider ?',
    active          boolean DEFAULT true,
    created_at      timestamptz DEFAULT now(),
    updated_at      timestamptz DEFAULT now()
);

CREATE INDEX idx_sweb_tenants_inbox ON sweb_tenants(inbox_id);
CREATE INDEX idx_sweb_tenants_slug ON sweb_tenants(slug);

-- ═══════════════════════════════════════════════════════════
-- DOCUMENTS — Textes sources du tenant (FAQ, tarifs, bio, etc.)
-- ═══════════════════════════════════════════════════════════
CREATE TABLE sweb_documents (
    id              serial PRIMARY KEY,
    tenant_id       integer NOT NULL REFERENCES sweb_tenants(id) ON DELETE CASCADE,
    doc_type        varchar(50) NOT NULL,            -- "faq", "pricing", "services", "bio"
    title           varchar(255) NOT NULL,           -- "Tarifs tatouage"
    content         text NOT NULL,                   -- Contenu brut
    metadata        jsonb DEFAULT '{}',              -- Donnees supplementaires
    active          boolean DEFAULT true,
    created_at      timestamptz DEFAULT now(),
    updated_at      timestamptz DEFAULT now()
);

CREATE INDEX idx_sweb_documents_tenant ON sweb_documents(tenant_id);

-- ═══════════════════════════════════════════════════════════
-- CHUNKS — Fragments de documents (pour le RAG)
-- ═══════════════════════════════════════════════════════════
CREATE TABLE sweb_chunks (
    id              serial PRIMARY KEY,
    document_id     integer NOT NULL REFERENCES sweb_documents(id) ON DELETE CASCADE,
    tenant_id       integer NOT NULL REFERENCES sweb_tenants(id) ON DELETE CASCADE,
    chunk_index     integer NOT NULL,                -- Position dans le document
    content         text NOT NULL,                   -- Texte du chunk
    embedding       vector(768) NOT NULL,            -- nomic-embed-text = 768 dims
    token_count     integer,
    created_at      timestamptz DEFAULT now()
);

CREATE INDEX idx_sweb_chunks_tenant ON sweb_chunks(tenant_id);
CREATE INDEX idx_sweb_chunks_document ON sweb_chunks(document_id);

-- Index IVFFlat pour la recherche vectorielle rapide
-- A creer APRES avoir insere les premieres donnees (min ~1000 chunks)
-- CREATE INDEX idx_sweb_chunks_embedding ON sweb_chunks
--   USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

### Isolation multi-tenant

La securite est assuree par le `WHERE tenant_id = $1` dans toutes les requetes :

```sql
-- Recherche RAG isolee par tenant
SELECT content, 1 - (embedding <=> $1) AS similarity
FROM sweb_chunks
WHERE tenant_id = $2           -- ← isolation
  AND (1 - (embedding <=> $1)) > 0.7
ORDER BY similarity DESC
LIMIT 5;
```

## 3. Composants a implementer

### 3.1 Tenant Router — `src/tenant/router.ts`

Mapping `inbox_id` → `Tenant`. Cache en memoire avec TTL.

```typescript
// Pseudo-code
export async function getTenantByInbox(inboxId: number): Promise<Tenant | null> {
  // 1. Check cache (Map<inboxId, Tenant>)
  // 2. Si miss : SELECT * FROM sweb_tenants WHERE inbox_id = $1
  // 3. Stocker en cache (TTL 5 min)
  // 4. Retourner le tenant ou null
}
```

### 3.2 Provisioning API — `src/tenant/provisioning.ts`

CRUD complet pour les tenants + ingestion RAG :

| Route | Methode | Description |
|-------|---------|-------------|
| `/api/tenants` | GET | Liste tous les tenants |
| `/api/tenants` | POST | Cree un tenant (+ inbox Chatwoot) |
| `/api/tenants/:slug` | GET | Detail d'un tenant |
| `/api/tenants/:slug` | PATCH | Modifie un tenant |
| `/api/tenants/:slug` | DELETE | Desactive un tenant |
| `/api/tenants/:slug/documents` | GET | Liste les documents |
| `/api/tenants/:slug/documents` | POST | Ajoute un document (+ vectorise) |
| `/api/tenants/:slug/documents/:id` | DELETE | Supprime un document (+ chunks) |
| `/api/tenants/:slug/reindex` | POST | Re-vectorise tous les documents |

### 3.3 RAG Pipeline — `src/rag/`

#### Ingestion (`ingestion.ts`)

```
Document texte
  │
  ├─ Chunker : decoupe en fragments de ~200 tokens avec overlap 50
  │    → ["Nos tarifs pour un tatouage...", "Pour les grandes pieces...", ...]
  │
  ├─ Embeddings : nomic-embed-text via Ollama
  │    → [[0.01, -0.04, ...], [0.02, 0.03, ...], ...]
  │
  └─ Stockage : INSERT INTO sweb_chunks (tenant_id, content, embedding, ...)
```

#### Retrieval (`retrieval.ts`)

```
Question utilisateur : "Combien coute un tatouage geometrique ?"
  │
  ├─ Embed la question → [0.03, -0.01, ...]
  │
  ├─ Recherche pgvector (cosine similarity, filtre tenant_id)
  │    SELECT content, 1 - (embedding <=> $1) AS score
  │    FROM sweb_chunks WHERE tenant_id = $2 AND score > 0.7
  │    ORDER BY score DESC LIMIT 5
  │
  └─ Retourne les chunks les plus pertinents
       → "Tatouage geometrique : 150-300€ selon taille et complexite..."
```

### 3.4 Client Ollama — `src/ai/ollama.ts`

Utilise le SDK OpenAI avec `baseURL` pointant vers Ollama :

```typescript
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: config.ollama.baseUrl + "/v1",
  apiKey: "ollama",
});

export async function chatCompletion(
  messages: { role: string; content: string }[],
  options?: { temperature?: number; maxTokens?: number }
): Promise<string> {
  const response = await client.chat.completions.create({
    model: config.ollama.chatModel,   // "qwen3:8b"
    messages,
    temperature: options?.temperature ?? 0.7,
    max_tokens: options?.maxTokens ?? 500,
  });
  return response.choices[0].message.content || "";
}

export async function embedText(text: string): Promise<number[]> {
  const response = await client.embeddings.create({
    model: config.ollama.embedModel,  // "nomic-embed-text"
    input: text,
  });
  return response.data[0].embedding;
}
```

### 3.5 Pipeline complet — handler `message_created`

```typescript
onChatwootEvent("message_created", async (payload) => {
  // Filtres anti-boucle
  if (payload.message_type !== "incoming") return;
  if (payload.private) return;

  const content = payload.content || "";
  const conversationId = payload.conversation!.id;
  const inboxId = payload.inbox!.id;

  // 1. Identifier le tenant
  const tenant = await getTenantByInbox(inboxId);
  if (!tenant) {
    logger.warn({ inboxId }, "No tenant for inbox");
    return;
  }

  // 2. Detecter l'intention
  const intent = detectIntent(content);

  // 3. Escalade humaine ?
  if (intent === "human_handoff") {
    await chatwoot.sendMessage(conversationId, tenant.escalationMsg);
    await chatwoot.addLabel(conversationId, "escalade_humaine");
    return;
  }

  // 4. Recherche RAG
  const ragResults = await retrieveContext(tenant.id, content);
  const ragContext = ragResults.map(r => r.content).join("\n\n");

  // 5. Generer la reponse
  const systemPrompt = buildSystemPrompt({
    businessName: tenant.businessName,
    language: tenant.language,
    escalationMessage: tenant.escalationMsg,
    aiPersonality: tenant.aiPersonality,
    ragContext: ragContext || "Aucune information trouvee.",
  });

  const response = await chatCompletion([
    { role: "system", content: systemPrompt },
    { role: "user", content },
  ]);

  // 6. Envoyer la reponse dans Chatwoot
  await chatwoot.sendMessage(conversationId, response);

  // 7. Note privee pour l'agent (debug)
  await chatwoot.sendPrivateNote(conversationId,
    `[Bot] Intent: ${intent} | RAG: ${ragResults.length} chunks | Tenant: ${tenant.slug}`
  );
});
```

## 4. Ordre d'implementation

| Etape | Fichiers | Dependance | Estimation |
|-------|----------|------------|------------|
| 1 | Migration SQL (tables sweb_*) | — | 0.5j |
| 2 | `ai/ollama.ts` (chat + embed) | — | 0.5j |
| 3 | `rag/chunker.ts` | — | 0.5j |
| 4 | `rag/ingestion.ts` | ollama.ts, chunker | 1j |
| 5 | `rag/retrieval.ts` | ollama.ts | 0.5j |
| 6 | `tenant/router.ts` | SQL tables | 0.5j |
| 7 | `tenant/provisioning.ts` (API) | router, ingestion | 2j |
| 8 | Pipeline handler complet | tout | 1.5j |
| 9 | `seed-dev-data.sh` (donnees test) | provisioning API | 1j |
| 10 | Tests E2E | tout | 1.5j |
| **Total** | | | **~9.5j** |

## 5. Donnees de test (seed)

Le script `scripts/seed-dev-data.sh` creera :

### Tenant 1 : "Ink Studio Paris"

```json
{
  "slug": "ink-studio-paris",
  "business_name": "Ink Studio Paris",
  "language": "fr",
  "ai_personality": "Chaleureux et passionné par l'art du tatouage",
  "documents": [
    {
      "type": "pricing",
      "title": "Tarifs",
      "content": "Tatouage minimaliste (5-10 cm) : 80-150€\nTatouage moyen (10-20 cm) : 150-350€\nTatouage large (20+ cm) : 350-800€\nSleeve complet : 1500-3000€\nRetouche (< 1 an) : gratuit\nRetouche (> 1 an) : 50€"
    },
    {
      "type": "faq",
      "title": "FAQ",
      "content": "Arrhes : 30% du montant total a la reservation\nAnnulation : remboursement si > 48h avant le rdv\nCicatrisation : 2-4 semaines, crème cicatrisante fournie\nAge minimum : 18 ans (16 ans avec accord parental)\nDurée séance : 1h minimum, 5h maximum"
    },
    {
      "type": "services",
      "title": "Services",
      "content": "Styles : géométrique, floral, réaliste, old school, dotwork, lettering\nZones : bras, avant-bras, dos, épaule, cheville, côtes, nuque\nConsultation gratuite sur rendez-vous\nDevis personnalisé sous 48h"
    }
  ]
}
```

### Tenant 2 : "Atelier Nomade"

```json
{
  "slug": "atelier-nomade",
  "business_name": "Atelier Nomade Tattoo",
  "language": "fr",
  "ai_personality": "Artistique et zen, inspiré par la nature",
  "documents": [
    {
      "type": "pricing",
      "title": "Tarifs",
      "content": "Flash tattoo (catalogue) : 100-200€\nCustom petit (< 10 cm) : 150-250€\nCustom moyen (10-25 cm) : 250-600€\nProjet large : sur devis\nDessin sur-mesure : inclus dans le tarif"
    },
    {
      "type": "faq",
      "title": "FAQ",
      "content": "Spécialité : botanique, faune, mandalas\nEncres : vegan et certifiées UE\nHygiène : matériel stérile à usage unique\nPreparation : ne pas boire d'alcool 24h avant"
    }
  ]
}
```

## 6. Tests de validation Phase 1

| # | Test | Validation |
|---|------|-----------|
| T1 | Creer un tenant via API | POST /api/tenants → 201, inbox Chatwoot cree |
| T2 | Ingerer un document | POST /api/tenants/:slug/documents → chunks vectorises en DB |
| T3 | Question sur les tarifs | Message "prix" → reponse avec tarifs du bon tenant |
| T4 | Question hors contexte | Message "meteo" → message d'escalade |
| T5 | Isolation tenant | Tenant A ne voit pas les donnees du Tenant B |
| T6 | Escalade humaine | Message "parler a un humain" → label + message escalade |
| T7 | Pipeline complet | Message → Intent → RAG → LLM → Reponse < 10s |
| T8 | Conversation multi-tours | 3 messages consecutifs, contexte maintenu |
