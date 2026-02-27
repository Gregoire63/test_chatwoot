# 05 — Configuration Chatwoot & Captain AI

> Compte admin, feature flags, Captain AI, tables Enterprise, API.

---

## 1. Compte et organisation

Apres le premier demarrage de Chatwoot, un formulaire d'inscription est accessible sur http://localhost:3000.

| Element | Valeur actuelle |
|---------|----------------|
| Email admin | gregoireraturatpro@gmail.com |
| Role | SuperAdmin |
| Organisation | SWEB |
| Account ID | **2** |
| User ID | 2 |

> L'Account ID est important : il est utilise dans toutes les URLs d'API (`/api/v1/accounts/2/...`) et dans la config de l'orchestrateur (`CHATWOOT_ACCOUNT_ID=2`).

## 2. Feature flags (bitmask)

Chatwoot stocke les feature flags dans une colonne `feature_flags` de type **Integer** (bitmask). Chaque bit represente une feature.

### Bits connus

| Feature | Valeur decimale | Bit |
|---------|----------------|-----|
| `agent_bots` | 256 | 8 |
| `response_bot` | 268435456 | 28 |
| `captain_integration` | 34359738368 | 35 |

### Pourquoi pas `enable_features!` ?

La methode Ruby `Account#enable_features!` est protegee par une licence Enterprise. En edition community, elle ne fonctionne pas. La solution : modifier directement le bitmask via SQL.

### Activer les features

```bash
docker compose exec -T rails bundle exec rails runner '
account = Account.find(2)
current = account.feature_flags || 0

# OR bitwise pour activer sans toucher aux autres
captain     = 34359738368
agent_bots  = 256
response_bot = 268435456
new_flags = current | captain | agent_bots | response_bot

Account.where(id: 2).update_all(feature_flags: new_flags)
puts "Feature flags: #{current} → #{new_flags}"
'
```

### Verifier les features actives

```bash
docker compose exec -T rails bundle exec rails runner '
account = Account.find(2)
flags = account.feature_flags
puts "Raw: #{flags}"

# Decoder les bits
{
  agent_bots: 256,
  response_bot: 268435456,
  captain_integration: 34359738368
}.each do |name, bit|
  active = (flags & bit) != 0
  puts "  #{name}: #{active ? "ON" : "OFF"}"
end
'
```

## 3. Captain AI — Configuration

Captain AI est le module IA integre de Chatwoot. On le configure pour utiliser Ollama au lieu d'OpenAI.

### Variables d'environnement

Dans `docker/.env` :

```ini
OPENAI_API_KEY=ollama
CAPTAIN_OPEN_AI_API_KEY=ollama
```

> La valeur `ollama` est arbitraire — Ollama n'a pas besoin de cle API, mais Chatwoot verifie que la variable n'est pas vide.

### InstallationConfig (base de donnees)

```bash
docker compose exec -T rails bundle exec rails runner '
configs = {
  "CAPTAIN_API_URL"  => "http://sweb-ollama:11434/v1",
  "CAPTAIN_APP_URL"  => "http://sweb-ollama:11434"
}

configs.each do |name, value|
  InstallationConfig.where(name: name)
    .first_or_create(value: value)
    .update!(value: value)
  puts "#{name} = #{value}"
end
'
```

Explication :
- `CAPTAIN_API_URL` : endpoint API OpenAI-compatible (avec `/v1`)
- `CAPTAIN_APP_URL` : URL de base d'Ollama (sans `/v1`)
- L'URL utilise `sweb-ollama` (nom DNS Docker interne), pas `localhost`

### Verifier la config

```bash
docker compose exec -T rails bundle exec rails runner '
puts InstallationConfig.where("name LIKE ?", "%CAPTAIN%").map { |c| "#{c.name} = #{c.value}" }
'
```

## 4. Tables Enterprise (Captain AI)

Chatwoot v3.16 definit des modeles ActiveRecord (`ResponseSource`, `Response`, etc.) qui heritent de `Enterprise::ApplicationRecord`. Les migrations de ces tables ne sont **pas incluses** dans l'edition community.

### Probleme

Sans ces tables, la creation de conversations echoue :

```
ActiveRecord::StatementInvalid
PG::UndefinedTable: ERROR: relation "response_sources" does not exist
```

L'erreur se produit dans `conversation.rb:235 → determine_conversation_status`.

### Solution

