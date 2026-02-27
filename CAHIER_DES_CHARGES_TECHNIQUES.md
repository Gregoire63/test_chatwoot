# Cahier des Charges Techniques — Messagerie IA & Infra Chatwoot pour Sweb

> **Version** : 1.0
> **Date** : 26 février 2026
> **Auteur** : Architecture Technique Sweb
> **Statut** : Draft — En attente de validation
> **Référence** : Prévisionnel — Messagerie IA & Infra Chatwoot (17/02/2026)

---

## Table des matières

1. [Contexte et objectifs](#1-contexte-et-objectifs)
2. [Périmètre fonctionnel](#2-périmètre-fonctionnel)
3. [Architecture technique cible](#3-architecture-technique-cible)
4. [Composants à développer](#4-composants-à-développer)
5. [Phase 0 — Infrastructure de développement local](#5-phase-0--infrastructure-de-développement-local)
6. [Phase 1 — Couche d'orchestration multi-tenant](#6-phase-1--couche-dorchestration-multi-tenant)
7. [Phase 2 — Tests de charge et benchmarks](#7-phase-2--tests-de-charge-et-benchmarks)
8. [Phase 3 — Pré-production et qualité IA](#8-phase-3--pré-production-et-qualité-ia)
9. [Phase 4 — Production et monitoring](#9-phase-4--production-et-monitoring)
10. [Spécifications API](#10-spécifications-api)
11. [Modèle de données](#11-modèle-de-données)
12. [Sécurité et conformité RGPD](#12-sécurité-et-conformité-rgpd)
13. [Plan de tests](#13-plan-de-tests)
14. [Critères d'acceptation](#14-critères-dacceptation)
15. [Risques et mitigations](#15-risques-et-mitigations)
16. [Annexes](#16-annexes)

---

## 1. Contexte et objectifs

### 1.1 Contexte

Sweb est une plateforme SaaS destinée aux tatoueurs professionnels. Le pivot tatoueur nécessite l'intégration d'une messagerie omnicanale IA self-hosted permettant aux professionnels de centraliser leurs communications clients (WhatsApp, Instagram DM, Facebook Messenger, live chat, email, Telegram, SMS) avec un assistant IA contextuel basé sur leurs données métier.

### 1.2 Objectifs

| # | Objectif | Indicateur de succès |
|---|---------|---------------------|
| O1 | Déployer une messagerie omnicanale self-hosted | Chatwoot opérationnel avec 6+ canaux actifs |
| O2 | Intégrer un assistant IA multi-tenant | Réponses contextuelles < 6s, taux de résolution auto > 60% |
| O3 | Isoler les données par professionnel (tenant) | Aucune fuite de données inter-tenant vérifiable par tests |
| O4 | Supporter 50 pros au lancement, scalable à 5000 | Tests de charge validés par palier |
| O5 | Conformité RGPD totale | 0 donnée externalisée, audit trail complet |
| O6 | Coût infra < 2,50 €/pro/mois à 50 pros | Factures infra trackées mensuellement |

### 1.3 Hors périmètre (V1)

- Intégration de canaux payants (WhatsApp Business API, SMS Twilio) — reportée à V1.2
- Dashboard analytics avancé — reporté à V1.2
- Modération de contenu par IA — reportée à V2
- Traduction automatique multi-langue — reportée à V2

---

## 2. Périmètre fonctionnel

### 2.1 Fonctionnalités core (V1.1)

#### F1 — Messagerie omnicanale
- Live chat widget intégré au storefront du pro
- Email inbound/outbound
- Centralisation dans une inbox unique par pro
- Historique de conversation persistant

#### F2 — Assistant IA contextuel (Captain AI + Qwen3-8B)
- Réponse automatique basée sur le RAG du pro
- Détection d'intention (prise de RDV, demande de prix, FAQ, escalade humaine)
- Escalade automatique vers le pro quand le bot ne sait pas répondre
- Mode "thinking" désactivable pour latence réduite

#### F3 — Multi-tenancy RAG
- Collection de vecteurs isolée par `tenant_id`
- Ingestion automatique des données pro (services, tarifs, FAQ, horaires)
- Re-vectorisation à chaque modification des données source
- RAG global Sweb pour le support plateforme

#### F4 — Provisioning automatique
- Création automatique d'inbox Chatwoot à l'inscription d'un pro
- Génération du widget personnalisé (couleur, avatar, nom du pro)
- Ingestion initiale des données RAG
- Configuration du routing IA

#### F5 — Widget intégré
- Script d'intégration pour le storefront pro
- Branding personnalisé par pro (couleur primaire, logo, message d'accueil)
- Mode bubble + mode plein écran
- Responsive mobile

### 2.2 Fonctionnalités support (V1.2)

#### F6 — Canaux avancés
- WhatsApp Business API
- Instagram DM
- Facebook Messenger
- SMS via Twilio

#### F7 — Dashboard monitoring
- Messages/jour par pro
- Temps de réponse moyen IA
- Taux de résolution automatique
- Santé GPU et latence inférence

---

## 3. Architecture technique cible

### 3.1 Stack technologique

| Couche | Composant | Version | Rôle |
|--------|-----------|---------|------|
| **Messagerie** | Chatwoot | v3.16.0+ | Plateforme omnicanale, UI agent, API REST |
| **Base de données** | PostgreSQL + pgvector | 16.x | Stockage conversations, RAG vectoriel |
| **Cache / Queue** | Redis | 7.x Alpine | Sessions, cache, Sidekiq queue |
| **Jobs async** | Sidekiq | (inclus Chatwoot) | Traitement messages, webhooks |
| **LLM** | Qwen3-8B via Ollama | latest | Génération de réponses conversationnelles |
| **Embeddings** | nomic-embed-text via Ollama | latest | Vectorisation des documents RAG (768 dim) |
| **Orchestration** | Service Node.js/TypeScript | custom | Router multi-tenant, API ingestion, provisioning |
| **Reverse proxy** | Nginx | latest | SSL termination, WebSocket, rate limiting |
| **Conteneurisation** | Docker + Docker Compose | 24.x / 2.x | Déploiement reproductible |

### 3.2 Diagramme d'architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CLIENTS (Multi-canal)                        │
│  [WhatsApp] [Instagram] [Live Chat] [Email] [Messenger] [Telegram] │
└───────────────────────────────┬─────────────────────────────────────┘
                                │
                    ┌───────────▼───────────┐
                    │   Nginx (SSL + WS)    │
                    │   Port 443 / 80       │
                    └───────────┬───────────┘
                                │
          ┌─────────────────────▼─────────────────────┐
          │          Chatwoot Self-Hosted              │
          │  ┌──────────┐  ┌──────────┐  ┌──────────┐│
          │  │Rails Web │  │ Sidekiq  │  │ Mailer   ││
          │  │ :3000    │  │ Workers  │  │ Service  ││
          │  └────┬─────┘  └────┬─────┘  └──────────┘│
          │       │             │                      │
          │  ┌────▼─────────────▼──┐  ┌─────────────┐│
          │  │  PostgreSQL + pgvec │  │  Redis 7    ││
          │  │  :5432              │  │  :6379      ││
          │  └─────────────────────┘  └─────────────┘│
          └──────────┬────────────────────────────────┘
                     │ Webhook events
          ┌──────────▼────────────────────────────────┐
          │    Sweb Orchestrator (Node.js/TS)          │
          │  ┌───────────────┐  ┌───────────────────┐ │
          │  │ Webhook Handler│  │ Tenant Router     │ │
          │  │ (HMAC verify) │  │ (inbox → tenant)  │ │
          │  └───────┬───────┘  └────────┬──────────┘ │
          │          │                   │             │
          │  ┌───────▼───────┐  ┌───────▼──────────┐ │
          │  │ RAG Engine    │  │ Provisioning API  │ │
          │  │ (pgvector     │  │ (create inbox,    │ │
          │  │  query)       │  │  ingest, widget)  │ │
          │  └───────┬───────┘  └──────────────────┘ │
          └──────────┼────────────────────────────────┘
                     │ LLM inference
          ┌──────────▼────────────────────────────────┐
          │    Ollama (GPU VPS)                        │
          │  ┌──────────────┐  ┌────────────────────┐ │
          │  │ Qwen3-8B     │  │ nomic-embed-text   │ │
          │  │ (chat/compl.)│  │ (embeddings)       │ │
          │  └──────────────┘  └────────────────────┘ │
          │    Port :11434 (OpenAI-compatible API)     │
          └───────────────────────────────────────────┘
```

### 3.3 Flux de données — Requête client

```
1. Client envoie message (WhatsApp/Chat/Email/...)
       │
2. Chatwoot reçoit → inbox du pro concerné
       │
3. Webhook → Sweb Orchestrator
       │
4. Router identifie tenant_id via inbox_id
       │
5. Requête pgvector : SELECT embedding <=> query WHERE tenant_id = ?
       │  (résultat en ~5-15ms, top-5 chunks pertinents)
       │
6. Prompt assemblé : system_prompt + rag_context + conversation_history + user_message
       │
7. Ollama /v1/chat/completions (Qwen3-8B)
       │  (génération ~3-6s pour ~200 tokens)
       │
8. Réponse renvoyée via API Chatwoot → canal d'origine
       │
9. Si confiance < seuil → escalade vers le pro humain
```

---

## 4. Composants à développer

### 4.1 Composants existants (consolidés dans le projet)

| Composant | Localisation projet | Statut |
|-----------|-------------------|--------|
| Docker Compose (Chatwoot + PG + Redis + Ollama) | `docker/docker-compose.yml` | Prêt |
| Configuration environnement | `docker/.env.example` | Prêt |
| Script setup automatique | `scripts/setup-dev.sh` | Prêt |
| Script health check | `scripts/test-stack.sh` | Prêt |
| Nginx reverse proxy (prod) | `docker/nginx/nginx.prod.conf` | Prêt |
| Client API Chatwoot (TypeScript) | `orchestrator/src/chatwoot/client.ts` | Prêt |
| Webhook handler Express.js | `orchestrator/src/chatwoot/webhook.ts` | Prêt |
| Event dispatcher + handlers | `orchestrator/src/chatwoot/handler.ts` | Prêt |

### 4.2 Composants à développer

| Composant | Localisation cible | Phase | Effort |
|-----------|-------------------|-------|--------|
| **Router multi-tenant** | `orchestrator/src/tenant/router.ts` | Phase 1 | 2 jours |
| **API d'ingestion RAG** | `orchestrator/src/rag/ingestion.ts` | Phase 1 | 2 jours |
| **Recherche vectorielle** | `orchestrator/src/rag/retrieval.ts` | Phase 1 | 1 jour |
| **Service de provisioning** | `orchestrator/src/tenant/provisioning.ts` | Phase 1 | 1.5 jours |
| **Schéma pgvector multi-tenant** | `orchestrator/src/db/migrations/` | Phase 1 | 0.5 jour |
| **Service IA (Ollama + prompts)** | `orchestrator/src/ai/` | Phase 1 | 2 jours |
| **Tests de charge** | `orchestrator/tests/load/` | Phase 2 | 4 jours |
| **Monitoring / Dashboard** | `orchestrator/src/monitoring/` | Phase 4 | 3 jours |

---

## 5. Phase 0 — Infrastructure de développement local

> **Objectif** : Avoir un environnement de dev complet et reproductible en local (Windows 11 + Docker Desktop) avec tous les services fonctionnels.

### 5.0 Prérequis machine de développement

| Composant | Minimum | Recommandé |
|-----------|---------|------------|
| OS | Windows 11 Pro | Windows 11 Pro |
| RAM | 16 Go | 32 Go |
| CPU | 8 cœurs | 12+ cœurs |
| GPU | — (CPU mode Ollama) | NVIDIA RTX 3060+ (12 Go VRAM) |
| Disque | 50 Go libres | 100 Go SSD NVMe |
| Docker Desktop | 4.25+ avec WSL2 | Dernière version |
| Node.js | 20 LTS | 22 LTS |

> **Note GPU** : En dev local sans GPU NVIDIA, Ollama fonctionne en mode CPU. Les réponses seront plus lentes (~15-30s au lieu de 3-6s) mais fonctionnellement identiques. Acceptable pour le développement.

### 5.1 Structure du projet cible

```
chatwoot/
├── docker/                          # Infrastructure Docker
│   ├── docker-compose.yml           # Stack complète (Chatwoot + PG + Redis + Ollama)
│   ├── docker-compose.dev.yml       # Overrides pour dev local
│   ├── docker-compose.prod.yml      # Overrides pour production
│   ├── nginx/
│   │   ├── nginx.dev.conf           # Config Nginx dev (HTTP, pas de SSL)
│   │   └── nginx.prod.conf          # Config Nginx prod (SSL + WebSocket)
│   ├── .env.example                 # Template des variables d'environnement
│   └── .env                         # Variables locales (gitignored)
│
├── orchestrator/                    # Service Node.js/TypeScript custom
│   ├── src/
│   │   ├── index.ts                 # Point d'entrée Express.js
│   │   ├── config/
│   │   │   └── env.ts               # Configuration centralisée
│   │   ├── chatwoot/
│   │   │   ├── client.ts            # Client API Chatwoot (adapté de files/)
│   │   │   ├── webhook.ts           # Handler webhook (adapté de files/)
│   │   │   └── types.ts             # Types Chatwoot
│   │   ├── tenant/
│   │   │   ├── router.ts            # Router inbox → tenant_id
│   │   │   ├── provisioning.ts      # Création inbox + RAG à l'inscription
│   │   │   └── types.ts             # Types tenant
│   │   ├── rag/
│   │   │   ├── ingestion.ts         # Pipeline : données Sweb → chunks → embeddings → pgvector
│   │   │   ├── retrieval.ts         # Recherche vectorielle multi-tenant
│   │   │   ├── chunker.ts           # Découpage intelligent des documents
│   │   │   └── types.ts             # Types RAG
│   │   ├── ai/
│   │   │   ├── ollama.ts            # Client Ollama (OpenAI-compatible)
│   │   │   ├── prompts.ts           # System prompts et templates
│   │   │   ├── intent.ts            # Détection d'intention
│   │   │   └── types.ts             # Types AI
│   │   └── monitoring/
│   │       ├── health.ts            # Endpoints santé
│   │       └── metrics.ts           # Métriques Prometheus (V1.2)
│   ├── tests/
│   │   ├── unit/                    # Tests unitaires
│   │   ├── integration/             # Tests d'intégration
│   │   └── load/                    # Scripts de test de charge (k6/Artillery)
│   ├── package.json
│   ├── tsconfig.json
│   └── Dockerfile
│
├── scripts/                         # Scripts d'automatisation
│   ├── setup-dev.sh                 # Installation dev locale
│   ├── setup-prod.sh                # Installation production
│   ├── test-stack.sh                # Health checks (adapté de files (1)/)
│   ├── seed-dev-data.sh             # Données de test pour dev
│   └── run-load-tests.sh            # Lancement tests de charge
│
├── docs/                            # Documentation
│   ├── ARCHITECTURE.md              # Ce document (architecture détaillée)
│   ├── API.md                       # Documentation API orchestrateur
│   ├── DEPLOYMENT.md                # Guide de déploiement
│   ├── LOAD_TEST_RESULTS.md         # Résultats des tests de charge
│   └── RUNBOOK.md                   # Procédures opérationnelles
│
├── .gitignore
├── CAHIER_DES_CHARGES_TECHNIQUES.md # Ce fichier
└── README.md                        # Quick start
```

### 5.2 Étapes de mise en place (Phase 0)

#### Étape 0.1 — Structure du projet et Docker
- [ ] Créer la structure de dossiers cible
- [ ] Créer `docker/docker-compose.yml` (stack complète)
- [ ] Créer `docker/docker-compose.dev.yml` (overrides dev : ports exposés, volumes bindmount, logs debug)
- [ ] Créer `docker/nginx/nginx.prod.conf` (SSL + WebSocket)
- [ ] Créer `docker/nginx/nginx.dev.conf` (HTTP simple, pas de SSL)
- [ ] Créer `scripts/setup-dev.sh` (installation dev locale)
- [ ] Créer `scripts/test-stack.sh` (health checks)
- [ ] Créer `docker/.env.example` (template variables)

#### Étape 0.2 — Lancement du stack Docker
- [ ] Démarrer Docker Desktop avec WSL2
- [ ] Exécuter `scripts/setup-dev.sh`
- [ ] Vérifier : PostgreSQL + pgvector opérationnel
- [ ] Vérifier : Redis opérationnel
- [ ] Vérifier : Chatwoot accessible sur `http://localhost:3000`
- [ ] Vérifier : Ollama API accessible sur `http://localhost:11434`
- [ ] Vérifier : Modèles Qwen3-8B et nomic-embed-text téléchargés
- [ ] Exécuter `scripts/test-stack.sh` — tous les checks verts

#### Étape 0.3 — Configuration initiale Chatwoot
- [ ] Créer le compte admin Chatwoot
- [ ] Créer un "Account" Sweb
- [ ] Créer 2 inboxes de test (simulant 2 pros)
- [ ] Configurer Captain AI → endpoint `http://ollama:11434/v1`
- [ ] Tester manuellement un échange via le widget live chat
- [ ] Vérifier que Captain AI répond via Qwen3-8B

#### Étape 0.4 — Initialisation du projet orchestrateur
- [ ] `npm init` dans `orchestrator/`
- [ ] Installer les dépendances : `express`, `pg`, `pgvector`, `openai` (client compatible Ollama)
- [ ] Configurer TypeScript, ESLint, Prettier
- [ ] Créer `orchestrator/src/chatwoot/client.ts` (client API Chatwoot)
- [ ] Créer `orchestrator/src/chatwoot/webhook.ts` (handler webhook)
- [ ] Créer `orchestrator/src/chatwoot/handler.ts` (event dispatcher)
- [ ] Créer le Dockerfile de l'orchestrateur
- [ ] Ajouter l'orchestrateur au `docker-compose.dev.yml`
- [ ] Vérifier : l'orchestrateur démarre et reçoit les webhooks Chatwoot

### 5.3 Livrables Phase 0

| # | Livrable | Critère de validation |
|---|---------|----------------------|
| L0.1 | Stack Docker fonctionnel en local | `test-stack.sh` → 100% pass |
| L0.2 | Chatwoot accessible avec Captain AI | Conversation test via widget → réponse IA |
| L0.3 | Orchestrateur Node.js démarré | Reçoit et log les webhooks Chatwoot |
| L0.4 | Documentation setup dev | Un nouveau dev peut setup en < 30 min |

---

## 6. Phase 1 — Couche d'orchestration multi-tenant

> **Objectif** : Développer les composants custom qui manquent — le cœur métier de l'intégration Sweb/Chatwoot.

### 6.1 Composant 1 — Schéma pgvector multi-tenant

#### Table `tenant_documents`
```sql
CREATE TABLE IF NOT EXISTS tenant_documents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       VARCHAR(64) NOT NULL,        -- ID du pro Sweb
    source_type     VARCHAR(32) NOT NULL,         -- 'services', 'faq', 'bio', 'templates'
    source_id       VARCHAR(128),                 -- ID de l'objet source dans Sweb
    content         TEXT NOT NULL,                 -- Contenu brut du chunk
    metadata        JSONB DEFAULT '{}',           -- Métadonnées (titre, catégorie, etc.)
    embedding       vector(768) NOT NULL,          -- Vecteur nomic-embed-text
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Index pour recherche par tenant
CREATE INDEX idx_tenant_documents_tenant ON tenant_documents(tenant_id);

-- Index vectoriel pour recherche sémantique (IVFFlat)
-- lists = sqrt(nombre_vecteurs_attendu) ≈ 100 pour 10000 vecteurs
CREATE INDEX idx_tenant_documents_embedding ON tenant_documents
    USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- Index composite pour recherche filtrée par tenant
CREATE INDEX idx_tenant_documents_tenant_source ON tenant_documents(tenant_id, source_type);
```

#### Table `tenant_config`
```sql
CREATE TABLE IF NOT EXISTS tenant_config (
    tenant_id           VARCHAR(64) PRIMARY KEY,
    chatwoot_inbox_id   INTEGER NOT NULL,
    chatwoot_account_id INTEGER NOT NULL,
    business_name       VARCHAR(255) NOT NULL,
    language            VARCHAR(5) DEFAULT 'fr',
    ai_enabled          BOOLEAN DEFAULT true,
    ai_personality      TEXT,                    -- Instructions custom pour le bot
    escalation_message  TEXT DEFAULT 'Je transfère votre message à l''artiste.',
    widget_color        VARCHAR(7) DEFAULT '#1F93FF',
    created_at          TIMESTAMPTZ DEFAULT NOW(),
    updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_tenant_config_inbox ON tenant_config(chatwoot_inbox_id);
```

### 6.2 Composant 2 — Router multi-tenant (`tenant/router.ts`)

```
Webhook Chatwoot (message_created)
       │
       ▼
[Extraire inbox_id du payload]
       │
       ▼
[SELECT tenant_id FROM tenant_config WHERE chatwoot_inbox_id = ?]
       │
       ├── tenant trouvé → pipeline IA (RAG + LLM)
       │
       └── tenant non trouvé → log warning, ignorer
```

**Règles de routage** :
- Ignorer les messages envoyés par le bot lui-même (`message_type !== 'incoming'`)
- Ignorer les conversations déjà assignées à un agent humain
- Respecter le flag `ai_enabled` du tenant
- Rate limit : max 5 requêtes/seconde par tenant

### 6.3 Composant 3 — Pipeline RAG (`rag/`)

#### Ingestion (`rag/ingestion.ts`)
```
Données source (API Sweb / Webhook)
       │
       ▼
[Chunking] → Découpe en segments de ~200 tokens
       │     Stratégie : split par paragraphe, puis par phrase
       │     Overlap : 50 tokens entre chunks
       │
       ▼
[Embedding] → POST http://ollama:11434/api/embeddings
       │       model: "nomic-embed-text"
       │       Batch de 10 chunks max
       │
       ▼
[Upsert pgvector] → INSERT ... ON CONFLICT (tenant_id, source_id) DO UPDATE
       │
       ▼
[Log] → Nombre de vecteurs créés/mis à jour
```

**Sources de données par tenant** :

| Source | Endpoint Sweb | Fréquence de sync |
|--------|--------------|-------------------|
| Services + tarifs | `GET /api/pros/:id/services` | Webhook on_update |
| FAQ / Politique | `GET /api/pros/:id/faq` | Webhook on_update |
| Bio + horaires | `GET /api/pros/:id/profile` | Webhook on_update |
| Templates de réponse | `GET /api/pros/:id/templates` | Webhook on_update |

#### Retrieval (`rag/retrieval.ts`)
```typescript
async function retrieveContext(tenantId: string, query: string, topK: number = 5): Promise<RagResult[]> {
    // 1. Embed la query
    const queryEmbedding = await embedText(query);

    // 2. Recherche vectorielle filtrée par tenant
    const results = await pool.query(`
        SELECT content, metadata, 1 - (embedding <=> $1::vector) AS similarity
        FROM tenant_documents
        WHERE tenant_id = $2
        ORDER BY embedding <=> $1::vector
        LIMIT $3
    `, [queryEmbedding, tenantId, topK]);

    // 3. Filtrer par seuil de similarité (> 0.7)
    return results.rows.filter(r => r.similarity > 0.7);
}
```

### 6.4 Composant 4 — Service IA (`ai/`)

#### System prompt template (`ai/prompts.ts`)
```
Tu es l'assistant virtuel de {business_name}, un(e) tatoueur/tatoueuse professionnel(le).

RÈGLES STRICTES :
1. Réponds UNIQUEMENT à partir du contexte fourni ci-dessous.
2. Si tu ne trouves pas l'information dans le contexte, dis : "{escalation_message}"
3. Sois chaleureux, professionnel et concis (max 3 phrases).
4. Ne donne JAMAIS de conseils médicaux.
5. Pour les réservations, guide vers le formulaire de demande.
6. Langue : {language}

CONTEXTE (base de connaissances de {business_name}) :
{rag_context}

HISTORIQUE DE CONVERSATION :
{conversation_history}
```

#### Détection d'intention (`ai/intent.ts`)

| Intention | Mots-clés / Patterns | Action |
|-----------|----------------------|--------|
| `booking` | "réserver", "rendez-vous", "dispo", "quand" | Lien vers formulaire de demande |
| `pricing` | "prix", "tarif", "combien", "coût" | Réponse RAG (grille tarifaire) |
| `faq` | "arrhes", "annulation", "aftercare", "retouche" | Réponse RAG (FAQ) |
| `human_handoff` | "parler à quelqu'un", "humain", "vrai personne" | Escalade immédiate |
| `general` | (défaut) | Réponse RAG générale |

### 6.5 Composant 5 — Provisioning (`tenant/provisioning.ts`)

```
Webhook Sweb : nouveau pro inscrit
       │
       ▼
[1. Créer inbox Chatwoot]
       │  POST /api/v1/accounts/{account}/inboxes
       │  { name: "Pro - {business_name}", channel: { type: "web_widget" } }
       │
       ▼
[2. Configurer le widget]
       │  Couleur, message d'accueil, horaires
       │
       ▼
[3. Créer tenant_config]
       │  INSERT INTO tenant_config (tenant_id, chatwoot_inbox_id, ...)
       │
       ▼
[4. Ingérer les données RAG initiales]
       │  Fetch services + FAQ + bio → chunking → embedding → pgvector
       │
       ▼
[5. Retourner le widget script]
       │  <script>window.chatwootSettings = {...}; </script>
```

### 6.6 Livrables Phase 1

| # | Livrable | Effort estimé | Critère de validation |
|---|---------|--------------|----------------------|
| L1.1 | Schéma pgvector + migrations | 0.5 jour | Tables créées, index fonctionnels |
| L1.2 | Router multi-tenant | 2 jours | Routage correct pour 2 tenants de test |
| L1.3 | Pipeline ingestion RAG | 2 jours | Données de test vectorisées, requête sémantique fonctionnelle |
| L1.4 | Service IA (Ollama + prompts) | 2 jours | Réponse contextuelle en < 10s (mode CPU) |
| L1.5 | API provisioning | 1.5 jours | Création auto d'un tenant complet |
| L1.6 | Tests unitaires + intégration | 1 jour | > 80% couverture sur les composants critiques |
| L1.7 | Documentation API | 0.5 jour | Swagger/OpenAPI pour l'orchestrateur |
| **Total** | | **~9.5 jours** | |

---

## 7. Phase 2 — Tests de charge et benchmarks

> **Objectif** : Valider les performances et identifier les limites du système avant le déploiement production.

### 7.1 Environnement de test

| Paramètre | Valeur |
|-----------|--------|
| Outil de test | k6 (Grafana) ou Artillery |
| Machine de test | Machine locale ou VPS dédié |
| Durée par test | 5 min warm-up + 15 min sustained + 5 min cool-down |
| Données de test | 50 tenants simulés, ~2650 vecteurs au total |

### 7.2 Scénarios de test

#### Scénario 1 — Recherche vectorielle pure (pgvector)

| Métrique | Cible | Seuil d'alerte |
|---------|-------|----------------|
| Latence P50 | < 5 ms | > 10 ms |
| Latence P95 | < 15 ms | > 30 ms |
| Latence P99 | < 25 ms | > 50 ms |
| Throughput | > 500 req/s | < 200 req/s |

**Test** : 1000 requêtes de recherche sémantique réparties sur 50 tenants.

#### Scénario 2 — Inférence LLM (Ollama/Qwen3-8B)

| Métrique | Cible (GPU) | Cible (CPU) | Seuil d'alerte |
|---------|------------|------------|----------------|
| Latence P50 | < 4 s | < 15 s | > 8 s (GPU) |
| Latence P95 | < 6 s | < 25 s | > 12 s (GPU) |
| Concurrence max | 10 simultanés | 2 simultanés | — |
| Tokens/seconde | > 30 t/s | > 5 t/s | < 20 t/s (GPU) |

**Test** : Rampe de 1 à 15 requêtes simultanées, mesure du point de saturation.

#### Scénario 3 — Pipeline complet (end-to-end)

| Métrique | Cible (GPU) | Cible (CPU) | Seuil d'alerte |
|---------|------------|------------|----------------|
| Latence E2E P50 | < 5 s | < 20 s | > 8 s (GPU) |
| Latence E2E P95 | < 8 s | < 30 s | > 15 s (GPU) |
| Messages/minute | > 20 | > 3 | < 10 (GPU) |

**Test** : Simulation d'un flux réaliste — webhook → routing → RAG → LLM → réponse.

#### Scénario 4 — Ingestion bulk

| Métrique | Cible |
|---------|-------|
| Temps d'ingestion 1 tenant (~53 vecteurs) | < 5 s |
| Temps d'ingestion 50 tenants (batch) | < 2 min |
| Temps d'ingestion 200 tenants (batch) | < 8 min |

**Test** : Ingestion séquentielle et parallèle de données tenant.

#### Scénario 5 — Montée en charge progressive

```
Temps  0m   5m   10m  15m  20m  25m
Users  1    5    10   20   30   50
       │    │    │    │    │    │
       └────┴────┴────┴────┴────┘
       Mesure continue : latence, erreurs, CPU, RAM, GPU
```

### 7.3 Métriques système à collecter

| Métrique | Source | Seuil critique |
|---------|--------|---------------|
| CPU usage (Chatwoot) | Docker stats | > 80% sustained |
| RAM usage (Chatwoot) | Docker stats | > 85% |
| CPU usage (Ollama) | Docker stats | > 90% (attendu en charge) |
| GPU utilization | nvidia-smi | > 95% sustained |
| GPU memory | nvidia-smi | > 90% |
| PostgreSQL connections | pg_stat_activity | > 80% du max |
| PostgreSQL query time | pg_stat_statements | > 100 ms |
| Redis memory | redis-cli info | > 200 Mo |
| Sidekiq queue depth | Sidekiq API | > 100 jobs pending |
| Sidekiq latency | Sidekiq API | > 5 s |

### 7.4 Rapport de benchmark attendu

Le rapport (`docs/LOAD_TEST_RESULTS.md`) contiendra :
1. Configuration matérielle exacte utilisée
2. Résultats bruts par scénario (tableaux + graphiques)
3. Points de saturation identifiés
4. Recommandations de scaling
5. Comparaison CPU vs GPU
6. Projection pour 200/1000/5000 pros

### 7.5 Livrables Phase 2

| # | Livrable | Effort estimé |
|---|---------|--------------|
| L2.1 | Scripts de test k6/Artillery | 1.5 jours |
| L2.2 | Données de seed pour 50 tenants | 0.5 jour |
| L2.3 | Exécution des 5 scénarios | 1 jour |
| L2.4 | Rapport de benchmark complet | 1 jour |
| **Total** | | **~4 jours** |

---

## 8. Phase 3 — Pré-production et qualité IA

> **Objectif** : Valider la qualité des réponses IA en français et préparer le déploiement sur VPS.

### 8.1 Benchmark qualité français

#### Dataset de test : 100 questions types

| Catégorie | Nb questions | Exemples |
|-----------|-------------|----------|
| Tarifs | 20 | "Combien coûte un tattoo bras complet ?", "C'est quoi vos prix ?" |
| Disponibilité | 15 | "Vous êtes dispo quand ?", "Je peux venir samedi ?" |
| Aftercare | 15 | "Comment prendre soin de mon tattoo ?", "C'est normal que ça pèle ?" |
| Arrhes / Annulation | 15 | "Faut payer un acompte ?", "Je peux annuler mon rdv ?" |
| Style / Portfolio | 10 | "Vous faites du réaliste ?", "Je peux voir vos travaux ?" |
| Hors sujet | 10 | "Quel temps fait-il ?", "Tu peux me faire un logo ?" |
| Escalade humaine | 10 | "Je veux parler au tatoueur", "C'est un robot ?" |
| Edge cases | 5 | Messages vides, emojis seuls, messages très longs |

#### Critères d'évaluation

| Critère | Score | Seuil de passage |
|---------|-------|-----------------|
| **Pertinence** : la réponse utilise le bon contexte RAG | 0-5 | ≥ 4/5 sur 80% des questions |
| **Justesse** : pas d'hallucination, info correcte | 0-5 | ≥ 4/5 sur 90% des questions |
| **Qualité français** : grammaire, naturel, ton | 0-5 | ≥ 3/5 sur 90% des questions |
| **Escalade** : escalade correcte quand nécessaire | Pass/Fail | 100% des cas "hors sujet" |
| **Latence** : temps de réponse acceptable | Secondes | < 6s (GPU) sur 95% des cas |

### 8.2 Fallback Mistral 7B

Si Qwen3-8B échoue sur le benchmark français (< 3/5 sur qualité français) :
1. Télécharger Mistral 7B via Ollama
2. Réexécuter le benchmark avec les mêmes 100 questions
3. Comparer les scores
4. Décider du modèle final

### 8.3 Déploiement pré-production

| Étape | Détail |
|-------|--------|
| Provisionner VPS GPU | Hetzner CCX33 ou équivalent (8 vCPU, 32 Go RAM, GPU) |
| Déployer le stack | `docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d` |
| Configurer DNS | `chat.sweb.app` → IP du VPS |
| Configurer SSL | Let's Encrypt via Certbot |
| Configurer firewall | UFW : 80, 443, 22 uniquement |
| Configurer monitoring | Uptime checks, alertes email |
| Beta 5-10 pros | Invitation manuelle, feedback structuré |

### 8.4 Livrables Phase 3

| # | Livrable | Effort estimé |
|---|---------|--------------|
| L3.1 | Dataset 100 questions + script d'évaluation | 1 jour |
| L3.2 | Rapport qualité IA (Qwen3 + optionnel Mistral) | 1 jour |
| L3.3 | VPS provisionné et stack déployé | 1 jour |
| L3.4 | SSL + DNS + firewall configurés | 0.5 jour |
| L3.5 | Beta testée avec 5-10 pros | 3 jours (itératif) |
| **Total** | | **~6.5 jours** |

---

## 9. Phase 4 — Production et monitoring

> **Objectif** : Passage en production avec monitoring, alerting et procédures opérationnelles.

### 9.1 Checklist production

- [ ] Tous les tests de charge passent (Phase 2)
- [ ] Benchmark qualité IA validé (Phase 3)
- [ ] Beta feedback intégré
- [ ] Backup automatique PostgreSQL configuré (pg_dump quotidien)
- [ ] Monitoring uptime configuré (Uptime Kuma ou équivalent)
- [ ] Alertes configurées (Slack/email) pour :
  - Service down
  - Latence P95 > 10s
  - CPU > 90% sustained > 5 min
  - Erreur rate > 5%
  - Sidekiq queue > 200 jobs
- [ ] Runbook opérationnel documenté
- [ ] Procédure de rollback testée
- [ ] RGPD : registre de traitement à jour

### 9.2 Procédures opérationnelles

#### Backup
```bash
# Backup quotidien PostgreSQL (cron 02:00 UTC)
docker exec postgres pg_dump -U chatwoot -Fc chatwoot_production > /backups/chatwoot_$(date +%Y%m%d).dump

# Rétention : 30 jours local, 90 jours S3
```

#### Mise à jour Chatwoot
```bash
# 1. Backup
# 2. Pull nouvelle image
docker compose pull chatwoot-rails
# 3. Restart avec migration
docker compose up -d
docker exec chatwoot-rails bundle exec rails db:migrate
# 4. Vérifier test-stack.sh
# 5. Rollback si échec : docker compose down && docker compose up -d (ancienne image)
```

#### Mise à jour modèle IA
```bash
# Transparent : Ollama gère le versioning
docker exec ollama ollama pull qwen3:8b
# Réexécuter le benchmark qualité avant activation en prod
```

### 9.3 Livrables Phase 4

| # | Livrable | Effort estimé |
|---|---------|--------------|
| L4.1 | Monitoring + alertes configurés | 1 jour |
| L4.2 | Backup automatique | 0.5 jour |
| L4.3 | Runbook opérationnel | 1 jour |
| L4.4 | Go-live production | 0.5 jour |
| **Total** | | **~3 jours** |

---

## 10. Spécifications API

### 10.1 API Orchestrateur Sweb

#### Endpoints publics (appelés par Sweb backend)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `POST` | `/api/tenants` | Provisionner un nouveau tenant (pro) |
| `DELETE` | `/api/tenants/:tenantId` | Supprimer un tenant et ses données |
| `PUT` | `/api/tenants/:tenantId/rag` | Déclencher la re-vectorisation |
| `GET` | `/api/tenants/:tenantId/widget` | Obtenir le script widget |
| `GET` | `/api/health` | Health check |

#### Endpoints webhook (appelés par Chatwoot)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `POST` | `/webhooks/chatwoot` | Réception des événements Chatwoot |

#### Authentification

- API Sweb → Orchestrateur : Bearer token (partagé, rotatif)
- Chatwoot → Orchestrateur : HMAC-SHA256 signature sur le payload

### 10.2 Formats de payload

#### POST `/api/tenants` — Créer un tenant
```json
{
    "tenant_id": "pro_abc123",
    "business_name": "Ink Master Studio",
    "language": "fr",
    "widget_color": "#FF5733",
    "ai_personality": "Tu es chaleureux et passionné par le tattoo.",
    "data": {
        "services": [...],
        "faq": [...],
        "profile": {...},
        "templates": [...]
    }
}
```

#### Réponse
```json
{
    "tenant_id": "pro_abc123",
    "chatwoot_inbox_id": 42,
    "widget_token": "abc123xyz",
    "widget_script": "<script>...</script>",
    "rag_status": {
        "vectors_created": 53,
        "ingestion_time_ms": 1847
    }
}
```

---

## 11. Modèle de données

### 11.1 Diagramme entité-relation (tables custom)

```
┌─────────────────────┐       ┌─────────────────────────┐
│   tenant_config     │       │   tenant_documents      │
├─────────────────────┤       ├─────────────────────────┤
│ tenant_id (PK)      │──1:N──│ id (PK, UUID)           │
│ chatwoot_inbox_id   │       │ tenant_id (FK)          │
│ chatwoot_account_id │       │ source_type             │
│ business_name       │       │ source_id               │
│ language            │       │ content                 │
│ ai_enabled          │       │ metadata (JSONB)        │
│ ai_personality      │       │ embedding (vector 768)  │
│ escalation_message  │       │ created_at              │
│ widget_color        │       │ updated_at              │
│ created_at          │       └─────────────────────────┘
│ updated_at          │
└─────────────────────┘
```

### 11.2 Volumétrie estimée

| Palier | Tenants | Vecteurs | Taille PG (données + index) |
|--------|---------|----------|----------------------------|
| Dev/Test | 5 | ~265 | < 5 Mo |
| Lancement (50 pros) | 50 | ~2 790 | ~15 Mo |
| Croissance (200 pros) | 200 | ~10 740 | ~60 Mo |
| Scale (1000 pros) | 1 000 | ~53 140 | ~300 Mo |
| Max (5000 pros) | 5 000 | ~265 140 | ~1.5 Go |

---

## 12. Sécurité et conformité RGPD

### 12.1 Mesures de sécurité

| Domaine | Mesure | Implémentation |
|---------|--------|---------------|
| **Transport** | TLS 1.2+ obligatoire | Nginx SSL avec Let's Encrypt |
| **Authentification API** | Bearer token + HMAC webhook | Middleware Express.js |
| **Secrets** | Générés aléatoirement, jamais en clair | `.env` gitignored, `openssl rand` |
| **Accès serveur** | SSH key-only, fail2ban | Configuration VPS |
| **Firewall** | Ports 22, 80, 443 uniquement | UFW |
| **Headers sécurité** | X-Frame-Options, CSP, HSTS | Nginx config |
| **Rate limiting** | Rack::Attack (Chatwoot) + Express rate-limit | Configuration applicative |
| **Injection SQL** | Requêtes paramétrées, pg pool | Code TypeScript |
| **XSS** | Sanitisation des inputs webhook | Middleware |

### 12.2 Conformité RGPD

| Exigence | Implémentation |
|----------|---------------|
| **Base légale** | Intérêt légitime (support client) + consentement (widget) |
| **Minimisation** | Seules les données nécessaires au RAG sont vectorisées |
| **Localisation** | 100% self-hosted en UE (Hetzner Falkenstein/Helsinki) |
| **Droit à l'effacement** | `DELETE /api/tenants/:id` supprime toutes les données + vecteurs |
| **Droit d'accès** | Export possible via API Chatwoot |
| **Sous-traitants** | Aucun — tout est hébergé en interne |
| **Durée de conservation** | Conversations : 24 mois. Vecteurs RAG : tant que le pro est actif. |
| **Registre de traitement** | À documenter dans le registre Sweb |
| **DPO** | À désigner si > 250 pros avec données sensibles |

### 12.3 Données personnelles traitées

| Donnée | Type | Stockage | Durée |
|--------|------|----------|-------|
| Messages clients | Communication | PostgreSQL (Chatwoot) | 24 mois |
| Nom/email/téléphone client | Contact | PostgreSQL (Chatwoot) | 24 mois |
| Services/tarifs du pro | Métier | pgvector (embeddings) | Durée abonnement |
| FAQ/politique du pro | Métier | pgvector (embeddings) | Durée abonnement |

---

## 13. Plan de tests

### 13.1 Tests unitaires

| Module | Tests | Couverture cible |
|--------|-------|-----------------|
| `tenant/router.ts` | Routage correct, tenant inconnu, message bot ignoré | > 90% |
| `rag/chunker.ts` | Découpage correct, overlap, edge cases | > 90% |
| `rag/ingestion.ts` | Insertion, upsert, suppression | > 85% |
| `rag/retrieval.ts` | Recherche correcte, filtrage tenant, seuil similarité | > 90% |
| `ai/prompts.ts` | Assemblage prompt, injection contexte | > 90% |
| `ai/intent.ts` | Détection chaque intention, cas ambigus | > 85% |
| `chatwoot/webhook.ts` | Vérification HMAC, parsing payload | > 90% |

### 13.2 Tests d'intégration

| Scénario | Description |
|----------|-------------|
| E2E message → réponse | Webhook simulé → routing → RAG → LLM → message envoyé |
| Provisioning complet | API create tenant → inbox créée → RAG ingéré → widget généré |
| Re-vectorisation | Update données → webhook → nouveaux vecteurs → anciens supprimés |
| Multi-tenant isolation | 2 tenants, requête identique → contextes RAG différents |
| Escalade humaine | Message "je veux un humain" → conversation assignée à un agent |

### 13.3 Tests de charge

Détaillés en [Phase 2](#7-phase-2--tests-de-charge-et-benchmarks).

### 13.4 Tests de sécurité

| Test | Description |
|------|-------------|
| HMAC invalide | Webhook avec signature incorrecte → rejeté (401) |
| Bearer token invalide | API sans/mauvais token → rejeté (401) |
| Injection SQL | Payloads malicieux dans tenant_id, query → requêtes paramétrées |
| XSS webhook | Payload avec `<script>` → sanitisé |
| Cross-tenant access | Tenant A ne peut pas accéder aux vecteurs de Tenant B |

---

## 14. Critères d'acceptation

### 14.1 Critères par phase

| Phase | Critère | Mesure |
|-------|---------|--------|
| **Phase 0** | Stack Docker up avec tous les services | `test-stack.sh` → 100% pass |
| **Phase 0** | Captain AI répond via Qwen3-8B | Test manuel via widget |
| **Phase 1** | Router multi-tenant fonctionnel | 2 tenants test → réponses correctes et isolées |
| **Phase 1** | Ingestion RAG < 5s par tenant | Chronomètre sur API |
| **Phase 1** | Provisioning end-to-end | API call → inbox + RAG + widget en < 30s |
| **Phase 2** | Latence E2E P95 < 8s (GPU) | Rapport k6 |
| **Phase 2** | 0 erreur sous 10 requêtes simultanées | Rapport k6 |
| **Phase 3** | Score qualité français ≥ 3/5 sur 90% | Benchmark 100 questions |
| **Phase 3** | Taux escalade correcte = 100% | Benchmark questions hors sujet |
| **Phase 4** | Uptime > 99.5% sur 7 jours de beta | Monitoring |
| **Phase 4** | Backup/restore testé | Procédure exécutée et documentée |

### 14.2 Definition of Done globale

Le projet est considéré **prêt pour la production** quand :
- [ ] Tous les critères ci-dessus sont validés
- [ ] La documentation est complète (API, runbook, architecture)
- [ ] Le code est reviewé et mergé sur la branche principale
- [ ] Les 5-10 pros beta ont validé l'expérience
- [ ] Le monitoring et les alertes sont opérationnels

---

## 15. Risques et mitigations

| # | Risque | Probabilité | Impact | Mitigation | Responsable |
|---|--------|------------|--------|------------|-------------|
| R1 | Qualité français Qwen3 insuffisante | Faible | Moyen | Benchmark Phase 3 + fallback Mistral 7B | Lead IA |
| R2 | Latence > 10s sous charge | Moyen | Élevé | Tests Phase 2, scaling GPU horizontal | Lead Infra |
| R3 | Hallucinations LLM | Moyen | Élevé | RAG strict + escalade auto + seuil similarité 0.7 | Lead IA |
| R4 | Fuite données cross-tenant | Faible | Critique | Tests isolation Phase 1, audit SQL | Lead Sécu |
| R5 | Chatwoot breaking change | Faible | Moyen | Pin version Docker, tester upgrades en staging | Lead Infra |
| R6 | GPU VPS indisponible | Très faible | Élevé | Provider backup (Hetzner + OVH), mode CPU dégradé | Lead Infra |
| R7 | Dépassement capacité PG | Très faible | Moyen | Monitoring connexions, PgBouncer si nécessaire | Lead Infra |
| R8 | RGPD non-conformité | Faible | Critique | Audit RGPD Phase 4, DPO à 250+ pros | Lead Légal |

---

## 16. Annexes

### 16.1 Planning récapitulatif

```
Phase 0 — Infra dev local          ████████░░░░░░░░░░░░░░░░  ~4 jours
Phase 1 — Orchestration multi-tenant  ░░░░████████████░░░░░░  ~9.5 jours
Phase 2 — Tests de charge              ░░░░░░░░░░░████░░░░░░  ~4 jours
Phase 3 — Pré-prod + qualité IA           ░░░░░░░░░░░░██████  ~6.5 jours
Phase 4 — Production + monitoring              ░░░░░░░░░░████  ~3 jours
                                    ─────────────────────────
                                    Total : ~27 jours ouvrés (~5.5 semaines)
```

### 16.2 Estimation des coûts infra (rappel)

| Composant | 50 pros | 200 pros | 1 000 pros |
|-----------|---------|----------|------------|
| VPS GPU | ~50 € | ~50 € | ~100-200 € |
| VPS Chatwoot | ~30 € | ~30 € | ~60 € |
| Licence Chatwoot | ~35 € | ~52 € | ~70 € |
| Stockage RAG | ~0 € | ~0 € | < 1 € |
| **Total** | **~115 €** | **~132 €** | **~231 €** |

### 16.3 Glossaire

| Terme | Définition |
|-------|-----------|
| **RAG** | Retrieval-Augmented Generation — technique combinant recherche vectorielle et génération LLM |
| **Tenant** | Un professionnel (tatoueur) sur la plateforme Sweb |
| **Embedding** | Représentation vectorielle d'un texte en dimension 768 |
| **pgvector** | Extension PostgreSQL pour le stockage et la recherche de vecteurs |
| **Captain AI** | Fonctionnalité IA native de Chatwoot (nécessite licence Premium) |
| **Inbox** | Boîte de réception Chatwoot associée à un canal de communication |
| **Chunk** | Fragment de document (~200 tokens) utilisé pour le RAG |
| **IVFFlat** | Algorithme d'indexation vectorielle approximative (Inverted File with Flat compression) |
| **HMAC-SHA256** | Algorithme de signature pour vérifier l'authenticité des webhooks |

### 16.4 Références

- [Document source] Prévisionnel — Messagerie IA & Infra Chatwoot (17/02/2026)
- [Chatwoot docs] https://www.chatwoot.com/docs/self-hosted
- [Ollama API] https://github.com/ollama/ollama/blob/main/docs/api.md
- [pgvector] https://github.com/pgvector/pgvector
- [Qwen3] https://huggingface.co/Qwen/Qwen3-8B

---

> **Prochain jalon** : Validation de ce cahier des charges → démarrage Phase 0
