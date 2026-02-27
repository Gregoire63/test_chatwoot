# 08 — Troubleshooting

> Problemes rencontres pendant le setup et solutions detaillees.

---

## 1. Port 3000 deja occupe

### Symptome

```
Error starting userland proxy: listen tcp4 0.0.0.0:3000: bind: address already in use
```

### Cause

Un autre processus utilise le port 3000 (Node.js, autre serveur web, etc.).

### Solution

```bash
# Trouver le processus sur le port 3000
# Linux/Mac :
lsof -i :3000
# Windows :
netstat -ano | findstr :3000

# Tuer le processus (remplacer PID)
# Linux/Mac :
kill -9 <PID>
# Windows :
taskkill /F /PID <PID>

# Ou changer le port Chatwoot dans docker/.env :
CHATWOOT_PORT=3001
```

---

## 2. pgvector extension non activee

### Symptome

Le script `test-stack.sh` echoue au check pgvector :

```
✗ pgvector extension — NOT FOUND
```

### Cause

L'image `pgvector/pgvector:pg16` contient l'extension mais ne l'active pas automatiquement.

### Solution

```bash
docker compose -f docker/docker-compose.yml exec -T postgres \
  psql -U postgres -d chatwoot -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

Verification :

```bash
docker compose -f docker/docker-compose.yml exec -T postgres \
  psql -U postgres -d chatwoot -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';"
```

---

## 3. Table "response_sources" does not exist

### Symptome

```
ActiveRecord::StatementInvalid
PG::UndefinedTable: ERROR: relation "response_sources" does not exist
LINE 9: WHERE a.attrelid = '"response_sources"'::regclass
```

L'erreur se produit quand on cree une conversation ou quand le code Captain AI est execute.

### Cause

Chatwoot v3.16 definit des modeles ActiveRecord (`ResponseSource`, `Response`, etc.) qui heritent de `Enterprise::ApplicationRecord`. Les migrations de ces tables ne sont pas incluses dans l'edition community, mais le code les reference quand les features Captain AI sont activees.

### Solution

Creer les tables manuellement. Voir [02-INSTALLATION.md — Etape 5](02-INSTALLATION.md#etape-5--creer-les-tables-captain-ai) pour le SQL complet.

### Verification

```bash
docker compose -f docker/docker-compose.yml exec -T postgres \
  psql -U postgres -d chatwoot \
  -c "SELECT tablename FROM pg_tables WHERE tablename LIKE 'response%' OR tablename LIKE 'inbox_response%';"
```

Resultat attendu : `response_sources`, `inbox_response_sources`, `response_documents`, `responses`.

---

## 4. Feature flags : enable_features! ne fonctionne pas

### Symptome

```ruby
Account.find(2).enable_features!(:captain_integration)
# → NoMethodError ou rien ne se passe (feature toujours OFF)
```

### Cause

`enable_features!` est une methode Enterprise protegee par la licence commerciale. En edition community, elle est soit absente soit sans effet.

### Solution

Manipuler directement le bitmask SQL :

```bash
docker compose exec -T rails bundle exec rails runner '
account = Account.find(2)
current = account.feature_flags || 0
# captain_integration = bit 35 = 34359738368
# agent_bots = bit 8 = 256
# response_bot = bit 28 = 268435456
new_flags = current | 34359738368 | 256 | 268435456
Account.where(id: 2).update_all(feature_flags: new_flags)
puts "#{current} → #{new_flags}"
'
```

### Decouvrir de nouveaux bits

Pour trouver la valeur d'un feature flag :

```bash
docker compose exec -T rails bundle exec rails runner '
puts Account::FEATURE_FLAGS.to_h { |k, v| [k, 1 << v] }
'
```

---

## 5. Variables d'environnement non rechargees apres restart

### Symptome

Apres avoir modifie `docker/.env`, les containers ne prennent pas les nouvelles valeurs.

### Cause

`docker compose restart` ne relit PAS le fichier `.env`. Il redemarre les containers avec l'ancienne config.

### Solution

Utiliser `up -d` au lieu de `restart` :

```bash
cd docker
docker compose up -d
# Docker recree les containers avec les nouvelles variables
```

Verification :

```bash
docker compose exec rails env | grep CHATWOOT_API_TOKEN
```

---

## 6. Webhook retourne 401 Unauthorized

### Symptome

Logs Sidekiq :

```
Exception: Invalid webhook URL http://host.docker.internal:3100/webhooks/chatwoot : 401 Unauthorized
```

### Cause

L'orchestrateur rejette le webhook car la verification de signature echoue. Chatwoot v3.16 ne signe pas les account webhooks (pas de header `x-chatwoot-signature`).

### Solution

Le handler a ete corrige pour accepter les webhooks sans signature en mode development :

```typescript
// handler.ts
if (config.nodeEnv === "development") {
  return true;  // Accepte tout en dev
}
```

Si le probleme persiste :

1. Verifier que `NODE_ENV=development` :
   ```bash
   # Si lance localement (tsx watch)
   echo $NODE_ENV
   # Si dans Docker
   docker compose exec orchestrator env | grep NODE_ENV
   ```

2. Ou vider le `CHATWOOT_WEBHOOK_SECRET` dans `.env` (bypass complet).

---

## 7. Messages en status "failed" dans Chatwoot

### Symptome

Les messages apparaissent avec `status: "failed"` et `external_error: "401 Unauthorized"` (ou autre erreur).

### Cause

L'inbox de type Channel::Api a un champ `webhook_url` configure. Quand Chatwoot envoie les messages via ce webhook et que le destinataire retourne une erreur, le message est marque `failed`.

Ce webhook est **different** de l'account webhook — c'est un callback de livraison specifique au Channel::Api.

### Solution

Retirer le `webhook_url` de l'inbox :

```bash
curl -X PATCH "http://localhost:3000/api/v1/accounts/2/inboxes/1" \
  -H "api_access_token: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"channel": {"webhook_url": ""}}'
