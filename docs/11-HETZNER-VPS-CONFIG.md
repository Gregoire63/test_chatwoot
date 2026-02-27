# Déploiement VPS — Hetzner : Analyse et Configuration Recommandée

> **Date** : Février 2026 — _Note : hausse tarifaire Hetzner de 30-37 % prévue au 1er avril 2026_

---

## 1. Architecture trois-tiers — Répartition des services

```
┌─────────────────────────────────┐   ┌──────────────────────────────────┐   ┌──────────────┐
│       VPS HETZNER               │   │          RAILWAY                 │   │    VERCEL    │
│                                 │   │                                  │   │              │
│  ┌──────────────────────────┐   │   │  ┌────────────────────────────┐  │   │  ┌────────┐  │
│  │ Chatwoot (Rails + Puma)  │   │   │  │ Orchestrateur (Node.js)    │  │   │  │Next.js │  │
│  │ Sidekiq + ActionCable    │   │   │  │ Express :3100              │  │   │  │        │  │
│  └──────────┬───────────────┘   │   │  └──────────┬─────────────────┘  │   │  └───┬────┘  │
│             │                   │   │             │                    │   │      │       │
│  ┌──────────▼───────────────┐   │   │  ┌──────────▼─────────────────┐  │   └──────┼───────┘
│  │ PostgreSQL (interne CW)  │   │   │  │ PostgreSQL + pgvector       │  │          │
│  │ Redis (interne CW)       │   │   │  │ sweb_tenants/documents/     │  │          │
│  └──────────────────────────┘   │   │  │ sweb_chunks (vector 768)   │  │          │
│                                 │   │  └────────────────────────────┘  │          │
│  ┌──────────────────────────┐   │   │                                  │          │
│  │ Ollama                   │◄──┼───┼──────────────────────────────────┼──────────┘
│  │ Qwen3-8B + nomic-embed   │   │   │  (appels embed + chat depuis     │
│  └──────────────────────────┘   │   │   l'orchestrateur sur Railway)   │
└─────────────────────────────────┘   └──────────────────────────────────┘
```

**Ce qui tourne sur le VPS Hetzner :**
- Chatwoot (interface messaging, widget, API Chatwoot) — port 3000
- PostgreSQL interne à Chatwoot (conversations, contacts, agents) — port 5432 **privé**
- Redis interne à Chatwoot (sessions, queues Sidekiq) — port 6379 **privé**
- Ollama (modèles IA) — port 11434 **privé**

