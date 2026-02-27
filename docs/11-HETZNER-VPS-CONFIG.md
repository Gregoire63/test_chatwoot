# Déploiement VPS — Hetzner : Analyse et Configuration Recommandée

> **Stack cible** : Chatwoot v3.16 + Ollama (Qwen3-8B + nomic-embed-text) + PostgreSQL 16 + Redis 7 + Orchestrateur Node.js
> **Date** : Février 2026 — _Note : hausse tarifaire Hetzner de 30-37 % prévue au 1er avril 2026_

---

## 1. Budget RAM de la stack complète

| Composant | Min | Recommandé |
|-----------|-----|------------|
| Chatwoot Rails + ActionCable | 1,5 GB | 2 GB |
| Sidekiq workers | 1 GB | 1,5 GB |
| PostgreSQL 16 (+ pgvector) | 512 MB | 1 GB |
| Redis 7 | 128 MB | 256 MB |
| Qwen3-8B Q4_K_M (poids modèle) | 4,7 GB | 4,7 GB |
| nomic-embed-text (embeddings) | 512 MB | 512 MB |
| Ollama daemon + overhead | 512 MB | 1 GB |
| Orchestrateur Node.js | 256 MB | 512 MB |
| OS + headroom système | 512 MB | 1 GB |
| **Total** | **~9,6 GB** | **~12,5 GB** |

**Conclusion : 16 GB RAM est le strict minimum, 32 GB est la cible confortable.**

---

## 2. Catalogue Hetzner pertinent

### 2a. Serveurs Cloud partagés — Série CX (Intel/AMD)

| Modèle | vCPU | RAM | SSD | Prix/mois |
|--------|------|-----|-----|-----------|
| CX43 | 8 | 16 GB | 160 GB | **€9,49** |
| CX53 | 16 | 32 GB | 320 GB | **€17,49** |

> Limite : CPU partagé → pics de latence imprévisibles sous charge LLM.

### 2b. Serveurs Cloud ARM — Série CAX (Ampere Altra)

| Modèle | vCPU | RAM | SSD | Prix/mois |
|--------|------|-----|-----|-----------|
| CAX31 | 8 | 16 GB | 160 GB | €12,49 |
| **CAX41** | **16** | **32 GB** | **320 GB** | **€24,49** |

> Ollama tourne nativement en ARM64 (Linux). Ampere Altra excelle en
> débit mémoire — efficace pour le chargement de modèles GGUF.
> Vitesse d'inférence CPU : **~8-12 tokens/s** pour Qwen3-8B Q4_K_M.

### 2c. Serveurs Dédiés — Série AX (AMD Ryzen bare-metal)

| Modèle | CPU | Cœurs | RAM | Stockage | Prix/mois | Frais setup |
|--------|-----|-------|-----|----------|-----------|-------------|
| AX42-U | Ryzen 7 PRO 8700GE | 8c/16t | 64 GB DDR5 | Configurable | ~€47 | €39 |
| **AX52** | **Ryzen 7 7700** | **8c/16t** | **64 GB DDR5** | **2× 1 TB NVMe** | **~€62** | **€39** |
| AX102-U | Ryzen 9 7950X3D | 16c/32t | 128 GB DDR5 | 2× 1,92 TB NVMe | ~€110 | €269 |

> Bare-metal : aucun voisin bruyant, latence constante.
> Ryzen 7 7700 : **~15-20 tokens/s** pour Qwen3-8B.
> Ryzen 9 7950X3D (3D V-Cache) : **~25-35 tokens/s** — proche des performances GPU pour l'inférence LLM.

### 2d. Serveur GPU Dédié — GEX44

| Spec | Détail |
|------|--------|
| GPU | NVIDIA RTX 4000 SFF Ada (20 GB VRAM GDDR6 ECC) |
| CPU | Intel Core i5-13500 (6P + 8E cœurs) |
| RAM | 64 GB DDR4 |
| Stockage | ~1,92 TB NVMe (RAID 1) |
| Réseau | 1 Gbit/s, trafic illimité |
| Localisation | Falkenstein (FSN1) uniquement |
| **Prix/mois** | **€184** HT |
| Frais setup | €264-312 (unique) |

