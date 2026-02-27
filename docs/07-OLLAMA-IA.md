# 07 — Ollama & IA

> Modeles IA, API compatible OpenAI, configuration, prompts, intent detection.

---

## 1. Pourquoi Ollama ?

| Critere | Ollama (local) | OpenAI API (cloud) |
|---------|---------------|-------------------|
| Confidentialite | Donnees restent sur le serveur | Donnees transitent chez OpenAI |
| RGPD | Conforme nativement | Necessite DPA + clauses |
| Cout | Fixe (hardware) | Variable (tokens) |
| Latence reseau | 0ms | 100-500ms |
| Disponibilite | Pas de dependance externe | Depend d'OpenAI |
| Qualite reponses | Bonne (8B params) | Excellente (175B+ params) |

**Choix Sweb** : Ollama pour la conformite RGPD totale (O5 du CDC) et le cout fixe (O6).

## 2. Modeles installes

### Qwen3-8B — Chat & raisonnement

| Propriete | Valeur |
|-----------|--------|
| Nom | `qwen3:8b` |
| Taille | ~5.2 Go |
| Parametres | 8 milliards |
| Contexte max | 32k tokens |
| Langues | Multilingual (FR, EN, CN, ...) |
| Tool calling | Oui (natif) |
| Mode thinking | Oui (desactivable avec `/no_think`) |

**Utilisation** : Generation des reponses IA dans les conversations. C'est le modele qui "parle" aux clients.

**Performances typiques** :

| Hardware | Latence 1ere reponse | Tokens/seconde |
|----------|---------------------|----------------|
| CPU only (8 cores) | 15-30s | 5-10 t/s |
| NVIDIA RTX 3060 (12 Go) | 2-4s | 30-50 t/s |
| NVIDIA RTX 4090 (24 Go) | 1-2s | 80-120 t/s |

### nomic-embed-text — Embeddings RAG

| Propriete | Valeur |
|-----------|--------|
| Nom | `nomic-embed-text` |
| Taille | ~274 Mo |
| Dimensions | 768 |
| Max tokens input | 8192 |
| Type | Texte → vecteur |

**Utilisation** : Transformer du texte (FAQ, tarifs, bio du pro) en vecteurs numeriques pour la recherche semantique (RAG).

## 3. API Ollama — Compatible OpenAI

Ollama expose une API compatible avec le format OpenAI. Cela permet d'utiliser n'importe quel SDK OpenAI (Python, Node.js) en changeant simplement le `baseURL`.

### Endpoint chat — `/v1/chat/completions`

```bash
curl http://localhost:11434/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen3:8b",
    "messages": [
      {"role": "system", "content": "Tu es un assistant pour tatoueurs."},
      {"role": "user", "content": "Quels sont vos tarifs ?"}
    ],
    "temperature": 0.7,
    "max_tokens": 500
  }'
```

Reponse :

```json
{
  "id": "chatcmpl-123",
  "object": "chat.completion",
  "model": "qwen3:8b",
  "choices": [{
    "index": 0,
    "message": {
      "role": "assistant",
      "content": "Nos tarifs dependent de la taille et de la complexite..."
    },
    "finish_reason": "stop"
  }],
  "usage": {
    "prompt_tokens": 42,
    "completion_tokens": 85,
    "total_tokens": 127
  }
}
```

### Endpoint embeddings — `/v1/embeddings`

```bash
curl http://localhost:11434/v1/embeddings \
  -H "Content-Type: application/json" \
  -d '{
    "model": "nomic-embed-text",
    "input": "Tatouage floral avant-bras"
  }'
```

Reponse :

```json
{
  "object": "list",
  "data": [{
    "object": "embedding",
    "embedding": [0.0123, -0.0456, 0.0789, ...],
    "index": 0
  }],
  "model": "nomic-embed-text",
  "usage": {
    "prompt_tokens": 5,
    "total_tokens": 5
  }
}
```

> Le vecteur retourne fait 768 dimensions (nombres flottants).

### Endpoint natif Ollama — `/api/tags`

```bash
# Lister les modeles installes
curl http://localhost:11434/api/tags
```

```json
{
  "models": [
    {
      "name": "qwen3:8b",
      "size": 5578999808,
      "digest": "a2c89cefc093...",
      "modified_at": "2026-02-26T..."
    },
    {
      "name": "nomic-embed-text:latest",
      "size": 274302464,
      "digest": "0a109f422b47...",
      "modified_at": "2026-02-26T..."
    }
  ]
}
```

## 4. Configuration Ollama

### Variables Docker

Definies dans `docker-compose.yml` et `docker/.env` :

```yaml
environment:
  - OLLAMA_HOST=0.0.0.0:11434          # Ecoute sur toutes les interfaces
  - OLLAMA_NUM_PARALLEL=4               # Requetes simultanees
  - OLLAMA_MAX_LOADED_MODELS=2          # Modeles charges en VRAM
  - OLLAMA_KEEP_ALIVE=24h              # Modeles restes en memoire
  - OLLAMA_FLASH_ATTENTION=1            # Optimisation GPU
```

