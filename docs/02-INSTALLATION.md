# 02 — Guide d'Installation

> Installation complete du projet Sweb en developpement local, pas a pas.

---

## Prerequis

| Outil | Version min. | Verification | Installation |
|-------|-------------|--------------|--------------|
| Docker Desktop | 24+ | `docker --version` | https://docs.docker.com/get-docker/ |
| Docker Compose | v2+ | `docker compose version` | Inclus dans Docker Desktop |
| Node.js | 20 LTS+ | `node --version` | https://nodejs.org/ |
| npm | 10+ | `npm --version` | Inclus avec Node.js |
| Git | 2.40+ | `git --version` | https://git-scm.com/ |

**Optionnel** :
- GPU NVIDIA + drivers CUDA : accelere Ollama de ~5x (3-6s au lieu de 15-30s par reponse)
- 16 Go RAM minimum recommande (Chatwoot + Ollama + PostgreSQL tournent en parallele)

## Installation rapide (script automatise)

```bash
# 1. Cloner le projet
git clone <repo-url> sweb-chatwoot
cd sweb-chatwoot

# 2. Rendre les scripts executables
chmod +x scripts/*.sh

# 3. Lancer le setup complet (~10-15 min la premiere fois)
./scripts/setup-dev.sh
```

Le script `setup-dev.sh` effectue automatiquement :
1. Verification des prerequis (Docker, Node.js)
2. Generation du fichier `.env` avec des secrets aleatoires
3. Pull des images Docker
4. Demarrage de PostgreSQL + Redis
5. Demarrage de Chatwoot (Rails + Sidekiq) + Ollama
6. Initialisation de la base de donnees Chatwoot
7. Telechargement des modeles IA (~5.5 Go au total)
8. Installation des dependances npm de l'orchestrateur

## Installation manuelle (pas a pas)

### Etape 1 — Fichier d'environnement

```bash
cd docker

# Copier le template
cp .env.example .env

# Generer les secrets (Linux/Mac/Git Bash)
sed -i "s|changeme_openssl_rand_hex_64|$(openssl rand -hex 64)|g" .env
sed -i "s|changeme_pg_password|$(openssl rand -hex 16)|g" .env
sed -i "s|changeme_redis_password|$(openssl rand -hex 16)|g" .env
sed -i "s|changeme_webhook_secret|$(openssl rand -hex 32)|g" .env
```

Verifier le contenu de `docker/.env` :

```ini
# Les valeurs doivent etre des hex aleatoires, PAS "changeme_..."
SECRET_KEY_BASE=4cb85e7d3376cd788...   # 128 chars hex
POSTGRES_PASSWORD=c928a460cfcf...       # 32 chars hex
REDIS_PASSWORD=867481c8679...           # 32 chars hex
```

### Etape 2 — Demarrer les services Docker

```bash
cd docker

# Pull les images (premiere fois uniquement)
docker compose pull

# Demarrer PostgreSQL + Redis en premier (healthcheck)
docker compose up -d postgres redis

# Attendre que PostgreSQL soit ready
docker compose exec -T postgres pg_isready -U postgres -d chatwoot
# → /var/run/postgresql:5432 - accepting connections

# Demarrer Chatwoot + Ollama
docker compose up -d rails sidekiq ollama
```

### Etape 3 — Initialiser la base de donnees

```bash
# Attendre ~15s que Rails demarre, puis :
docker compose exec -T rails bundle exec rails db:chatwoot_prepare
```

Cette commande :
- Cree les tables Chatwoot
- Applique toutes les migrations
- Seed les donnees initiales

### Etape 4 — Activer pgvector