> Qwen3-8B Q8 (8,5 GB) tient entièrement dans les 20 GB VRAM.
> Vitesse GPU : **~40-70 tokens/s** — seule option pour du chat IA temps réel en production.

---

## 3. Stockage nécessaire

| Élément | Taille |
|---------|--------|
| Qwen3-8B Q4_K_M | 4,7 GB |
| nomic-embed-text | 274 MB |
| Cache Ollama (overhead) | ~1 GB |
| Chatwoot attachments (initial) | 5-10 GB |
| PostgreSQL data | 5-10 GB |
| OS + logs + swap | ~10 GB |
| **Total minimum** | **~30 GB** |
| **Recommandé** | **80-160 GB** |

Les CAX41 (320 GB) et AX52 (2× 1 TB NVMe) couvrent largement.
Si besoin de volumes supplémentaires : **Hetzner Cloud Volumes** à ~€0,05/GB/mois.

---

## 4. Matrice de décision

| Scénario | Serveur | Prix/mois | RAM | GPU | Tokens/s Ollama |
|----------|---------|-----------|-----|-----|-----------------|
| Dev / staging | CX43 | €9,49 | 16 GB | — | ~7-10 |
| **Budget prod (recommandé)** | **CAX41** | **€24,49** | **32 GB** | **—** | **~10 t/s** |
| Prod confort | CX53 | €17,49 | 32 GB | — | ~8-10 |
| **Prod idéale bare-metal** | **AX52** | **~€62** | **64 GB DDR5** | **—** | **~18 t/s** |
| Chat IA temps réel | GEX44 | €184 | 64 GB + 20 GB VRAM | RTX 4000 | **~55 t/s** |

---

## 5. Recommandations par profil

### Option A — Budget serré : Hetzner CAX41 · €24,49/mois

```
16 vCPU ARM  |  32 GB RAM  |  320 GB NVMe SSD
```

**Pour qui** : démarrage, phase de test, volume faible (< 200 conversations/jour).

- Fait tourner la stack complète avec ~10 GB de marge RAM
- Ollama avec Q4_K_M (~4,7 GB) — ~10 t/s acceptable pour un usage asynchrone
- Pas de GPU → pas de chat temps réel fluide sous charge concurrente
- **Meilleur ratio €/GB du catalogue Hetzner Cloud**
- ⚠️ Commander avant le 1er avril 2026 (prix passeront à ~€31-33/mois)

**Configuration Docker recommandée :**
```yaml
# docker-compose.yml — CAX41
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
  postgres:
    deploy:
      resources:
        limits:
          memory: 1G
  ollama:
    deploy:
      resources:
        limits:
          memory: 8G   # Qwen3-8B Q4 + nomic + overhead
```

---

### Option B — Production recommandée : Hetzner AX52 · ~€62/mois

```
8c/16t AMD Ryzen 7 7700  |  64 GB DDR5  |  2× 1 TB NVMe
```

**Pour qui** : mise en production avec tatoueurs actifs, trafic régulier.

- Bare-metal : aucune contention CPU entre services
- 64 GB DDR5 : confort total — Qwen3-8B en Q8 (8,5 GB) possible
- Ryzen 7700 IPC élevé → ~15-20 t/s d'inférence (réponse en ~3-5 secondes)
- 2 To NVMe : aucun besoin de volume supplémentaire pour les pièces jointes
- Frais de setup €39 (unique)

**Configuration Ollama recommandée :**
```bash
# /etc/systemd/system/ollama.service (extrait)
Environment="OLLAMA_NUM_PARALLEL=2"
Environment="OLLAMA_MAX_LOADED_MODELS=2"    # Qwen3-8B + nomic simultanément
Environment="OLLAMA_KEEP_ALIVE=24h"
Environment="OLLAMA_FLASH_ATTENTION=1"      # Réduit la VRAM/RAM KV-cache
```

---

### Option C — Chat IA temps réel : Hetzner GEX44 · €184/mois

