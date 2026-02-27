# Document Technique — Intégration Vercel + Railway
## Plateforme Sweb Messagerie IA — Architecture Cloud Professionnelle

> **Version** : 1.0
> **Date** : 27 février 2026
> **Statut** : Document de référence — Architecture cible
> **Périmètre** : Déploiement cloud professionnel (Next.js/Vercel + Railway + VPS GPU)

---

## Table des matières

1. [État actuel du projet](#1-état-actuel-du-projet)
2. [Analyse de viabilité — Railway + Vercel](#2-analyse-de-viabilité--railway--vercel)
3. [Architecture cible](#3-architecture-cible)
4. [Liens et connexions inter-services](#4-liens-et-connexions-inter-services)
5. [Pipeline RAG — Flux détaillé](#5-pipeline-rag--flux-détaillé)
6. [Intégration Next.js / Vercel](#6-intégration-nextjs--vercel)
7. [Services Railway](#7-services-railway)
8. [Service IA — Options et contraintes](#8-service-ia--options-et-contraintes)
9. [Sécurité et authentification](#9-sécurité-et-authentification)
10. [Capacités professionnelles](#10-capacités-professionnelles)
11. [Plan de déploiement](#11-plan-de-déploiement)
12. [Coûts estimés](#12-coûts-estimés)
13. [Risques et mitigations](#13-risques-et-mitigations)

---

## 1. État actuel du projet

### 1.1 Vue d'ensemble

Le projet `test_chatwoot` est la **Phase 0 complète** d'une plateforme de messagerie omnicanale IA destinée aux tatoueurs professionnels sur Sweb. Il s'agit d'une infrastructure self-hosted autour de **Chatwoot v3.16.0**, enrichie d'un moteur IA custom multi-tenant.

### 1.2 Ce qui est implémenté (Phase 0)

| Composant | État | Description |
|-----------|------|-------------|
| Infrastructure Docker | ✅ Complet | Chatwoot + PostgreSQL/pgvector + Redis + Ollama + Nginx |
| Orchestrateur Express | ✅ Complet | Service Node.js/TypeScript, port 3100 |
| Réception webhooks Chatwoot | ✅ Complet | Filtres anti-boucle, dispatch par événement |
| Client API Chatwoot | ✅ Complet | 14 méthodes : messages, contacts, conversations, inboxes |
| Détection d'intention (regex FR) | ✅ Complet | booking, pricing, faq, human_handoff, general |
| Système de prompts | ✅ Complet | Templates dynamiques par tenant |
| Health checks | ✅ Complet | Chatwoot + Ollama, endpoint `/api/health` |
| Logger structuré | ✅ Complet | Pino (JSON prod, pretty dev) |
| Types TypeScript complets | ✅ Complet | Tenant, RAG, AI, Chatwoot |

### 1.3 Ce qui reste à implémenter (Phase 1)

| Composant | État | Effort estimé |
|-----------|------|---------------|
| Client Ollama (chat + embeddings) | 🔴 TODO | 0.5j |
| Chunker de documents | 🔴 TODO | 0.5j |
| Pipeline d'ingestion RAG | 🔴 TODO | 1j |
| Retrieval vectoriel (pgvector) | 🔴 TODO | 0.5j |
| Tenant router (inbox → pro) | 🔴 TODO | 0.5j |
| API de provisioning (CRUD tenants) | 🔴 TODO | 2j |
| Pipeline IA complet | 🔴 TODO | 1.5j |
| Tests E2E | 🔴 TODO | 1.5j |

**Total Phase 1 restant** : ~8 jours de développement

### 1.4 Stack technique actuelle

```
Chatwoot v3.16.0    Rails 7 + Sidekiq + ActionCable
PostgreSQL 16       + extension pgvector (vecteurs 768 dimensions)
Redis 7             Cache, sessions, queues Sidekiq
Ollama              Qwen3-8B (chat) + nomic-embed-text (embeddings)
Orchestrateur       Node.js 20 / TypeScript / Express.js
```

---

## 2. Analyse de viabilité — Railway + Vercel

### 2.1 Matrice de viabilité

| Service | Vercel | Railway | VPS GPU dédié | Recommandation |
|---------|--------|---------|---------------|----------------|
| **Next.js (dashboard/app)** | ✅ Natif | 🟡 Possible | ❌ Surdimensionné | **Vercel** |
| **Orchestrateur Node.js** | 🟡 Serverless (limites timeout) | ✅ Docker/Node natif | 🟡 Possible | **Railway** |
| **Chatwoot (Rails + Sidekiq)** | ❌ Incompatible | ✅ Via Docker | ✅ Recommandé | **Railway** |
| **PostgreSQL + pgvector** | ❌ Non dispo | ✅ Plugin pgvector | ✅ Possible | **Railway** |
| **Redis** | ❌ Non dispo | ✅ Service natif | ✅ Possible | **Railway** |
| **Ollama (Qwen3-8B)** | ❌ Incompatible | ❌ Pas de GPU | ✅ Obligatoire | **VPS GPU** |

### 2.2 Contrainte critique : Ollama et le GPU

**Ollama NE PEUT PAS tourner sur Railway ni Vercel.** Raison : Qwen3-8B nécessite un GPU (8-16 Go VRAM) pour des temps de réponse < 6 secondes. Railway et Vercel n'offrent pas de GPU.

**Deux options pour le moteur IA** :

#### Option A — VPS GPU dédié (recommandé pour prod)
- Ollama tourne sur un VPS avec GPU (Hetzner, OVH, AWS g4dn)
- Coût : ~50-100 €/mois
- Avantage : zéro coût par token, données ne quittent pas l'infra, RGPD parfait
- L'Orchestrateur (Railway) appelle Ollama via HTTPS

#### Option B — API LLM externe (démarrage rapide)
- Remplacer Ollama par l'API Anthropic (Claude) ou OpenAI
- Coût : ~0.003 $/1K tokens (Claude Haiku) — estimé 5-20 €/mois pour 200 pros
- Avantage : zéro infra GPU, déploiement immédiat, plus simple
- Le code orchestrateur utilise déjà le SDK OpenAI compatible — migration triviale
- Inconvénient : coût variable, données envoyées à un tiers (non RGPD si données sensibles)

> **Recommandation** : **Option B** pour le MVP (démarrage semaines 1-4), **Option A** à partir de V1.1 quand la base de clients justifie l'infra GPU.

### 2.3 pgvector sur Railway — Confirmation de viabilité

Railway PostgreSQL supporte l'extension `pgvector` via le plugin officiel. La migration SQL des tables `sweb_tenants`, `sweb_documents`, `sweb_chunks` avec `vector(768)` est directement applicable sur Railway PostgreSQL.

```sql
-- Compatible Railway PostgreSQL
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE sweb_chunks (
  embedding vector(768) NOT NULL,
  ...
);
```

---

## 3. Architecture cible

### 3.1 Schéma global

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENTS FINAUX                          │
│     WhatsApp · Instagram DM · Live Chat · Email · Telegram      │
└─────────────────────────┬───────────────────────────────────────┘
                          │ Canaux omnicanaux
┌─────────────────────────▼───────────────────────────────────────┐
│                   RAILWAY — Services Backend                    │
│                                                                 │
│  ┌─────────────────────┐    ┌──────────────────────────────┐   │
│  │  Chatwoot v3.16     │    │   Orchestrateur Sweb         │   │
│  │  (Rails + Sidekiq)  │    │   (Node.js / TypeScript)     │   │
│  │  Port 3000          │◄───┤   Port 3100                  │   │
│  │                     │    │                              │   │
│  │  - Inbox multi-canal│    │   - Multi-tenant routing     │   │
│  │  - Dashboard agents │    │   - Intent detection         │   │
│  │  - Captain AI       │    │   - RAG retrieval            │   │
│  │  - Webhooks         ├───►│   - LLM orchestration        │   │
│  └──────────┬──────────┘    └──────────┬─────────────────┘   │
│             │                          │                        │
│  ┌──────────▼──────────┐    ┌──────────▼─────────────────┐   │
│  │  PostgreSQL 16      │    │  Redis 7                   │   │
│  │  + pgvector         │    │  (sessions, queues)        │   │
│  │                     │    │                            │   │
│  │  DB chatwoot        │    └────────────────────────────┘   │
│  │  Tables sweb_*      │                                       │
│  │  Vecteurs 768d      │                                       │
│  └─────────────────────┘                                       │
└────────────────────────────────────────────────────────────────┘
                          │
                          │ HTTPS (API REST + Webhooks)
                          │
┌─────────────────────────▼───────────────────────────────────────┐
│                      VERCEL — Frontend                          │
│                                                                 │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │              Application Next.js                        │  │
│   │                                                         │  │
│   │   - Dashboard Sweb (gestion pros, stats, monitoring)    │  │
│   │   - Storefront public des tatoueurs (widget Chatwoot)   │  │
│   │   - API Routes Next.js (proxy sécurisé vers Railway)    │  │
│   │   - Authentification (NextAuth.js / Clerk)              │  │
│   └─────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                          │
                          │ HTTPS (inférence IA)
                          │
┌─────────────────────────▼───────────────────────────────────────┐
│              VPS GPU (OU API Anthropic/OpenAI)                  │
│                                                                 │
│   Ollama + Qwen3-8B (chat)                                     │
│   Ollama + nomic-embed-text (embeddings)                        │
│                                                                 │
│   Endpoint compatible OpenAI : /v1/chat/completions             │
│                                 /v1/embeddings                  │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 Domaines et URLs de production

| Service | URL | Hébergement |
|---------|-----|-------------|
| App Next.js | `https://app.sweb.fr` | Vercel |
| Storefront pro | `https://sweb.fr/[slug]` | Vercel |
| API Orchestrateur | `https://api-orchestrator.railway.app` | Railway |
| Chatwoot Dashboard | `https://chat.sweb.fr` | Railway (via domaine custom) |
| Chatwoot Widget | `https://chat.sweb.fr/packs/js/sdk.js` | Railway |
| Ollama API | `https://ai.sweb.fr` (VPS GPU) | VPS dédié |

---

## 4. Liens et connexions inter-services

### 4.1 Connexions réseau

```
Vercel (Next.js)
  │
  ├── → Railway Orchestrateur : HTTPS POST/GET
  │     Clé : ORCHESTRATOR_API_TOKEN (header Authorization)
  │     Usage : Créer tenant, injecter documents, stats, health
  │
  ├── → Railway Chatwoot : (indirect via widget script)
  │     Le widget Chatwoot est chargé côté client depuis l'URL Railway
  │     Script : <script src="https://chat.sweb.fr/packs/js/sdk.js">
  │
  └── (jamais) → PostgreSQL / Redis (connexions DB directes côté serveur uniquement)

Railway Orchestrateur
  │
  ├── → Railway PostgreSQL : connexion pg directe
  │     DATABASE_URL = postgres://user:pass@postgres.railway.internal:5432/chatwoot
  │     Usage : SELECT/INSERT sweb_tenants, sweb_chunks (RAG)
  │
  ├── → Railway Chatwoot : HTTPS interne
  │     CHATWOOT_BASE_URL = http://chatwoot.railway.internal:3000
  │     Usage : Envoyer messages, créer inboxes, gérer contacts
  │
  ├── → VPS GPU Ollama : HTTPS externe
  │     OLLAMA_BASE_URL = https://ai.sweb.fr
  │     Usage : chat completions + embeddings
  │
  └── ← Railway Chatwoot (webhooks entrants)
        POST /webhooks/chatwoot
        Event : message_created → déclenche pipeline IA

Railway Chatwoot (Sidekiq)
  │
  ├── → Railway PostgreSQL : pg natif
  ├── → Railway Redis : sessions + queues Sidekiq
  └── → Railway Orchestrateur : POST /webhooks/chatwoot (webhook sortant)
        WEBHOOK_URL = http://orchestrateur.railway.internal:3100/webhooks/chatwoot
```

### 4.2 Variables d'environnement par service

#### Orchestrateur (Railway)

```env
NODE_ENV=production
PORT=3100

# Chatwoot (interne Railway)
CHATWOOT_BASE_URL=http://chatwoot.railway.internal:3000
CHATWOOT_API_TOKEN=<token_admin>
CHATWOOT_ACCOUNT_ID=1
CHATWOOT_WEBHOOK_SECRET=<secret_hmac>

# PostgreSQL Railway
POSTGRES_HOST=postgres.railway.internal
POSTGRES_PORT=5432
POSTGRES_DATABASE=chatwoot
POSTGRES_USERNAME=postgres
POSTGRES_PASSWORD=<password>

# Redis Railway
REDIS_URL=redis://redis.railway.internal:6379
REDIS_PASSWORD=<password>

# IA — Option A (VPS Ollama)
OLLAMA_BASE_URL=https://ai.sweb.fr
OLLAMA_CHAT_MODEL=qwen3:8b
OLLAMA_EMBED_MODEL=nomic-embed-text

# IA — Option B (Anthropic)
ANTHROPIC_API_KEY=sk-ant-...
AI_MODEL=claude-haiku-4-5-20251001

# Sécurité
ORCHESTRATOR_API_TOKEN=<token_pour_nextjs>
```

#### Next.js (Vercel)

```env
# Orchestrateur Railway
ORCHESTRATOR_URL=https://api-orchestrator.railway.app
ORCHESTRATOR_API_TOKEN=<token_partagé>

# Chatwoot (pour le widget côté client)
NEXT_PUBLIC_CHATWOOT_BASE_URL=https://chat.sweb.fr

# Auth
NEXTAUTH_SECRET=<secret>
NEXTAUTH_URL=https://app.sweb.fr

# Supabase (si base Sweb séparée) ou Railway DB
DATABASE_URL=postgres://...
```

#### Chatwoot (Railway)

```env
FRONTEND_URL=https://chat.sweb.fr
SECRET_KEY_BASE=<secret_64_chars>
POSTGRES_HOST=postgres.railway.internal
REDIS_URL=redis://redis.railway.internal:6379
ENABLE_ACCOUNT_SIGNUP=false
DEFAULT_LOCALE=fr

# Captain AI → Ollama
OPENAI_API_KEY=ollama
OPENAI_BASE_URL=https://ai.sweb.fr/v1
```

---

## 5. Pipeline RAG — Flux détaillé

### 5.1 Phase d'ingestion (quand un pro met à jour ses données)

```
App Sweb (Next.js / Vercel)
  │
  │  POST https://api-orchestrator.railway.app/api/tenants/{slug}/documents
  │  Headers: Authorization: Bearer <ORCHESTRATOR_API_TOKEN>
  │  Body: { type: "pricing", content: "Tatouage minimaliste : 80-150€..." }
  │
  ▼
Orchestrateur (Railway)
  │
  │  1. Réception du document
  │
  │  2. Chunker (src/rag/chunker.ts)
  │     "Tatouage minimaliste (5-10 cm) : 80-150€\nTatouage moyen..."
  │     → Chunk 1 : "Tatouage minimaliste (5-10 cm) : 80-150€"  (~40 tokens)
  │     → Chunk 2 : "Tatouage moyen (10-20 cm) : 150-350€"       (~35 tokens)
  │     → Chunk 3 : ...
  │     Paramètres : chunkSize=200 tokens, overlap=50 tokens
  │
  │  3. Embeddings (via Ollama OU API externe)
  │     POST https://ai.sweb.fr/v1/embeddings
  │     Body: { model: "nomic-embed-text", input: "Tatouage minimaliste..." }
  │     Réponse: { data: [{ embedding: [0.01, -0.04, ...] }] }  // 768 floats
  │
  │  4. Stockage pgvector (Railway PostgreSQL)
  │     INSERT INTO sweb_chunks
  │       (tenant_id, document_id, content, embedding, chunk_index)
  │     VALUES
  │       ('ink-studio-paris', 42, 'Tatouage minimaliste...', '[0.01,-0.04,...]', 0)
  │
  ▼
PostgreSQL Railway
  └── Table sweb_chunks mise à jour
      Index IVFFlat sur embedding (cosine ops)
```

### 5.2 Phase de retrieval (quand un client envoie un message)

```
Client (WhatsApp / Chat / Instagram)
  │  "Combien coûte un tatouage géométrique ?"
  ▼
Chatwoot (Railway)
  │  Crée le message en DB, déclenche Sidekiq
  ▼
Sidekiq → POST /webhooks/chatwoot
  │  Payload: { event: "message_created", content: "Combien coûte...", inbox: {id: 5}, ... }
  ▼
Orchestrateur (Railway) — src/chatwoot/webhook.ts
  │
  │  1. Filtres anti-boucle
  │     if (message_type !== "incoming") return   // Ignorer les messages du bot
  │     if (private) return                        // Ignorer notes internes
  │
  │  2. Tenant routing — src/tenant/router.ts
  │     inbox_id=5 → SELECT * FROM sweb_tenants WHERE inbox_id=5
  │     → Tenant: { slug: "ink-studio-paris", business_name: "Ink Studio Paris", ... }
  │
  │  3. Intent detection — src/ai/intent.ts
  │     detectIntent("Combien coûte un tatouage géométrique ?")
  │     → "pricing" (regex: /prix|tarif|combien|cout|devis|budget/)
  │
  │  4. RAG Retrieval — src/rag/retrieval.ts
  │     a. Embed la question
  │        POST https://ai.sweb.fr/v1/embeddings
  │        → query_vector: [0.03, -0.01, ...]  (768 dims)
  │
  │     b. Recherche pgvector (Railway PostgreSQL)
  │        SELECT content, 1 - (embedding <=> $query_vector) AS similarity
  │        FROM sweb_chunks
  │        WHERE tenant_id = 'ink-studio-paris'   ← isolation stricte
  │          AND (1 - (embedding <=> $query_vector)) > 0.7
  │        ORDER BY similarity DESC
  │        LIMIT 5
  │
  │        Résultats:
  │        → similarity: 0.92 | "Tatouage géométrique : 150-300€ selon taille"
  │        → similarity: 0.87 | "Consultation gratuite sur rendez-vous"
  │        → similarity: 0.81 | "Devis personnalisé sous 48h"
  │
  │  5. Construction du prompt — src/ai/prompts.ts
  │     System: "Tu es l'assistant de Ink Studio Paris...
  │              CONTEXTE : Tatouage géométrique : 150-300€..."
  │     User: "Combien coûte un tatouage géométrique ?"
  │
  │  6. Génération LLM
  │     POST https://ai.sweb.fr/v1/chat/completions
  │     Body: { model: "qwen3:8b", messages: [...], max_tokens: 500 }
  │     Réponse: "Un tatouage géométrique chez nous coûte entre 150 et 300€,
  │               selon la taille et la complexité du design.
  │               N'hésitez pas à me demander un devis personnalisé !"
  │
  │  7. Envoi de la réponse
  │     POST http://chatwoot.railway.internal:3000/api/v1/accounts/1/conversations/123/messages
  │     Body: { content: "Un tatouage géométrique...", message_type: "outgoing" }
  │
  │  8. Note privée agent (debug/monitoring)
  │     [Bot] Intent: pricing | RAG: 3 chunks | Similarity: 0.92 | Tenant: ink-studio-paris
  │
  ▼
Client reçoit la réponse dans < 6 secondes
```

### 5.3 Isolation multi-tenant — Garanties de sécurité

Chaque requête pgvector filtre **obligatoirement** par `tenant_id`. Il est architecturalement impossible qu'un tenant voie les données d'un autre :

```sql
-- TOUJOURS avec WHERE tenant_id = $1
SELECT content, 1 - (embedding <=> $2) AS similarity
FROM sweb_chunks
WHERE tenant_id = $1                    -- Filtre absolu
  AND (1 - (embedding <=> $2)) > 0.7
ORDER BY similarity DESC
LIMIT 5;
```

Le `tenant_id` est déterminé par l'`inbox_id` Chatwoot, qui est une donnée infrastructure (non manipulable par un utilisateur final).

---

## 6. Intégration Next.js / Vercel

### 6.1 Structure de l'app Next.js

```
src/
├── app/
│   ├── (auth)/
│   │   ├── login/page.tsx          # Connexion admin/pro
│   │   └── register/page.tsx       # Inscription pro
│   ├── dashboard/
│   │   ├── page.tsx                # Vue admin Sweb (stats globales)
│   │   └── pros/
│   │       ├── page.tsx            # Liste des pros
│   │       └── [slug]/
│   │           ├── page.tsx        # Dashboard du pro
│   │           ├── documents/      # Gestion base de connaissances
│   │           └── conversations/  # Historique messages Chatwoot
│   └── [slug]/
│       └── page.tsx                # Storefront public du tatoueur (avec widget)
│
├── api/
│   ├── tenants/
│   │   ├── route.ts                # GET/POST tenants (proxy vers Orchestrateur)
│   │   └── [slug]/
│   │       ├── route.ts            # GET/PATCH/DELETE tenant
│   │       └── documents/
│   │           └── route.ts        # POST document (déclenche ingestion RAG)
│   ├── health/
│   │   └── route.ts                # Health check global
│   └── webhooks/
│       └── sweb/
│           └── route.ts            # Webhooks depuis la plateforme Sweb principale
│
└── components/
    ├── ChatwootWidget.tsx           # Widget Chatwoot embarqué
    ├── RagStatus.tsx               # Indicateur RAG (nb vecteurs, dernière sync)
    └── ConversationMonitor.tsx     # Temps réel Chatwoot via webhook
```

### 6.2 API Route — Proxy sécurisé vers l'Orchestrateur

```typescript
// src/app/api/tenants/[slug]/documents/route.ts
import { NextRequest, NextResponse } from "next/server";

export async function POST(
  request: NextRequest,
  { params }: { params: { slug: string } }
) {
  // 1. Authentifier l'utilisateur (admin Sweb ou pro)
  const session = await getServerSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // 2. Proxy vers l'Orchestrateur Railway
  const body = await request.json();
  const response = await fetch(
    `${process.env.ORCHESTRATOR_URL}/api/tenants/${params.slug}/documents`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.ORCHESTRATOR_API_TOKEN}`,
      },
      body: JSON.stringify(body),
    }
  );

  const data = await response.json();
  return NextResponse.json(data, { status: response.status });
}
```

### 6.3 Widget Chatwoot — Intégration storefront

```tsx
// src/components/ChatwootWidget.tsx
"use client";

import { useEffect } from "react";

interface ChatwootWidgetProps {
  websiteToken: string;  // Token unique par inbox/pro
  primaryColor: string;
  baseUrl: string;
}

export function ChatwootWidget({ websiteToken, primaryColor, baseUrl }: ChatwootWidgetProps) {
  useEffect(() => {
    // Script officiel Chatwoot
    (window as any).chatwootSettings = {
      hideMessageBubble: false,
      position: "right",
      locale: "fr",
      type: "standard",
      darkMode: "auto",
    };

    const script = document.createElement("script");
    script.src = `${baseUrl}/packs/js/sdk.js`;
    script.defer = true;
    script.async = true;
    script.onload = () => {
      (window as any).chatwootSDK.run({
        websiteToken,
        baseUrl,
      });
    };
    document.head.appendChild(script);
  }, [websiteToken, baseUrl]);

  return null;
}
```

### 6.4 Page storefront du tatoueur

```tsx
// src/app/[slug]/page.tsx
import { ChatwootWidget } from "@/components/ChatwootWidget";

export default async function StorefrontPage({ params }: { params: { slug: string } }) {
  // Charger les données du pro depuis Railway (via Orchestrateur ou DB directe)
  const pro = await fetchProData(params.slug);

  return (
    <div>
      <h1>{pro.businessName}</h1>
      {/* ... contenu du storefront ... */}

      {/* Widget IA Chatwoot — connecté à l'inbox du pro */}
      <ChatwootWidget
        websiteToken={pro.chatwootWidgetToken}
        primaryColor={pro.brandColor}
        baseUrl={process.env.NEXT_PUBLIC_CHATWOOT_BASE_URL!}
      />
    </div>
  );
}
```

### 6.5 Limitations Vercel à connaître

| Limitation | Valeur | Impact |
|-----------|--------|--------|
| Timeout fonctions Serverless | 10s (Hobby) / 60s (Pro) | Pas d'appel LLM direct depuis Vercel |
| Timeout Edge Functions | 25s | Idem |
| Taille payload | 4.5 MB | Suffisant pour les documents RAG |
| Concurrence | Illimitée (auto-scale) | Aucun impact |
| Connexions DB directes | Possible (pooling recommandé) | Utiliser PgBouncer ou Prisma Accelerate |

> **Conclusion** : Les appels LLM (3-6 secondes) doivent impérativement passer par l'**Orchestrateur Railway** (long-running), jamais depuis une route Next.js directement. Next.js orchestre les appels, Railway exécute le travail lourd.

---

## 7. Services Railway

### 7.1 Services à déployer sur Railway

```
Projet Railway "sweb-messagerie"
├── Service : orchestrateur
│   Image : Dockerfile (orchestrator/)
│   Port : 3100
│   Replicas : 1 (scalable)
│
├── Service : chatwoot
│   Image : chatwoot/chatwoot:v3.16.0
│   Port : 3000
│   Commande : bundle exec rails s -p 3000 -b 0.0.0.0
│
├── Service : sidekiq
│   Image : chatwoot/chatwoot:v3.16.0
│   Commande : bundle exec sidekiq -C config/sidekiq.yml
│
├── Service : postgres
│   Template Railway PostgreSQL
│   Plugin : pgvector (activer dans les settings)
│   Plan : Starter → Pro selon volume
│
└── Service : redis
    Template Railway Redis
    Plan : Starter
```

### 7.2 Réseau interne Railway

Railway expose un réseau interne privé. Les services se parlent via des variables `RAILWAY_PRIVATE_DOMAIN` ou des URLs de type `service.railway.internal`. Cela élimine la latence réseau et les coûts de bande passante entre services.

```
orchestrateur → postgres     : postgres.railway.internal:5432
orchestrateur → chatwoot     : chatwoot.railway.internal:3000
orchestrateur → redis        : redis.railway.internal:6379
chatwoot → postgres          : postgres.railway.internal:5432
chatwoot → redis             : redis.railway.internal:6379
sidekiq → orchestrateur      : orchestrateur.railway.internal:3100 (webhooks)
```

### 7.3 Domaine custom Chatwoot

Railway permet d'associer un domaine custom. Pour `chat.sweb.fr` :
1. Ajouter le domaine dans Railway (Settings → Custom Domains)
2. Configurer le DNS : `CNAME chat → <projet>.railway.app`
3. Railway gère automatiquement le certificat SSL (Let's Encrypt)
4. Mettre à jour `FRONTEND_URL=https://chat.sweb.fr` dans l'env Chatwoot

### 7.4 Migration SQL sur Railway

La migration des tables Sweb s'exécute via la console Railway ou en ajoutant un script d'init :

```bash
# Via Railway CLI
railway run psql $DATABASE_URL < scripts/migrate-sweb-tables.sql

# Ou dans l'orchestrateur au démarrage (auto-migration)
# src/db/migrate.ts — exécuté à chaque déploiement
```

---

## 8. Service IA — Options et contraintes

### 8.1 Option A — Ollama sur VPS GPU (recommandé long terme)

**Fournisseurs recommandés** :

| Fournisseur | GPU | RAM | VRAM | Prix/mois | Localisation |
|-------------|-----|-----|------|-----------|--------------|
| Hetzner Cloud | RTX 4000 Ada | 16 Go | 20 Go | ~52 €/mois | EU (RGPD) |
| OVH Baremetal | RTX 3080 | 32 Go | 10 Go | ~90 €/mois | EU (RGPD) |
| Vast.ai | RTX 4090 | 48 Go | 24 Go | ~30-50 €/mois | Variable |
| AWS EC2 g4dn.xlarge | T4 | 16 Go | 16 Go | ~75 €/mois | EU possible |

**Configuration Ollama sur VPS GPU** :

```bash
# Installation
curl -fsSL https://ollama.ai/install.sh | sh

# Télécharger les modèles
ollama pull qwen3:8b          # ~5.2 Go
ollama pull nomic-embed-text   # ~274 Mo

# Exposer sur HTTPS (via Nginx + Let's Encrypt)
# ai.sweb.fr → localhost:11434
```

**Sécurité Ollama** :
- Nginx avec authentification API key custom
- Header : `X-Ollama-Key: <secret>` vérifié par Nginx
- Firewall : seul l'IP Railway autorisé en entrée

### 8.2 Option B — API Anthropic Claude (MVP)

Migration immédiate depuis le code existant (le SDK OpenAI est déjà une dépendance) :

```typescript
// src/ai/claude.ts — Remplacement drop-in d'Ollama
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export async function chatCompletion(messages: Message[]): Promise<string> {
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",   // Le plus économique
    max_tokens: 500,
    messages,
  });
  return response.content[0].type === "text" ? response.content[0].text : "";
}

// Pour les embeddings : utiliser voyage-3-lite d'Anthropic
// OU voyager l'API OpenAI text-embedding-3-small (pas de GPU requis)
```

**Coût estimé Option B** :
- Claude Haiku : ~$0.80/M tokens input, $4/M tokens output
- Pour 1000 messages/jour × 500 tokens sortie : ~$2/jour = ~60 $/mois
- Embeddings (nomic-embed via API externe) : négligeable (~$0.10/M tokens)

---

## 9. Sécurité et authentification

### 9.1 Flux d'authentification

```
Utilisateur (browser)
  │ Login Sweb
  ▼
Next.js (Vercel) ← NextAuth.js / Clerk
  │ Session JWT côté serveur
  │
  ├── Appels API routes Next.js (token de session vérifié)
  │
  └── API routes → ORCHESTRATOR_API_TOKEN (secret partagé, jamais exposé client)
      → Orchestrateur Railway (vérifie le token)
```

### 9.2 Tokens et secrets

| Secret | Stockage | Usage |
|--------|----------|-------|
| `ORCHESTRATOR_API_TOKEN` | Vercel env vars + Railway env vars | Auth Next.js → Orchestrateur |
| `CHATWOOT_API_TOKEN` | Railway env vars | Orchestrateur → Chatwoot |
| `CHATWOOT_WEBHOOK_SECRET` | Railway env vars | Vérification webhooks Chatwoot |
| `POSTGRES_PASSWORD` | Railway (auto-géré) | Connexions DB |
| `REDIS_PASSWORD` | Railway env vars | Connexion Redis |
| `SECRET_KEY_BASE` | Railway env vars | Sessions Rails Chatwoot |
| `NEXTAUTH_SECRET` | Vercel env vars | Sessions Next.js |
| `ANTHROPIC_API_KEY` | Railway env vars | API LLM (Option B) |

### 9.3 Sécurisation des endpoints

```typescript
// Middleware Orchestrateur — vérification API token
export function requireApiToken(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token || token !== config.orchestratorApiToken) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

// Routes protégées
app.use("/api/tenants", requireApiToken, tenantsRouter);

// Routes webhook Chatwoot — réseau interne Railway uniquement
// Pas d'auth token requis (réseau privé Railway)
app.use("/webhooks", webhookRouter);
```

### 9.4 CORS

```typescript
// Next.js — CORS pour le widget Chatwoot
// next.config.js
module.exports = {
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "https://chat.sweb.fr" },
          { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
        ],
      },
    ];
  },
};
```

---

## 10. Capacités professionnelles

### 10.1 Ce que l'installation permet de faire

#### Pour les tatoueurs professionnels (tenants)

| Capacité | Description | Canal supporté |
|----------|-------------|----------------|
| **Réponse IA automatique 24/7** | L'assistant répond instantanément aux questions clients sur les tarifs, disponibilités, FAQ | Live chat, WhatsApp, Instagram DM, Email, Telegram |
| **Base de connaissances contextuelle** | Chaque pro a son propre RAG : ses tarifs, sa FAQ, ses services vectorisés | — |
| **Détection d'intention** | Routing automatique selon le type de question (pricing, booking, faq, escalade) | — |
| **Escalade humaine intelligente** | Si le bot ne sait pas → transfère à l'artiste avec label "escalade_humaine" | — |
| **Dashboard de conversations** | Interface Chatwoot pour voir/répondre à tous les messages (tous canaux, une seule UI) | — |
| **Notes privées agents** | Le bot laisse une note privée (intent détecté, nb chunks RAG, confidence) pour debug | — |
| **Widget live chat personnalisé** | Widget avec les couleurs du pro, intégré automatiquement dans le storefront | — |
| **Mise à jour RAG en temps réel** | Quand le pro modifie ses tarifs dans Sweb → re-vectorisation automatique < 2 secondes | — |

#### Pour Sweb (niveau plateforme)

| Capacité | Description |
|----------|-------------|
| **Multi-tenant natif** | N pros sur une seule instance Chatwoot. Isolation par `tenant_id` + `inbox_id`. |
| **Provisioning automatique** | API REST : créer un nouveau pro → inbox Chatwoot + widget + RAG en une requête |
| **Monitoring global** | Health check de l'ensemble : Chatwoot, Ollama, PostgreSQL, Redis |
| **Monitoring par pro** | Nb messages/jour, taux de résolution IA, temps de réponse moyen |
| **Agent Sweb global** | Inbox Sweb pour support plateforme (onboarding, billing, FAQ Sweb) |
| **Conformité RGPD** | 100% self-hosted : aucune donnée client n'atteint un tiers (Option A) |

### 10.2 Canaux supportés par Chatwoot v3.16

| Canal | Setup requis | Coût supplémentaire |
|-------|-------------|---------------------|
| Live chat (widget) | Automatique (widget script) | Gratuit |
| Email | SMTP configuré | Coût SMTP |
| WhatsApp Business | Meta Business API | ~30 €/mois (BSP) |
| Instagram DM | Meta Business API | Inclus avec WhatsApp |
| Facebook Messenger | Page Facebook Business | Gratuit |
| Telegram | Bot Token | Gratuit |
| SMS | Twilio / Vonage | ~0.01 €/SMS |
| API Channel | Intégrations custom | Gratuit |

### 10.3 Flux d'utilisation typique — Parcours client

```
1. Client visite sweb.fr/ink-studio-paris (Next.js / Vercel)
   → Le widget Chatwoot apparaît (couleurs personnalisées du pro)

2. Client clique "Poser une question"
   → Conversation créée dans Chatwoot (inbox ink-studio-paris)
   → Message de bienvenue automatique : "Bonjour ! Je suis l'assistant de Ink Studio Paris..."

3. Client : "Quels sont vos tarifs pour un sleeve ?"
   → Webhook Chatwoot → Orchestrateur
   → Intent: "pricing"
   → RAG: 3 chunks récupérés (tarifs sleeve dans la base du pro)
   → LLM: génère réponse contextuelle
   → Réponse en < 6 secondes : "Un sleeve complet coûte entre 1 500 et 3 000€..."

4. Client : "Je voudrais voir des photos de vos travaux"
   → Intent: "general" (hors contexte RAG)
   → Escalade automatique : "Je vais transmettre votre demande à l'artiste"
   → Label "escalade_humaine" ajouté
   → Pro notifié (notification Chatwoot app mobile/desktop)

5. Pro répond depuis l'app Chatwoot
   → Tous les canaux, une seule interface
```

### 10.4 Tableau de bord Next.js — Vues disponibles

| Vue | Accès | Description |
|-----|-------|-------------|
| Admin Sweb | Sweb staff | Stats globales, santé services, liste pros |
| Dashboard Pro | Tatoueur | Ses conversations, son RAG, ses stats IA |
| Gestion RAG | Tatoueur | Ajouter/modifier/supprimer documents |
| Widget config | Tatoueur | Couleur, message de bienvenue, personnalité IA |
| Conversations | Tatoueur | Historique + temps réel (polling ou WebSocket) |
| Analytics | Tatoueur | Messages/jour, taux résolution IA, sujets les + demandés |

---

## 11. Plan de déploiement

### 11.1 Séquence de déploiement

#### Étape 1 — Railway (backend)

```bash
# 1. Créer le projet Railway
railway init

# 2. Déployer PostgreSQL
railway add --plugin postgresql
# → Activer pgvector dans Railway Dashboard : Settings → Plugins → pgvector

# 3. Déployer Redis
railway add --plugin redis

# 4. Déployer Chatwoot (Rails)
railway up --service chatwoot
# Image: chatwoot/chatwoot:v3.16.0

# 5. Déployer Sidekiq
railway up --service sidekiq
# Même image, commande différente

# 6. Migrer la base de données Chatwoot
railway run bundle exec rails db:chatwoot_prepare

# 7. Appliquer la migration SQL des tables Sweb
railway run psql $DATABASE_URL < scripts/migrate-sweb-tables.sql

# 8. Déployer l'Orchestrateur
railway up --service orchestrateur
# Via le Dockerfile dans orchestrator/

# 9. Configurer les variables d'environnement de chaque service
```

#### Étape 2 — Configuration Chatwoot

```bash
# Créer le compte admin via l'interface Chatwoot
# URL : https://chat.sweb.fr (domaine custom Railway)

# Récupérer l'API token admin
# Chatwoot → Settings → API Access Token → Copy

# Configurer le webhook vers l'orchestrateur
curl -X POST "https://chat.sweb.fr/api/v1/accounts/1/webhooks" \
  -H "api_access_token: <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "http://orchestrateur.railway.internal:3100/webhooks/chatwoot",
    "subscriptions": [
      "message_created", "conversation_created",
      "contact_created", "conversation_status_changed"
    ]
  }'
```

#### Étape 3 — Service IA

**Option A (Ollama VPS GPU)** :
```bash
# Sur le VPS GPU
curl -fsSL https://ollama.ai/install.sh | sh
ollama pull qwen3:8b
ollama pull nomic-embed-text

# Configurer Nginx avec HTTPS sur ai.sweb.fr
# Dans Railway Orchestrateur env vars :
OLLAMA_BASE_URL=https://ai.sweb.fr
```

**Option B (Anthropic API)** :
```bash
# Dans Railway Orchestrateur env vars :
ANTHROPIC_API_KEY=sk-ant-...
AI_PROVIDER=anthropic
AI_MODEL=claude-haiku-4-5-20251001
```

#### Étape 4 — Vercel (frontend)

```bash
# Depuis le repo
vercel deploy

# Variables d'environnement Vercel
vercel env add ORCHESTRATOR_URL production
vercel env add ORCHESTRATOR_API_TOKEN production
vercel env add NEXT_PUBLIC_CHATWOOT_BASE_URL production
vercel env add NEXTAUTH_SECRET production
vercel env add DATABASE_URL production
```

#### Étape 5 — Premier tenant (validation)

```bash
# Créer le premier pro via l'API Orchestrateur
curl -X POST "https://api-orchestrator.railway.app/api/tenants" \
  -H "Authorization: Bearer <ORCHESTRATOR_API_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "slug": "ink-studio-paris",
    "business_name": "Ink Studio Paris",
    "language": "fr",
    "ai_personality": "Chaleureux et passionné",
    "data": {
      "pricing": "Tatouage minimaliste : 80-150€...",
      "faq": "Arrhes : 30%...",
      "services": "Styles : géométrique, floral..."
    }
  }'

# Réponse attendue :
# { "chatwoot_inbox_id": 1, "widget_token": "xxx", "rag_status": { "vectors_created": 53 } }
```

### 11.2 Checklist pré-production

- [ ] Railway PostgreSQL avec pgvector activé
- [ ] Migration SQL sweb_tenants + sweb_documents + sweb_chunks appliquée
- [ ] Chatwoot accessible sur domaine custom HTTPS
- [ ] Token API Chatwoot admin récupéré et configuré dans l'Orchestrateur
- [ ] Webhook Chatwoot → Orchestrateur configuré et validé
- [ ] Service IA opérationnel (Ollama testé OU API Anthropic configurée)
- [ ] Orchestrateur `/api/health` répond `{ status: "ok" }`
- [ ] App Next.js déployée sur Vercel avec variables d'env
- [ ] Premier tenant créé et testé end-to-end
- [ ] Widget Chatwoot visible sur le storefront test
- [ ] Pipeline complet validé : message → RAG → LLM → réponse < 10 secondes

---

## 12. Coûts estimés

### 12.1 Coûts infrastructure mensuel (stack Railway + Vercel)

| Service | Hébergement | Plan | Coût mensuel |
|---------|-------------|------|-------------|
| Next.js | Vercel | Hobby (gratuit) / Pro | 0 € / 20 €/mois |
| Orchestrateur | Railway | Starter | ~10-20 €/mois |
| Chatwoot + Sidekiq | Railway | Pro (2 services) | ~20-40 €/mois |
| PostgreSQL + pgvector | Railway | Pro (selon volume) | ~15-25 €/mois |
| Redis | Railway | Starter | ~5-10 €/mois |
| **Licence Chatwoot** | Self-hosted Premium | 2 agents Sweb | ~35 €/mois |
| **Sous-total Railway/Vercel** | | | **~85-130 €/mois** |

**Service IA** (à ajouter) :

| Option | Service | Coût mensuel | RGPD |
|--------|---------|-------------|------|
| Option A | VPS GPU (Hetzner RTX 4000 Ada) | ~52 €/mois | ✅ EU |
| Option B (MVP) | Anthropic Claude Haiku | ~15-60 €/mois | ⚠️ US |

**Total mensuel estimé** :

| Palier | Infra Railway+Vercel | IA (Option A GPU) | Total | Coût/pro |
|--------|---------------------|-------------------|-------|----------|
| MVP (10 pros) | ~100 € | ~52 € | **~152 €/mois** | ~15 €/pro |
| Phase V1 (50 pros) | ~110 € | ~52 € | **~162 €/mois** | ~3.2 €/pro |
| Growth (200 pros) | ~130 € | ~52 € | **~182 €/mois** | ~0.9 €/pro |
| Scale (1000 pros) | ~200 € | ~150 € (2 GPU) | **~350 €/mois** | ~0.35 €/pro |

### 12.2 Comparatif vs solutions SaaS

| Solution | 200 pros | 1000 pros |
|----------|----------|-----------|
| **Sweb (Railway + GPU)** | **~182 €** | **~350 €** |
| Chatwoot Cloud | ~3 500 € | ~17 500 € |
| Intercom | ~7 200 € | ~36 000 € |
| Zendesk | ~10 150 € | ~50 750 € |

**Économies : x19 à x76 moins cher que les alternatives SaaS.**

---

## 13. Risques et mitigations

### 13.1 Risques techniques

| Risque | Probabilité | Impact | Mitigation |
|--------|-------------|--------|-----------|
| **Timeout Vercel sur appels LLM** | Certaine si mal conçu | Élevé | Tous les appels LLM passent par l'Orchestrateur Railway (jamais depuis Next.js directement) |
| **pgvector non disponible sur Railway** | Faible | Élevé | Railway supporte pgvector via plugin officiel. Alternative : Supabase (pgvector natif) |
| **Cold start Railway** | Moyen | Moyen | Configurer le "Always On" Railway sur l'orchestrateur et Chatwoot |
| **Latence réseau Railway → VPS GPU** | Faible | Moyen | VPS GPU en EU (même région que Railway EU West) |
| **Mémoire Ollama insuffisante** | Moyen | Élevé | Qwen3-8B nécessite 8 Go VRAM minimum. Choisir GPU avec ≥ 16 Go VRAM |
| **Sidekiq webhook non délivré** | Faible | Élevé | Retry automatique Sidekiq (3 tentatives). Monitoring Sidekiq queue size |

### 13.2 Risques métier

| Risque | Probabilité | Impact | Mitigation |
|--------|-------------|--------|-----------|
| **Qualité réponses IA insuffisante** | Moyen | Élevé | Tests qualité français avant launch. Fallback escalade humaine systématique si confiance < seuil |
| **RGPD (Option B Anthropic)** | Faible | Élevé | Pour les données clients sensibles, migrer vers Option A (GPU self-hosted). Mention dans CGU. |
| **Dépendance Chatwoot** | Faible | Moyen | Licence MIT = fork possible. Rester sur version LTS. |
| **Saturation GPU** | Moyen (à 1000 pros) | Élevé | Monitoring du temps de file d'attente Ollama. Auto-scaling par ajout GPU. |

### 13.3 Points d'attention spécifiques Railway

- **Volumes persistants** : Chatwoot stocke les pièces jointes dans `/app/storage`. Configurer un volume persistant Railway ou migrer vers S3 (AWS) / Object Storage (OVH) en production.
- **Redémarrages** : Railway redémarre les services lors des déploiements. S'assurer que Sidekiq gère proprement les shutdowns (SIGTERM).
- **Logs** : Railway agrège les logs de tous les services. Configurer Pino en mode JSON pour Railway log explorer.
- **Scaling horizontal** : L'orchestrateur est stateless (cache tenant en mémoire avec TTL). Si plusieurs replicas → pas de partage de cache. Solution : déplacer le cache tenant vers Redis.

---

## Annexe A — Variables d'environnement complètes

### Orchestrateur Railway (production)

```env
NODE_ENV=production
PORT=3100
LOG_LEVEL=info

CHATWOOT_BASE_URL=http://chatwoot.railway.internal:3000
CHATWOOT_API_TOKEN=<token_admin_chatwoot>
CHATWOOT_ACCOUNT_ID=1
CHATWOOT_WEBHOOK_SECRET=<hmac_secret_32_bytes>

POSTGRES_HOST=postgres.railway.internal
POSTGRES_PORT=5432
POSTGRES_DATABASE=chatwoot
POSTGRES_USERNAME=postgres
POSTGRES_PASSWORD=<auto_generated_railway>

REDIS_URL=redis://redis.railway.internal:6379
REDIS_PASSWORD=<redis_password>

# Option A — Ollama VPS
OLLAMA_BASE_URL=https://ai.sweb.fr
OLLAMA_API_KEY=<ollama_nginx_key>
OLLAMA_CHAT_MODEL=qwen3:8b
OLLAMA_EMBED_MODEL=nomic-embed-text

# Option B — Anthropic
ANTHROPIC_API_KEY=sk-ant-...
AI_MODEL=claude-haiku-4-5-20251001

RAG_SIMILARITY_THRESHOLD=0.7
RAG_TOP_K=5
RAG_CHUNK_SIZE=200
RAG_CHUNK_OVERLAP=50

ORCHESTRATOR_API_TOKEN=<token_pour_nextjs_32_bytes>
```

### Next.js Vercel (production)

```env
NEXTAUTH_URL=https://app.sweb.fr
NEXTAUTH_SECRET=<secret_32_bytes>

ORCHESTRATOR_URL=https://api-orchestrator.railway.app
ORCHESTRATOR_API_TOKEN=<même_token_que_orchestrateur>

NEXT_PUBLIC_CHATWOOT_BASE_URL=https://chat.sweb.fr

# DB Sweb principale (si séparée de la DB Chatwoot)
DATABASE_URL=postgres://...

# Analytics (optionnel)
NEXT_PUBLIC_POSTHOG_KEY=phc_...
```

---

## Annexe B — Endpoints API de l'Orchestrateur

| Méthode | Endpoint | Auth | Description |
|---------|----------|------|-------------|
| GET | `/` | Non | Info service + version |
| GET | `/api/health` | Non | Health check Chatwoot + Ollama + DB |
| POST | `/webhooks/chatwoot` | Non (réseau interne) | Réception événements Chatwoot |
| GET | `/api/tenants` | Bearer token | Liste tous les tenants |
| POST | `/api/tenants` | Bearer token | Crée un tenant + inbox + RAG initial |
| GET | `/api/tenants/:slug` | Bearer token | Détail d'un tenant |
| PATCH | `/api/tenants/:slug` | Bearer token | Modifie la config d'un tenant |
| DELETE | `/api/tenants/:slug` | Bearer token | Désactive un tenant |
| GET | `/api/tenants/:slug/documents` | Bearer token | Liste les documents RAG |
| POST | `/api/tenants/:slug/documents` | Bearer token | Ingère un document → vectorise → pgvector |
| DELETE | `/api/tenants/:slug/documents/:id` | Bearer token | Supprime un document + ses chunks |
| POST | `/api/tenants/:slug/reindex` | Bearer token | Re-vectorise tous les documents |
| GET | `/api/tenants/:slug/stats` | Bearer token | Stats conversations + IA du tenant |

---

*Document généré le 27 février 2026 — Architecture Technique Sweb*
*Version 1.0 — Référence pour déploiement cloud professionnel*
