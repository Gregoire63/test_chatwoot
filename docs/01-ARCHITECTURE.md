# 01 — Architecture Technique

> Vue globale du systeme, composants, flux de donnees et decisions techniques.

---

## 1. Vue d'ensemble

Sweb Messagerie est une plateforme de messagerie omnicanale IA destinee aux tatoueurs professionnels. Chaque pro dispose d'un assistant IA contextuel (base sur ses propres donnees) qui repond automatiquement aux clients via chat, email, Instagram, WhatsApp, etc.

```
                        ┌──────────────────────────────────────────┐
                        │             CLIENTS FINAUX               │
                        │  (Chat widget / Email / Instagram / ...) │
                        └────────────────┬─────────────────────────┘
                                         │
                        ┌────────────────▼─────────────────────────┐
                        │           CHATWOOT v3.16                 │
                        │   (Rails + Sidekiq + ActionCable)        │
                        │                                          │
                        │  - Reception messages omnicanaux         │
                        │  - Interface agent (dashboard)           │
                        │  - Captain AI (assistant intégre)        │
                        │  - Webhooks → Orchestrateur              │
                        └────────────────┬─────────────────────────┘
                                         │ Webhook HTTP POST
                        ┌────────────────▼─────────────────────────┐
                        │        ORCHESTRATEUR SWEB                │
                        │   (Node.js / TypeScript / Express)       │
                        │                                          │
                        │  1. Intent Detection (regex FR)          │
                        │  2. Tenant Router (inbox → pro)          │
                        │  3. RAG Retrieval (pgvector)             │
                        │  4. LLM Chat (Ollama/Qwen3-8B)          │
                        │  5. Reponse → Chatwoot API               │
                        └──────┬───────────────┬───────────────────┘
                               │               │
              ┌────────────────▼──┐    ┌───────▼──────────────────┐
              │   POSTGRESQL 16   │    │      OLLAMA              │
              │   + pgvector      │    │                          │
              │                   │    │  qwen3:8b    (chat)      │
              │  - Chatwoot DB    │    │  nomic-embed (embeddings)│
              │  - Tenant data    │    │                          │
              │  - Embeddings     │    │  API OpenAI-compatible   │
              └───────────────────┘    └──────────────────────────┘
```

## 2. Composants

### 2.1 Chatwoot (v3.16.0)

**Role** : Plateforme de messagerie omnicanale (reception, interface agent, widget chat).

| Element | Detail |
|---------|--------|
| Image Docker | `chatwoot/chatwoot:v3.16.0` |
| Container Rails | `sweb-chatwoot` — Serveur web (port 3000) |
| Container Sidekiq | `sweb-sidekiq` — Workers asynchrones (webhooks, emails, jobs) |
| Base de donnees | PostgreSQL partagee (DB `chatwoot`) |
| Cache/Queues | Redis (sessions, Sidekiq queues, ActionCable) |