```
Intel i5-13500  |  64 GB DDR4  |  RTX 4000 Ada 20 GB VRAM  |  ~1,92 TB NVMe
```

**Pour qui** : plateforme avec > 500 conversations/jour, chat widget client en temps réel.

- Qwen3-8B Q8 (8,5 GB) en VRAM → **~55 tokens/s** — réponse en < 2 secondes
- 20 GB VRAM : room pour context window étendue et requêtes parallèles
- Chargement modèle à froid en < 5 secondes
- Frais setup €264-312 (serveur dédié, provisioning manuel via Hetzner Robot)

**Configuration Ollama GPU :**
```bash
Environment="OLLAMA_NUM_PARALLEL=4"         # 4 requêtes concurrentes sur GPU
Environment="OLLAMA_MAX_LOADED_MODELS=2"
Environment="CUDA_VISIBLE_DEVICES=0"
```

---

## 6. Architecture réseau sur le VPS

```
Internet
    │
    ▼
[ Hetzner VPS ]
    │
    ├── :80/:443  → Nginx (reverse proxy + TLS Let's Encrypt)
    │       ├── → Chatwoot          :3000  (Rails Puma)
    │       └── → Orchestrateur     :3100  (Node.js Express)
    │
    ├── :11434    → Ollama           (privé, non exposé — interne Docker seulement)
    ├── :5432     → PostgreSQL       (privé)
    └── :6379     → Redis            (privé)
```

**Règles firewall Hetzner :**
```
Entrant autorisé :  22 (SSH), 80 (HTTP), 443 (HTTPS)
Entrant bloqué   :  5432, 6379, 11434, 3000, 3100 (accès direct)
```

---

## 7. Plan de déploiement

```bash
# 1. Commander le serveur (Hetzner Cloud Console ou hcloud CLI)
hcloud server create \
  --name sweb-prod \
  --type cax41 \              # ou ax52 selon budget
  --image ubuntu-24.04 \
  --location nbg1 \           # Nuremberg : latence EU optimale
  --ssh-key ma-cle

# 2. Pré-requis système
apt update && apt install -y docker.io docker-compose-plugin nginx certbot

# 3. Cloner le repo et configurer l'environnement
git clone https://github.com/Gregoire63/test_chatwoot /opt/sweb
cp /opt/sweb/docker/.env.example /opt/sweb/docker/.env
# Remplir les changeme_ dans .env

# 4. Lancer la stack
cd /opt/sweb/docker
docker compose up -d

# 5. Télécharger les modèles Ollama
docker exec sweb-ollama ollama pull qwen3:8b
docker exec sweb-ollama ollama pull nomic-embed-text

# 6. TLS avec Let's Encrypt
certbot --nginx -d chatwoot.mondomaine.fr -d api.mondomaine.fr
```

---

## 8. Comparaison coût total (12 mois)

| Option | Mensuel | Annuel | Tokens/s | Verdict |
|--------|---------|--------|----------|---------|
| CAX41 | €24,49 | **€294** | ~10 | Idéal démarrage |
| AX52 | ~€62 | **€783** (+ €39 setup) | ~18 | Recommandé prod |
| GEX44 | €184 | **€2 508** (+ €290 setup) | ~55 | Prod AI temps réel |
| Chatwoot Cloud 50 pros | — | **~€5 400** | — | Référence SaaS |

**Économie vs SaaS** : même avec le GEX44 (€2 800/an), l'auto-hébergement reste **2× moins cher** que Chatwoot Cloud pour 50 professionnels.

---

## Sources

- [Hetzner Cloud Pricing](https://www.hetzner.com/cloud/pricing/)
- [Hetzner AX Dedicated Matrix](https://www.hetzner.com/dedicated-rootserver/matrix-ax/)
- [Hetzner GEX44 GPU Server](https://www.hetzner.com/dedicated-rootserver/gex44/)
- [Hetzner — Hausse tarifaire avril 2026](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)
- [Chatwoot System Requirements](https://developers.chatwoot.com/self-hosted/deployment/requirements)
- [Ollama ARM64 compatibility](https://github.com/ollama/ollama/issues/8246)