Creer les 4 tables manuellement (voir [02-INSTALLATION.md](02-INSTALLATION.md#etape-5--creer-les-tables-captain-ai) pour le SQL complet) :

| Table | Role |
|-------|------|
| `response_sources` | Sources de donnees (externe, knowledge base, inbox) |
| `inbox_response_sources` | Jointure inbox ↔ source |
| `response_documents` | Documents indexes (contenu textuel) |
| `responses` | Questions/reponses avec embeddings `vector(1536)` |

### Schema detaille

```sql
-- Sources de connaissances
response_sources
├── id (bigserial PK)
├── name (varchar NOT NULL)           -- "FAQ Tatouage"
├── source_type (int, default 0)      -- 0=external, 1=kbase, 2=inbox
├── source_link (varchar)             -- URL de la source
├── source_model_type (varchar)       -- polymorphe
├── source_model_id (bigint)          -- polymorphe
├── account_id (bigint NOT NULL)      -- isolation par compte
├── created_at, updated_at

-- Jointure inbox ↔ source (N:N)
inbox_response_sources
├── id (bigserial PK)
├── inbox_id (bigint NOT NULL)
├── response_source_id (bigint NOT NULL)
├── UNIQUE(inbox_id, response_source_id)

-- Documents de la source
response_documents
├── id (bigserial PK)
├── content (text)                    -- contenu brut
├── document_link (varchar)
├── document_type (varchar)           -- polymorphe
├── document_id (bigint)              -- polymorphe
├── account_id (bigint NOT NULL)
├── response_source_id (bigint NOT NULL)

-- Paires Q&A avec embeddings
responses
├── id (bigserial PK)
├── question (varchar NOT NULL)       -- "Quels sont vos tarifs ?"
├── answer (text NOT NULL)            -- "Nos tarifs commencent a..."
├── embedding (vector(1536))          -- vecteur OpenAI/Ollama
├── status (int, default 0)           -- 0=pending, 1=active
├── account_id (bigint NOT NULL)
├── response_source_id (bigint NOT NULL)
├── response_document_id (bigint)
```

> **Note** : Captain AI utilise des embeddings 1536 dimensions (format OpenAI). Notre modele nomic-embed-text genere du 768d. En Phase 1, nous utiliserons nos propres tables avec `vector(768)`.

## 5. Token API

Le token API permet a l'orchestrateur de communiquer avec Chatwoot.

### Recuperer le token existant

```bash
docker compose exec -T rails bundle exec rails runner '
user = User.find_by(email: "gregoireraturatpro@gmail.com")
token = user.access_token
puts token ? "Token: #{token.token}" : "Pas de token"
'
```

### Creer un nouveau token

```bash
docker compose exec -T rails bundle exec rails runner '
user = User.find_by(email: "gregoireraturatpro@gmail.com")
token = user.create_access_token!
puts "Nouveau token: #{token.token}"
'
```

### Stocker dans .env

```ini
CHATWOOT_API_TOKEN=Qocc7xMB3txmMbM6AjboAxMh
```

### Tester le token

```bash
curl -s "http://localhost:3000/api/v1/accounts/2/conversations" \
  -H "api_access_token: Qocc7xMB3txmMbM6AjboAxMh"
# Doit retourner du JSON (pas une redirection HTML)
```

## 6. Inboxes

### Inbox actuel

| Champ | Valeur |
|-------|--------|
| ID | 1 |
| Nom | Website Chat |
| Type | Channel::Api |
| Webhook URL | (vide — desactive) |
| Inbox identifier | b4pArj3YNHbXjikJEJ25SVn8 |

### Creer un nouvel inbox

```bash
curl -X POST "http://localhost:3000/api/v1/accounts/2/inboxes" \
  -H "api_access_token: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Studio Test","channel":{"type":"api"}}'
```

> **Attention** : ne PAS mettre de `webhook_url` sur l'inbox Channel::Api si vous utilisez un account webhook. Les deux sont des mecanismes differents (voir [06-WEBHOOKS.md](06-WEBHOOKS.md#2-types-de-webhooks)).

## 7. API Chatwoot — Reference rapide

Base URL : `http://localhost:3000/api/v1/accounts/2`

Header requis : `api_access_token: <token>`

| Methode | Endpoint | Description |
|---------|----------|-------------|
| GET | `/conversations` | Liste les conversations |
| POST | `/conversations` | Cree une conversation |
| GET | `/conversations/:id` | Detail d'une conversation |
| POST | `/conversations/:id/messages` | Envoie un message |
| POST | `/conversations/:id/toggle_status` | Change le statut |
| POST | `/conversations/:id/assignments` | Assigne un agent |
| POST | `/conversations/:id/labels` | Ajoute des labels |
| GET | `/contacts` | Liste les contacts |
| POST | `/contacts` | Cree un contact |
| GET | `/contacts/search?q=` | Recherche contacts |
| GET | `/inboxes` | Liste les inboxes |
| POST | `/inboxes` | Cree un inbox |
| GET | `/webhooks` | Liste les webhooks |
| POST | `/webhooks` | Cree un webhook |

Documentation complete : https://www.chatwoot.com/developers/api/