### Explication des parametres

| Parametre | Valeur | Impact |
|-----------|--------|--------|
| `OLLAMA_NUM_PARALLEL` | 4 | 4 clients peuvent faire du chat/embed en meme temps. Au-dela, les requetes sont mises en file. |
| `OLLAMA_MAX_LOADED_MODELS` | 2 | qwen3:8b + nomic-embed-text restes en VRAM. Si un 3e modele est demande, le moins utilise est dechargé. |
| `OLLAMA_KEEP_ALIVE` | 24h | Les modeles restent charges 24h sans requete. Evite le rechargement lent (~10s) a chaque requete. |
| `OLLAMA_FLASH_ATTENTION` | 1 | Active Flash Attention 2 sur les GPU compatibles. Reduit la memoire et accelere l'inference. |

### Memoire requise

| Configuration | RAM necessaire | VRAM necessaire |
|---------------|---------------|-----------------|
| CPU only | 12 Go RAM | — |
| GPU (qwen3:8b) | 4 Go RAM | 6 Go VRAM |
| GPU (qwen3:8b + nomic) | 4 Go RAM | 7 Go VRAM |

## 5. Utilisation avec le SDK OpenAI (Node.js)

L'orchestrateur utilise le package `openai` (Phase 1) pour communiquer avec Ollama :

```typescript
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "http://localhost:11434/v1",   // Ollama au lieu d'OpenAI
  apiKey: "ollama",                        // Valeur ignoree par Ollama
});

// Chat
const chat = await client.chat.completions.create({
  model: "qwen3:8b",
  messages: [
    { role: "system", content: "Tu es un assistant tatoueur..." },
    { role: "user", content: "Quels sont vos tarifs ?" },
  ],
  temperature: 0.7,
  max_tokens: 500,
});

console.log(chat.choices[0].message.content);

// Embeddings
const embed = await client.embeddings.create({
  model: "nomic-embed-text",
  input: "Tatouage floral avant-bras",
});

console.log(embed.data[0].embedding);  // [0.0123, -0.0456, ...]
```

## 6. Desactiver le mode thinking (Qwen3)

Qwen3-8B a un mode "thinking" ou il reflechit a voix haute avant de repondre. En production, cela ajoute de la latence inutile.

### Option 1 : Suffixe `/no_think` dans le prompt

```json
{
  "model": "qwen3:8b",
  "messages": [
    {"role": "user", "content": "Quels sont vos tarifs ? /no_think"}
  ]
}
```

### Option 2 : Parametre Ollama

```json
{
  "model": "qwen3:8b",
  "messages": [...],
  "options": {
    "num_ctx": 4096
  }
}
```

## 7. Pipeline IA prevu (Phase 1)

```
Message entrant : "Combien coute un tatouage geometrique ?"
  │
  ├─ 1. Intent detection (regex)
  │     → intent: "pricing"
  │
  ├─ 2. Tenant routing
  │     → inbox_id 1 → tenant "ink-studio-paris"
  │
  ├─ 3. RAG retrieval (pgvector)
  │     → Embed la question avec nomic-embed-text
  │     → Recherche cosine similarity dans les embeddings du tenant
  │     → Resultat : "Tatouage geometrique : 150-300€ selon taille..."
  │
  ├─ 4. Build system prompt
  │     → Injecte le contexte RAG + personnalite du pro
  │
  ├─ 5. LLM chat (qwen3:8b)
  │     → Genere la reponse : "Nos tatouages geometriques vont de 150 a 300€..."
  │
  └─ 6. Envoyer dans Chatwoot
        → chatwoot.sendMessage(convId, reponse)
```

## 8. Gestion des modeles

### Telecharger un modele

```bash
docker compose -f docker/docker-compose.yml exec ollama ollama pull qwen3:8b
```

### Lister les modeles

```bash
docker compose -f docker/docker-compose.yml exec ollama ollama list
```

### Supprimer un modele

```bash
docker compose -f docker/docker-compose.yml exec ollama ollama rm qwen3:8b
```

### Tester un modele en interactif

```bash
docker compose -f docker/docker-compose.yml exec -it ollama ollama run qwen3:8b
# Tape ta question, Ctrl+D pour quitter
```

### Changer de modele

Pour utiliser un modele different (ex: `llama3.1:8b`) :

1. Telecharger : `ollama pull llama3.1:8b`
2. Modifier `OLLAMA_CHAT_MODEL` dans `docker/.env`
3. Relancer l'orchestrateur

## 9. Monitoring

### Verifier qu'Ollama repond

```bash
curl http://localhost:11434/api/tags
```

### Verifier qu'un modele est charge

```bash
curl http://localhost:11434/api/ps
```

Retourne les modeles actuellement en memoire avec leur utilisation.

### Health check de l'orchestrateur

```bash
curl http://localhost:3100/api/health
# {"checks": {"ollama": {"status": "ok", "latency_ms": 4}}}
```
