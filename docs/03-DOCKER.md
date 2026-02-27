# 03 — Infrastructure Docker

> Compose files, services, reseau, volumes et commandes de gestion.

---

## 1. Organisation des fichiers

```
docker/
├── docker-compose.yml          # Stack de base (5 services)
├── docker-compose.dev.yml      # Override dev (logs debug, orchestrateur)
├── docker-compose.prod.yml     # Override prod (GPU, Nginx, SSL)
├── .env                        # Variables d'environnement (gitignore)
├── .env.example                # Template des variables
└── nginx/
    ├── nginx.dev.conf          # Config Nginx dev (HTTP simple)
    └── nginx.prod.conf         # Config Nginx prod (SSL, WebSocket)
```

## 2. Compose de base — `docker-compose.yml`

Le fichier de base definit 5 services. Il est TOUJOURS utilise, combine avec un override dev ou prod.

### Services

| Service | Image | Container | Port | Role |
|---------|-------|-----------|------|------|
| `rails` | `chatwoot/chatwoot:v3.16.0` | `sweb-chatwoot` | 3000 | Serveur web Chatwoot |
| `sidekiq` | `chatwoot/chatwoot:v3.16.0` | `sweb-sidekiq` | — | Workers async (webhooks, emails) |
| `postgres` | `pgvector/pgvector:pg16` | `sweb-postgres` | 127.0.0.1:5432 | Base de donnees + vecteurs |
| `redis` | `redis:7-alpine` | `sweb-redis` | 127.0.0.1:6379 | Cache, sessions, queues |
| `ollama` | `ollama/ollama:latest` | `sweb-ollama` | 11434 | Moteur IA local |

### Pattern YAML Anchor

Rails et Sidekiq partagent la meme image via un anchor YAML `&chatwoot-base` :

```yaml
base: &chatwoot-base
  image: chatwoot/chatwoot:v3.16.0
  env_file: .env
  volumes:
    - chatwoot_storage:/app/storage
  networks:
    - sweb

rails:
  <<: *chatwoot-base       # ← herite de base
  container_name: sweb-chatwoot
  ports:
    - "${CHATWOOT_PORT:-3000}:3000"
  command: ['bundle', 'exec', 'rails', 's', '-p', '3000', '-b', '0.0.0.0']

sidekiq:
  <<: *chatwoot-base       # ← meme image, config differente
  container_name: sweb-sidekiq
  command: ['bundle', 'exec', 'sidekiq', '-C', 'config/sidekiq.yml']
```

### Healthchecks

PostgreSQL et Redis ont des healthchecks natifs. Les services qui en dependent (`rails`, `sidekiq`) utilisent `condition: service_healthy` pour attendre qu'ils soient prets :

```yaml
postgres:
  healthcheck:
    test: ["CMD-SHELL", "pg_isready -U postgres -d chatwoot"]
    interval: 10s
    timeout: 5s
    retries: 5

redis:
  healthcheck:
    test: ["CMD", "redis-cli", "-a", "${REDIS_PASSWORD}", "ping"]
    interval: 10s
```

### Volumes nommes

| Volume | Chemin container | Contenu |
|--------|-----------------|---------|
| `chatwoot_storage` | `/app/storage` | Fichiers uploades dans Chatwoot |
| `postgres_data` | `/var/lib/postgresql/data` | Donnees PostgreSQL persistees |
| `redis_data` | `/data` | Snapshot Redis (RDB) |
| `ollama_data` | `/root/.ollama` | Modeles IA telecharges |

> Les volumes survivent aux `docker compose down`. Pour les supprimer : `docker compose down -v`

### Reseau

```yaml
networks:
  sweb:
    name: sweb-network   # nom explicite pour reference externe
```

Tous les containers communiquent par nom (DNS interne Docker) :
- `sweb-chatwoot`, `sweb-postgres`, `sweb-redis`, `sweb-ollama`

## 3. Override dev — `docker-compose.dev.yml`

Utilisation :
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
```

Ajouts par rapport a la base :
- Logs en `debug` pour Rails et Sidekiq
- Inscription ouverte (`ENABLE_ACCOUNT_SIGNUP=true`)
- Service `orchestrator` ajoute avec hot-reload (volume monte sur `src/`)

```yaml
orchestrator:
  container_name: sweb-orchestrator
  build:
    context: ../orchestrator
    dockerfile: Dockerfile
  ports:
    - "3100:3100"
  environment:
    - NODE_ENV=development
    - CHATWOOT_BASE_URL=http://sweb-chatwoot:3000      # nom Docker interne
    - OLLAMA_BASE_URL=http://sweb-ollama:11434          # nom Docker interne
    - POSTGRES_HOST=sweb-postgres
    - REDIS_URL=redis://:${REDIS_PASSWORD}@sweb-redis:6379
  volumes:
    - ../orchestrator/src:/app/src     # hot-reload : modif locale = reload container
```

> **En dev local**, on lance souvent l'orchestrateur directement sur la machine host (`npx tsx watch`) plutot que via Docker, pour un reload plus rapide et un debug plus facile.

## 4. Override prod — `docker-compose.prod.yml`

Utilisation :
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

Differences majeures :

| Aspect | Dev | Prod |
|--------|-----|------|
| Chatwoot port | 3000 expose | Pas de port expose (Nginx) |
| Ollama port | 11434 expose | Pas de port expose |
| GPU | CPU only | NVIDIA GPU active |
| Inscription | Ouverte | Fermee |
| Logs | Debug | Info |
| Nginx | Non | SSL + reverse proxy |

### Activation GPU NVIDIA

```yaml
ollama:
  deploy:
    resources:
      reservations:
        devices:
          - driver: nvidia
            count: all
            capabilities: [gpu]
  ports: []    # pas d'acces direct en prod