**Ce qui tourne sur Railway :**
- Orchestrateur Node.js/Express — se connecte à Ollama via HTTPS sur le VPS
- PostgreSQL Railway (plugin officiel + pgvector) — tables `sweb_*` du RAG
- Redis Railway (optionnel, si l'orchestrateur en a besoin)

---

## 2. Budget RAM — VPS uniquement (Chatwoot + Ollama)

| Composant | Min | Recommandé |
|-----------|-----|------------|
| Chatwoot Rails + ActionCable | 1,5 GB | 2 GB |
| Sidekiq workers | 1 GB | 1,5 GB |
| PostgreSQL (base interne Chatwoot) | 512 MB | 1 GB |
| Redis (queues + sessions Chatwoot) | 128 MB | 256 MB |
| Qwen3-8B Q4_K_M (poids modèle) | 4,7 GB | 4,7 GB |
| nomic-embed-text (modèle embedding) | 512 MB | 512 MB |
| Ollama daemon + overhead | 512 MB | 1 GB |
| OS + headroom système | 512 MB | 1 GB |
| **Total VPS** | **~9,4 GB** | **~12 GB** |

> L'orchestrateur et les tables `sweb_*` (pgvector) sont sur Railway —
> ils **ne consomment pas de RAM sur le VPS**.

**Conclusion : 16 GB RAM est le strict minimum sur le VPS, 32 GB est confortable.**

---

## 3. Catalogue Hetzner pertinent

### 3a. Cloud partagé — Série CX (Intel/AMD)

| Modèle | vCPU | RAM | SSD | Prix/mois |
|--------|------|-----|-----|-----------|
| CX43 | 8 | 16 GB | 160 GB | **€9,49** |
| CX53 | 16 | 32 GB | 320 GB | **€17,49** |

> Limite : CPU partagé → pics de latence imprévisibles sous charge LLM.

### 3b. Cloud ARM — Série CAX (Ampere Altra)

| Modèle | vCPU | RAM | SSD | Prix/mois |
|--------|------|-----|-----|-----------|
| CAX31 | 8 | 16 GB | 160 GB | €12,49 |
| **CAX41** | **16** | **32 GB** | **320 GB** | **€24,49** |

> Ollama tourne nativement en ARM64 Linux — aucune émulation.
> Ampere Altra : excellent débit mémoire pour le chargement de modèles GGUF.
> Vitesse d'inférence CPU : **~8-12 tokens/s** pour Qwen3-8B Q4_K_M.

### 3c. Dédiés — Série AX (AMD Ryzen bare-metal)

| Modèle | CPU | Cœurs | RAM | Stockage | Prix/mois | Frais setup |
|--------|-----|-------|-----|----------|-----------|-------------|
| AX42-U | Ryzen 7 PRO 8700GE | 8c/16t | 64 GB DDR5 | Configurable | ~€47 | €39 |
| **AX52** | **Ryzen 7 7700** | **8c/16t** | **64 GB DDR5** | **2× 1 TB NVMe** | **~€62** | **€39** |
| AX102-U | Ryzen 9 7950X3D | 16c/32t | 128 GB DDR5 | 2× 1,92 TB NVMe | ~€110 | €269 |

> Bare-metal : aucune contention, latence constante.
> AX52 Ryzen 7 7700 : **~15-20 t/s** | AX102 (3D V-Cache) : **~25-35 t/s**.

### 3d. GPU Dédié — GEX44

| Spec | Détail |
|------|--------|
| GPU | NVIDIA RTX 4000 SFF Ada — **20 GB VRAM GDDR6 ECC** |
| CPU | Intel Core i5-13500 (14 cœurs) |
| RAM | 64 GB DDR4 |
| Stockage | ~1,92 TB NVMe utilisable (RAID 1) |
| Réseau | 1 Gbit/s, trafic illimité |
| Localisation | Falkenstein (FSN1) uniquement |
| **Prix/mois** | **€184** HT |
| Frais setup | €264-312 (unique) |

> Qwen3-8B Q8 (8,5 GB) tient entièrement en VRAM.
> **~40-70 tokens/s** — seule option pour du chat client temps réel en production.

---

## 4. Stockage — VPS uniquement

| Élément | Taille | Remarque |
|---------|--------|----------|
| Qwen3-8B Q4_K_M | 4,7 GB | Modèle Ollama |
| nomic-embed-text | 274 MB | Modèle Ollama |
| Cache Ollama (overhead) | ~1 GB | |
| Chatwoot attachments (pièces jointes) | 10-20 GB | Croissance continue |
| PostgreSQL interne Chatwoot | 3-8 GB | Conversations, contacts |
| OS + logs + swap | ~10 GB | |
| **Total minimum VPS** | **~30 GB** | |
| **Recommandé** | **80-160 GB** | |

> Les données `sweb_*` (RAG, vectors, tenants) sont stockées sur Railway PostgreSQL —
> elles **ne consomment pas de disque sur le VPS**.

Si les pièces jointes Chatwoot grossissent : **Hetzner Cloud Volumes** à ~€0,05/GB/mois.

---

## 5. Matrice de décision

| Scénario | Serveur | Prix/mois | RAM | Tokens/s Ollama |
|----------|---------|-----------|-----|-----------------|
| Dev / staging | CX43 | €9,49 | 16 GB | ~7-10 |
| Prod confort partagé | CX53 | €17,49 | 32 GB | ~8-10 |
| **Budget prod (recommandé)** | **CAX41** | **€24,49** | **32 GB** | **~10 t/s** |
| **Prod bare-metal (recommandé)** | **AX52** | **~€62** | **64 GB DDR5** | **~18 t/s** |
| Chat IA temps réel | GEX44 | €184 | 64 GB + 20 GB VRAM | **~55 t/s** |

---

## 6. Recommandations par profil

### Option A — Budget : Hetzner CAX41 · €24,49/mois

```
16 vCPU ARM  |  32 GB RAM  |  320 GB NVMe SSD
```

**Pour qui** : démarrage, phase de test, < 200 conversations/jour.

- Stack VPS complète (Chatwoot + Ollama) avec ~10 GB de marge RAM
- Qwen3-8B Q4_K_M (~4,7 GB) → ~10 t/s — acceptable pour un usage asynchrone
- Les tables `sweb_*` et l'orchestrateur sont sur Railway : **aucun impact RAM ici**
- ⚠️ Commander avant le 1er avril 2026 (prix passeront à ~€31-33/mois)

**`docker-compose.yml` sur le VPS (Chatwoot + Ollama uniquement) :**
```yaml
services:
  chatwoot:
    deploy:
      resources:
        limits:
          memory: 3G
  sidekiq:
    deploy:
      resources:
        limits:
          memory: 1.5G
  postgres:           # PostgreSQL interne Chatwoot uniquement
    deploy:
      resources:
        limits:
          memory: 1G
  redis:
    deploy:
      resources:
        limits:
          memory: 256M
  ollama:
    deploy:
      resources:
        limits:
          memory: 8G  # Qwen3-8B Q4 + nomic + overhead
```

---

### Option B — Production : Hetzner AX52 · ~€62/mois

```
8c/16t AMD Ryzen 7 7700  |  64 GB DDR5  |  2× 1 TB NVMe
```

**Pour qui** : mise en production réelle, trafic régulier.

- Bare-metal : aucune contention CPU entre Chatwoot et Ollama
- 64 GB DDR5 : Qwen3-8B en Q8 (8,5 GB) possible — meilleure qualité de réponse
- Ryzen 7700 → ~15-20 t/s (réponse IA en 3-5 secondes)
- 2 To NVMe : pièces jointes Chatwoot pour plusieurs années

**Variables Ollama :**
```bash
# /etc/systemd/system/ollama.service
Environment="OLLAMA_NUM_PARALLEL=2"
Environment="OLLAMA_MAX_LOADED_MODELS=2"  # Qwen3-8B + nomic simultanément
Environment="OLLAMA_KEEP_ALIVE=24h"
Environment="OLLAMA_FLASH_ATTENTION=1"
```

---

### Option C — Temps réel : Hetzner GEX44 · €184/mois

```
Intel i5-13500  |  64 GB DDR4  |  RTX 4000 Ada 20 GB VRAM  |  ~1,92 TB NVMe
```

**Pour qui** : > 500 conversations/jour, widget client en temps réel.

- Qwen3-8B Q8 en VRAM → **~55 t/s**, réponse en < 2 secondes
- 20 GB VRAM : contexte étendu + requêtes parallèles sans dégradation
- Frais setup €264-312 (provisioning manuel via Hetzner Robot)

```bash
Environment="OLLAMA_NUM_PARALLEL=4"
Environment="OLLAMA_MAX_LOADED_MODELS=2"
Environment="CUDA_VISIBLE_DEVICES=0"
```

---

## 7. Architecture réseau complète

```
Internet
    │
    ├──── Widget client ──────────────────────────────────────────────────────┐
    │                                                                          │
    ▼                                                                          ▼
[ VPS HETZNER ]                                               [ RAILWAY ]
    │                                                              │
    ├── :443  → Nginx                                              ├── Orchestrateur :3100
    │       └── → Chatwoot :3000                                  │       ├── → PostgreSQL Railway (sweb_*)
    │                                                             │       └── → Ollama VPS :11434 (HTTPS)
    │ Ports privés (Docker network interne) :                     │
    ├── :5432  PostgreSQL (base Chatwoot)                         └── PostgreSQL Railway
    ├── :6379  Redis (Chatwoot)                                           └── sweb_tenants
    └── :11434 Ollama  ◄────────────────────────────────────────────────      sweb_documents
                                                                              sweb_chunks (vector)
```

**Firewall VPS :**
```
Entrant autorisé :  22 (SSH), 80 (HTTP), 443 (HTTPS)
Entrant bloqué   :  5432, 6379, 11434, 3000 (accès direct)

Port Ollama 11434 : autorisé uniquement depuis les IPs Railway
  → Hetzner Firewall Rule : source IP = plages Railway
```

> L'orchestrateur sur Railway appelle Ollama via `https://vps.mondomaine.fr:11434`.
> Ce port doit être exposé **uniquement aux IPs de Railway** (pas au public).

---

## 8. Plan de déploiement

### 8a. VPS Hetzner

```bash
# 1. Créer le serveur
hcloud server create \
  --name sweb-vps \
  --type cax41 \          # ou ax52
  --image ubuntu-24.04 \
  --location nbg1 \
  --ssh-key ma-cle

# 2. Dépendances système
apt update && apt install -y docker.io docker-compose-plugin nginx certbot python3-certbot-nginx

# 3. Cloner et configurer
git clone https://github.com/Gregoire63/test_chatwoot /opt/sweb
cp /opt/sweb/docker/.env.example /opt/sweb/docker/.env
# Éditer .env : secrets, CHATWOOT_API_TOKEN, CHATWOOT_WEBHOOK_SECRET
# Ne pas mettre l'orchestrateur dans ce compose — il est sur Railway

# 4. Lancer uniquement la stack Chatwoot + Ollama
cd /opt/sweb/docker
docker compose up -d chatwoot sidekiq postgres redis ollama

# 5. Modèles Ollama
docker exec sweb-ollama ollama pull qwen3:8b
docker exec sweb-ollama ollama pull nomic-embed-text

# 6. TLS
certbot --nginx -d chatwoot.mondomaine.fr
```

### 8b. Railway (Orchestrateur + PostgreSQL)

```bash
# Via Railway CLI ou dashboard :

# 1. Créer un projet Railway
railway init

# 2. Ajouter le plugin PostgreSQL (pgvector disponible nativement)
# Dans Railway Dashboard : Add Service → PostgreSQL
# Activer l'extension pgvector dans les settings du plugin

# 3. Déployer l'orchestrateur depuis le repo
railway link
railway up --service orchestrator

# 4. Variables d'environnement Railway (Settings → Variables) :
CHATWOOT_BASE_URL=https://chatwoot.mondomaine.fr
CHATWOOT_API_TOKEN=<token>
CHATWOOT_ACCOUNT_ID=1
CHATWOOT_WEBHOOK_SECRET=<secret>
OLLAMA_BASE_URL=https://vps.mondomaine.fr:11434
DATABASE_URL=${{Postgres.DATABASE_URL}}   # injecté automatiquement par Railway
ORCHESTRATOR_API_TOKEN=<token>
```

---

## 9. Comparaison coût total — VPS seul (12 mois)

| Option | Mensuel VPS | Annuel VPS | Tokens/s | Verdict |
|--------|-------------|------------|----------|---------|
| CAX41 | €24,49 | **€294** | ~10 | Idéal démarrage |
| AX52 | ~€62 | **€783** (+ €39 setup) | ~18 | Recommandé prod |
| GEX44 | €184 | **€2 508** (+ €290 setup) | ~55 | Prod AI temps réel |
| Chatwoot Cloud 50 pros | — | **~€5 400** | — | Référence SaaS |

> À ajouter : Railway Hobby ~€5/mois ou Pro ~€20/mois selon trafic orchestrateur.

---

## Sources

- [Hetzner Cloud Pricing](https://www.hetzner.com/cloud/pricing/)
- [Hetzner AX Dedicated Matrix](https://www.hetzner.com/dedicated-rootserver/matrix-ax/)
- [Hetzner GEX44 GPU Server](https://www.hetzner.com/dedicated-rootserver/gex44/)
- [Hetzner — Hausse tarifaire avril 2026](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)
- [Chatwoot System Requirements](https://developers.chatwoot.com/self-hosted/deployment/requirements)
- [Railway PostgreSQL + pgvector](https://railway.com/new/postgresql)
- [Ollama ARM64 compatibility](https://github.com/ollama/ollama/issues/8246)