```

Les deux mecanismes :
- **Account webhook** : pour l'orchestrateur (notifications d'events)
- **Channel API webhook_url** : pour les systemes externes qui gerent la livraison des messages (ne pas utiliser avec l'orchestrateur)

---

## 8. curl/wget non disponible dans le container Rails

### Symptome

```bash
docker compose exec rails curl http://sweb-ollama:11434
# → exec: "curl": executable file not found
```

### Cause

L'image Chatwoot est basee sur une image Ruby minimale sans curl/wget.

### Solution

Utiliser Ruby pour tester la connectivite :

```bash
docker compose exec -T rails ruby -e "
  require 'socket'
  TCPSocket.new('sweb-ollama', 11434).close
  puts 'OK : connexion reussie'
rescue => e
  puts \"ERREUR : #{e.message}\"
"
```

Ou wget (parfois present) :

```bash
docker compose exec rails wget -qO- http://sweb-ollama:11434/api/tags
```

---

## 9. Ollama : modele lent a repondre

### Symptome

Les reponses d'Ollama prennent 15-30 secondes.

### Causes possibles

1. **Pas de GPU** : Ollama tourne en CPU only
2. **Modele pas precharge** : Premier appel apres demarrage = chargement en memoire (~10s)
3. **RAM insuffisante** : Swapping disque

### Diagnostic

```bash
# Verifier si GPU detecte
docker compose exec ollama nvidia-smi 2>/dev/null || echo "Pas de GPU"

# Verifier les modeles charges
curl http://localhost:11434/api/ps

# Verifier la memoire
docker stats --no-stream
```

### Solutions

1. **Precharger le modele** au demarrage :
   ```bash
   curl http://localhost:11434/v1/chat/completions \
     -d '{"model":"qwen3:8b","messages":[{"role":"user","content":"hello"}]}'
   ```

2. **Augmenter KEEP_ALIVE** pour garder le modele charge :
   ```ini
   OLLAMA_KEEP_ALIVE=24h   # au lieu de 5m par defaut
   ```

3. **Activer GPU** (prod) : voir [03-DOCKER.md — Override prod](03-DOCKER.md#4-override-prod--docker-composeprodyml)

---

## 10. Docker compose : "no configuration file provided"

### Symptome

```
no configuration file provided: not found
```

### Cause

La commande `docker compose` est lancee depuis le mauvais repertoire.

### Solution

Toujours lancer depuis le dossier `docker/` ou specifier le fichier :

```bash
# Option 1 : aller dans le bon dossier
cd docker && docker compose up -d

# Option 2 : specifier le fichier
docker compose -f docker/docker-compose.yml up -d
```

---

## 11. "database chatwoot does not exist"

### Symptome

Rails ne demarre pas avec une erreur PostgreSQL.

### Solution

```bash
docker compose exec -T rails bundle exec rails db:chatwoot_prepare
```

Si la DB existe deja mais est corrompue :

```bash
# Reset complet (PERD TOUTES LES DONNEES)
docker compose exec -T rails bundle exec rails db:drop
docker compose exec -T rails bundle exec rails db:chatwoot_prepare
```

---

## 12. Checklist de diagnostic rapide

Quand quelque chose ne marche pas, suivre cette liste dans l'ordre :

```bash
# 1. Tous les containers tournent ?
docker compose -f docker/docker-compose.yml ps

# 2. Logs d'erreur ?
docker compose -f docker/docker-compose.yml logs --tail 20 rails
docker compose -f docker/docker-compose.yml logs --tail 20 sidekiq

# 3. PostgreSQL sain ?
docker compose -f docker/docker-compose.yml exec postgres pg_isready

# 4. Redis sain ?
docker compose -f docker/docker-compose.yml exec redis redis-cli ping

# 5. Chatwoot accessible ?
curl -s -o /dev/null -w "%{http_code}" http://localhost:3000

# 6. Ollama accessible ?
curl -s http://localhost:11434/api/tags | head -1

# 7. Orchestrateur accessible ?
curl -s http://localhost:3100/api/health

# 8. OU lancer le script complet :
./scripts/test-stack.sh
```