```

### Nginx reverse proxy

```yaml
nginx:
  image: nginx:alpine
  container_name: sweb-nginx
  ports:
    - "80:80"
    - "443:443"
  volumes:
    - ./nginx/nginx.prod.conf:/etc/nginx/conf.d/default.conf:ro
    - /etc/letsencrypt:/etc/letsencrypt:ro
```

## 5. Variables d'environnement

Le fichier `docker/.env` est charge par tous les services via `env_file: .env`.

### Variables critiques (secrets)

| Variable | Description | Generation |
|----------|-------------|------------|
| `SECRET_KEY_BASE` | Cle de chiffrement Rails (sessions, cookies) | `openssl rand -hex 64` |
| `POSTGRES_PASSWORD` | Mot de passe PostgreSQL | `openssl rand -hex 16` |
| `REDIS_PASSWORD` | Mot de passe Redis | `openssl rand -hex 16` |
| `CHATWOOT_WEBHOOK_SECRET` | Secret pour verifier les webhooks | `openssl rand -hex 32` |
| `CHATWOOT_API_TOKEN` | Token API pour l'orchestrateur | Genere dans Chatwoot |

### Variables de configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `FRONTEND_URL` | `http://localhost:3000` | URL publique Chatwoot |
| `DEFAULT_LOCALE` | `fr` | Langue par defaut |
| `CHATWOOT_PORT` | `3000` | Port expose pour Chatwoot |
| `CHATWOOT_ACCOUNT_ID` | `2` | ID du compte Sweb dans Chatwoot |
| `ORCHESTRATOR_PORT` | `3100` | Port de l'orchestrateur |
| `OLLAMA_NUM_PARALLEL` | `4` | Requetes paralleles Ollama |
| `OLLAMA_KEEP_ALIVE` | `24h` | Duree modeles en memoire |
| `RAILS_ENV` | `production` | Environnement Rails |

## 6. Commandes utiles

### Gestion des containers

```bash
# Aller dans le dossier docker
cd docker

# Demarrer tout
docker compose up -d

# Arreter tout (garde les donnees)
docker compose down

# Arreter et SUPPRIMER les donnees
docker compose down -v

# Voir l'etat
docker compose ps

# Redemarrer un service
docker compose restart rails

# Reconstruire apres un changement de .env
# IMPORTANT : "restart" ne recharge PAS le .env, il faut "up -d"
docker compose up -d
```

### Logs

```bash
# Logs d'un service (temps reel)
docker compose logs -f rails
docker compose logs -f sidekiq

# Logs de tous les services
docker compose logs -f

# Derniers N logs
docker compose logs --tail 50 sidekiq

# Filtrer les logs webhook
docker compose logs sidekiq | grep -i webhook
```

### Debug PostgreSQL

```bash
# Console psql
docker compose exec postgres psql -U postgres -d chatwoot

# Exemples de requetes utiles
# Compter les conversations
SELECT count(*) FROM conversations;

# Voir les tables
\dt

# Verifier pgvector
SELECT * FROM pg_extension WHERE extname = 'vector';

# Voir les feature flags d'un account
SELECT id, name, feature_flags FROM accounts;
```

### Console Rails

```bash
docker compose exec rails bundle exec rails console

# Exemples
Account.all
User.all
Webhook.all
Inbox.all
InstallationConfig.all
```

### Ollama

```bash
# Lister les modeles installes
docker compose exec ollama ollama list

# Telecharger un modele
docker compose exec ollama ollama pull qwen3:8b

# Supprimer un modele
docker compose exec ollama ollama rm qwen3:8b

# Tester interactivement
docker compose exec ollama ollama run qwen3:8b "Bonjour"
```

## 7. Volumes — Sauvegarde et restauration

### Sauvegarder PostgreSQL

```bash
docker compose exec -T postgres pg_dump -U postgres chatwoot > backup_chatwoot.sql
```

### Restaurer PostgreSQL

```bash
docker compose exec -T postgres psql -U postgres -d chatwoot < backup_chatwoot.sql
```

### Sauvegarder les modeles Ollama

Les modeles sont dans le volume `ollama_data`. Pour les sauvegarder :

```bash
docker run --rm -v sweb-chatwoot_ollama_data:/data -v $(pwd):/backup \
  alpine tar czf /backup/ollama_backup.tar.gz /data
```

## 8. Mise a jour

### Mise a jour Chatwoot

```bash
cd docker

# 1. Changer la version dans docker-compose.yml
# image: chatwoot/chatwoot:v3.17.0

# 2. Pull la nouvelle image
docker compose pull rails sidekiq

# 3. Migrer la DB
docker compose run --rm rails bundle exec rails db:migrate

# 4. Relancer
docker compose up -d
```

### Mise a jour des modeles Ollama

```bash
docker compose exec ollama ollama pull qwen3:8b
# Ollama telechargera automatiquement la nouvelle version si disponible
```