```bash
docker compose exec -T postgres psql -U postgres -d chatwoot \
  -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

### Etape 5 — Creer les tables Captain AI

Chatwoot v3.16 attend des tables Enterprise qui ne sont pas creees par `db:chatwoot_prepare`.
Il faut les creer manuellement :

```bash
docker compose exec -T rails bundle exec rails runner '
ActiveRecord::Base.connection.execute <<-SQL
  CREATE TABLE IF NOT EXISTS response_sources (
    id bigserial PRIMARY KEY,
    name varchar NOT NULL,
    source_link varchar,
    source_model_type varchar,
    source_model_id bigint,
    source_type integer NOT NULL DEFAULT 0,
    account_id bigint NOT NULL,
    created_at timestamp(6) NOT NULL,
    updated_at timestamp(6) NOT NULL
  );
  CREATE INDEX IF NOT EXISTS index_response_sources_on_source_model
    ON response_sources (source_model_type, source_model_id);

  CREATE TABLE IF NOT EXISTS inbox_response_sources (
    id bigserial PRIMARY KEY,
    inbox_id bigint NOT NULL,
    response_source_id bigint NOT NULL,
    created_at timestamp(6) NOT NULL,
    updated_at timestamp(6) NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS index_inbox_rs_on_inbox_and_rs
    ON inbox_response_sources (inbox_id, response_source_id);

  CREATE TABLE IF NOT EXISTS response_documents (
    id bigserial PRIMARY KEY,
    content text,
    document_link varchar,
    document_type varchar,
    document_id bigint,
    account_id bigint NOT NULL,
    response_source_id bigint NOT NULL,
    created_at timestamp(6) NOT NULL,
    updated_at timestamp(6) NOT NULL
  );

  CREATE TABLE IF NOT EXISTS responses (
    id bigserial PRIMARY KEY,
    question varchar NOT NULL,
    answer text NOT NULL,
    embedding vector(1536),
    status integer DEFAULT 0,
    account_id bigint NOT NULL,
    response_source_id bigint NOT NULL,
    response_document_id bigint,
    created_at timestamp(6) NOT NULL,
    updated_at timestamp(6) NOT NULL
  );
SQL
puts "Tables Captain AI creees."
'
```

> **Pourquoi ?** Chatwoot reference ces tables dans le code (modeles Enterprise) mais ne les inclut pas dans les migrations de l'edition community. Sans elles, la creation de conversations echoue avec `PG::UndefinedTable: relation "response_sources" does not exist`.

### Etape 6 — Telecharger les modeles IA

```bash
# Qwen3-8B pour le chat (~5.2 Go)
docker compose exec -T ollama ollama pull qwen3:8b

# nomic-embed-text pour les embeddings RAG (~274 Mo)
docker compose exec -T ollama ollama pull nomic-embed-text
```

Verification :

```bash
# Lister les modeles
curl http://localhost:11434/api/tags

# Tester le chat
curl http://localhost:11434/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"qwen3:8b","messages":[{"role":"user","content":"Bonjour"}]}'

# Tester les embeddings
curl http://localhost:11434/v1/embeddings \
  -H "Content-Type: application/json" \
  -d '{"model":"nomic-embed-text","input":"Test embedding"}'
```

### Etape 7 — Creer le compte admin Chatwoot

1. Ouvrir http://localhost:3000 dans le navigateur
2. Remplir le formulaire d'inscription (nom, email, mot de passe)
3. Se connecter → le compte et l'organisation sont crees automatiquement

### Etape 8 — Activer les features Captain AI

Les feature flags de Chatwoot sont stockes en bitmask (Integer). Il faut les activer via SQL :

```bash
docker compose exec -T rails bundle exec rails runner '
account = Account.find(2)  # ← ajuster l ID du compte
current = account.feature_flags || 0
captain     = 34359738368   # captain_integration
agent_bots  = 256           # agent_bots
response_bot = 268435456    # response_bot
new_flags = current | captain | agent_bots | response_bot
Account.where(id: account.id).update_all(feature_flags: new_flags)
puts "Feature flags: #{new_flags} (was #{current})"
'
```

### Etape 9 — Configurer Captain AI → Ollama

```bash
docker compose exec -T rails bundle exec rails runner '
InstallationConfig.where(name: "CAPTAIN_API_URL")
  .first_or_create(value: "http://sweb-ollama:11434/v1")
  .update!(value: "http://sweb-ollama:11434/v1")
InstallationConfig.where(name: "CAPTAIN_APP_URL")
  .first_or_create(value: "http://sweb-ollama:11434")
  .update!(value: "http://sweb-ollama:11434")
puts "Captain AI → Ollama configure."
'
```

### Etape 10 — Recuperer le token API

```bash
docker compose exec -T rails bundle exec rails runner '
user = User.first
token = user.access_token || user.create_access_token!
puts "API Token: #{token.token}"
'
```

Copier le token dans `docker/.env` :

```ini
CHATWOOT_API_TOKEN=le_token_recupere
```

### Etape 11 — Creer le webhook

```bash
TOKEN="le_token_recupere"
curl -X POST "http://localhost:3000/api/v1/accounts/2/webhooks" \
  -H "api_access_token: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "http://host.docker.internal:3100/webhooks/chatwoot",
    "subscriptions": [
      "message_created", "message_updated",
      "conversation_created", "conversation_status_changed",
      "conversation_updated", "contact_created", "contact_updated"
    ]
  }'
```

### Etape 12 — Installer et lancer l'orchestrateur

```bash
cd orchestrator
npm install
npx tsx watch src/index.ts
```

Sortie attendue :

```
[22:18:11] INFO: Sweb Orchestrator started on port 3100
    port: 3100
    env: "development"
    chatwoot: "http://localhost:3000"
    ollama: "http://localhost:11434"
```

### Etape 13 — Verifier le tout

```bash
# Health check orchestrateur
curl http://localhost:3100/api/health
# → {"status":"ok","checks":{"chatwoot":{"status":"ok"},"ollama":{"status":"ok"}}}

# Test stack complet
./scripts/test-stack.sh
# → 16/16 OK
```

## Verification post-installation

| Check | Commande | Resultat attendu |
|-------|----------|-----------------|
| Containers | `docker compose ps` | 5 services "Up" |
| Chatwoot | `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000` | 200 ou 302 |
| Ollama | `curl http://localhost:11434/api/tags` | JSON avec 2 modeles |
| PostgreSQL | `docker compose exec postgres pg_isready` | "accepting connections" |
| Redis | `docker compose exec redis redis-cli ping` | PONG |
| Orchestrateur | `curl http://localhost:3100/api/health` | `{"status":"ok"}` |
| Webhooks | Voir [06-WEBHOOKS.md](06-WEBHOOKS.md) | Livraison OK dans logs Sidekiq |