**Fonctionnalites utilisees** :
- Inbox multi-canal (Channel::Api pour l'instant, future : WhatsApp, Instagram, Email)
- Captain AI (assistant integre, configure sur Ollama)
- Account webhooks (notifications vers l'orchestrateur)
- API REST v1 (contacts, conversations, messages, inboxes)

### 2.2 Orchestrateur Sweb

**Role** : Cerveau de la logique metier — intercepte les messages, determine l'intention, recupere le contexte RAG, genere la reponse IA, la renvoie dans Chatwoot.

| Element | Detail |
|---------|--------|
| Runtime | Node.js 20+ / TypeScript (ESM) |
| Framework | Express.js |
| Port | 3100 |
| Hot-reload dev | `tsx watch` |
| Logger | Pino (pretty en dev, JSON en prod) |

**Structure du code** :

```
orchestrator/src/
├── index.ts              # Point d'entree Express
├── logger.ts             # Configuration Pino
├── config/
│   └── env.ts            # Variables centralisees (dotenv)
├── chatwoot/
│   ├── client.ts         # Client API Chatwoot (fetch)
│   ├── webhook.ts        # Route POST /webhooks/chatwoot
│   ├── handler.ts        # Verification + dispatch events
│   └── types.ts          # Interfaces TypeScript
├── ai/
│   ├── ollama.ts         # Client Ollama (Phase 1)
│   ├── prompts.ts        # System prompts templates
│   ├── intent.ts         # Detection d'intention (regex FR)
│   └── types.ts          # Types (Intent, AIResponse)
├── tenant/
│   ├── router.ts         # Mapping inbox → tenant (Phase 1)
│   ├── provisioning.ts   # CRUD tenants (Phase 1)
│   └── types.ts          # Types (Tenant, TenantConfig)
├── rag/
│   ├── chunker.ts        # Decoupage en chunks (Phase 1)
│   ├── ingestion.ts      # Vectorisation + stockage (Phase 1)
│   ├── retrieval.ts      # Recherche semantique (Phase 1)
│   └── types.ts          # Types (Chunk, SearchResult)
└── monitoring/
    └── health.ts         # GET /api/health
```

### 2.3 PostgreSQL 16 + pgvector

**Role** : Base de donnees relationnelle + stockage vectoriel pour le RAG.

| Element | Detail |
|---------|--------|
| Image Docker | `pgvector/pgvector:pg16` |
| Container | `sweb-postgres` |
| Extension | `vector` (pgvector) activee |
| Port local | 127.0.0.1:5432 (non expose publiquement) |

**Utilisation** :
- Chatwoot stocke ses donnees (conversations, contacts, messages) dans la DB `chatwoot`
- L'orchestrateur utilisera les memes tables + des tables custom pour le RAG multi-tenant
- Tables Captain AI (response_sources, responses avec `vector(1536)`) creees manuellement

### 2.4 Redis 7

**Role** : Cache, sessions, files Sidekiq, pub/sub ActionCable.

| Element | Detail |
|---------|--------|
| Image Docker | `redis:7-alpine` |
| Container | `sweb-redis` |
| Memoire max | 256 Mo (eviction LRU) |
| Authentification | Mot de passe dans REDIS_PASSWORD |

### 2.5 Ollama

**Role** : Moteur d'inference IA local (aucune donnee ne quitte le serveur).

| Element | Detail |
|---------|--------|
| Image Docker | `ollama/ollama:latest` |
| Container | `sweb-ollama` |
| Port | 11434 |
| Modele chat | `qwen3:8b` (~5.2 Go, 8B parametres, tool calling, multilingual) |
| Modele embeddings | `nomic-embed-text` (~274 Mo, 768 dimensions) |

**Configuration performance** :

| Variable | Valeur | Explication |
|----------|--------|-------------|
| `OLLAMA_NUM_PARALLEL` | 4 | Requetes simultanees traitees |
| `OLLAMA_MAX_LOADED_MODELS` | 2 | Modeles charges en VRAM simultanément |
| `OLLAMA_KEEP_ALIVE` | 24h | Modeles restes en memoire sans requete |
| `OLLAMA_FLASH_ATTENTION` | 1 | Optimisation attention pour GPU modernes |

## 3. Flux de donnees — Message entrant

```
1. Client envoie "Quels sont vos tarifs ?" via le chat widget
   │
2. Chatwoot Rails recoit le message → stocke en DB → cree le Message
   │
3. Sidekiq declenche EventDispatcherJob → WebhookJob
   │
4. WebhookJob fait POST http://host.docker.internal:3100/webhooks/chatwoot
   │  Body JSON : { event: "message_created", content: "...", conversation: {...}, ... }
   │
5. Orchestrateur recoit le webhook
   │
6. handler.ts → verifie la signature → dispatch vers le handler "message_created"
   │
7. [Phase 1] Pipeline IA :
   │  a. Intent detection → "pricing"
   │  b. Tenant router → identifier le pro via inbox_id
   │  c. RAG retrieval → chercher les tarifs dans les embeddings du pro
   │  d. LLM chat → generer la reponse avec Qwen3-8B
   │
8. [Phase 1] chatwoot.sendMessage(conversationId, reponseIA)
   │
9. Client recoit la reponse dans le chat widget
```

## 4. Reseau Docker

Tous les services partagent un reseau bridge nomme `sweb-network`.

```
┌─────────────────────── sweb-network ───────────────────────┐
│                                                             │
│  sweb-chatwoot ←──→ sweb-postgres ←──→ sweb-ollama         │
│       ↕                    ↕                                │
│  sweb-sidekiq ←──→ sweb-redis                               │
│                                                             │
│  (En dev) host.docker.internal:3100 ← orchestrateur local  │
│  (En prod) sweb-orchestrator:3100 ← container Docker       │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

**Communication inter-services** :
- Rails/Sidekiq contactent PostgreSQL et Redis par nom de container
- Sidekiq livre les webhooks via `host.docker.internal` (dev) ou `sweb-orchestrator` (prod)
- L'orchestrateur contacte Chatwoot et Ollama par `localhost` (dev) ou noms Docker (prod)
- PostgreSQL et Redis ne sont exposes qu'en `127.0.0.1` (pas accessibles depuis l'exterieur)

## 5. Decisions techniques

| Decision | Justification |
|----------|---------------|
| Chatwoot self-hosted | Conformite RGPD — aucune donnee externalisee |
| Ollama local | Zero fuite de donnees, cout fixe (pas de token API) |
| Qwen3-8B | Meilleur rapport qualite/taille pour du multilingual FR, tool calling natif |
| nomic-embed-text | Embeddings 768d, performant pour du texte FR court (FAQ, tarifs) |
| pgvector (pas Pinecone/Qdrant) | Simplicite — une seule DB, pas de service vectoriel separe |
| Multi-tenant logique | Isolation par `tenant_id` dans pgvector, pas de DB separee par pro |
| Express.js | Legerete, ecosystem Node.js mature, compatible Chatwoot webhook |
| TypeScript strict | Type safety sur les payloads Chatwoot, refactoring fiable |
| Pino logger | Performances (JSON natif), pretty-print en dev, structured logging en prod |

## 6. Ports et URLs

### Dev local

| Service | Port hote | Port container | URL |
|---------|-----------|----------------|-----|
| Chatwoot Rails | 3000 | 3000 | http://localhost:3000 |
| Orchestrateur | 3100 | — (Node.js local) | http://localhost:3100 |
| Ollama | 11434 | 11434 | http://localhost:11434 |
| PostgreSQL | 127.0.0.1:5432 | 5432 | — |
| Redis | 127.0.0.1:6379 | 6379 | — |

### Production

| Service | Acces | URL |
|---------|-------|-----|
| Nginx | 80/443 | https://chat.sweb.fr |
| Chatwoot | via Nginx | interne uniquement |
| Orchestrateur | reseau Docker | interne uniquement |
| Ollama | reseau Docker | interne uniquement |
| PostgreSQL | reseau Docker | interne uniquement |
| Redis | reseau Docker | interne uniquement |
