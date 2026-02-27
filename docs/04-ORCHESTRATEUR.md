# 04 — Orchestrateur Sweb

> Service Node.js/TypeScript custom : structure, configuration, API, code annote.

---

## 1. Role

L'orchestrateur est le cerveau de la logique metier. Il se place entre Chatwoot et Ollama :

```
Chatwoot ──webhook──> Orchestrateur ──API──> Ollama
                           │
                           ├── Intent detection
                           ├── Tenant routing
                           ├── RAG retrieval (pgvector)
                           └── Reponse → Chatwoot API
```

**Actuellement implemente** (Phase 0) :
- Reception des webhooks Chatwoot
- Verification de signature
- Dispatch des evenements (message_created, conversation_created, etc.)
- Health check (Chatwoot + Ollama)
- Client API Chatwoot complet
- Detection d'intention (regex FR)
- Templates de prompts systeme

**A implementer** (Phase 1) :
- Pipeline IA complet (intent → RAG → LLM → reponse)
- Client Ollama (chat + embeddings)
- Tenant router (inbox → pro)
- RAG pipeline (ingestion + retrieval pgvector)
- Provisioning API (CRUD tenants)

## 2. Stack technique

| Element | Choix | Version |
|---------|-------|---------|
| Runtime | Node.js | 20 LTS+ |
| Langage | TypeScript (strict) | 5.x |
| Modules | ESM (`"type": "module"`) | — |
| Framework web | Express.js | 4.x |
| Logger | Pino + pino-pretty | 9.x |
| Config | dotenv | 16.x |
| Dev runner | tsx (watch mode) | — |
| Build | tsc | — |
| Tests | Vitest | — |

### Dependencies

```json
{
  "dependencies": {
    "express": "^4.18.2",
    "pg": "^8.11.0",
    "pgvector": "^0.1.8",
    "openai": "^4.20.0",
    "dotenv": "^16.3.1",
    "pino": "^9.0.0",
    "pino-pretty": "^11.0.0"
  },
  "devDependencies": {
    "@types/express": "^4.17.21",
    "@types/node": "^20.10.0",
    "tsx": "^4.6.0",
    "typescript": "^5.3.2",
    "vitest": "^1.0.0"
  }
}
```

## 3. Lancer en dev

```bash
cd orchestrator

# Installer les dependances
npm install

# Lancer avec hot-reload (recommande)
npx tsx watch src/index.ts

# OU via npm script
npm run dev
```

Sortie attendue :

```
[22:18:11] INFO: Sweb Orchestrator started on port 3100
    port: 3100
    env: "development"
    chatwoot: "http://localhost:3000"
    ollama: "http://localhost:11434"
```

## 4. Configuration — `src/config/env.ts`

La config est centralisee dans un objet `config` exporte. Le fichier charge :
1. `../docker/.env` (les memes variables que Docker)
2. `.env` local (override possible)

```typescript
export const config = {
  port: 3100,                    // PORT ou 3100
  nodeEnv: "development",        // NODE_ENV

  chatwoot: {
    baseUrl: "http://localhost:3000",  // CHATWOOT_BASE_URL
    apiToken: "Qocc7x...",            // CHATWOOT_API_TOKEN
    accountId: "2",                     // CHATWOOT_ACCOUNT_ID
    webhookSecret: "4b96412a...",       // CHATWOOT_WEBHOOK_SECRET
  },

  postgres: {
    host: "localhost",     // POSTGRES_HOST
    port: 5432,
    database: "chatwoot",
    username: "postgres",
    password: "...",       // POSTGRES_PASSWORD
  },

  redis: {
    url: "redis://localhost:6379",
    password: "...",
  },

  ollama: {
    baseUrl: "http://localhost:11434",  // OLLAMA_BASE_URL
    chatModel: "qwen3:8b",
    embedModel: "nomic-embed-text",
  },

  rag: {
    similarityThreshold: 0.7,   // Score minimum pour un match RAG
    topK: 5,                    // Nombre de resultats RAG retournes
    chunkSize: 200,             // Taille d'un chunk en tokens
    chunkOverlap: 50,           // Chevauchement entre chunks
  },
};
```

> **Important** : en Docker (dev overlay), les URLs sont remplacees par les noms de container :
> `CHATWOOT_BASE_URL=http://sweb-chatwoot:3000`, `OLLAMA_BASE_URL=http://sweb-ollama:11434`

## 5. Endpoints

### `GET /` — Info service

```bash
curl http://localhost:3100/
```

```json
{
  "service": "sweb-orchestrator",
  "version": "0.1.0",
  "endpoints": {
    "health": "/api/health",
    "webhook": "/webhooks/chatwoot"
  }
}
```

### `GET /api/health` — Health check

Verifie la connectivite avec Chatwoot et Ollama.

```bash
curl http://localhost:3100/api/health
```

```json
{
  "status": "ok",
  "version": "0.1.0",
  "uptime": 662.10,
  "checks": {
    "chatwoot": { "status": "ok", "latency_ms": 111 },
    "ollama": { "status": "ok", "latency_ms": 4 }
  }
}
```

Codes HTTP :
- `200` : tous les checks sont OK
- `503` : au moins un check est down

### `POST /webhooks/chatwoot` — Reception webhooks

Recoit les evenements de Chatwoot (envoyes par Sidekiq).

Headers attendus :
- `Content-Type: application/json`
- `x-chatwoot-signature` (optionnel — Chatwoot v3.16 ne l'envoie pas)

Reponse : `200 {"status":"received"}` (immediat, traitement asynchrone)

Voir [06-WEBHOOKS.md](06-WEBHOOKS.md) pour les details du payload.

## 6. Client API Chatwoot — `src/chatwoot/client.ts`

Client HTTP qui wrappe l'API REST Chatwoot v1. Exporte un singleton `chatwoot`.

### Methodes disponibles

| Methode | Endpoint Chatwoot | Description |
|---------|-------------------|-------------|
| `upsertContact(data)` | `POST /contacts` | Cree ou met a jour un contact |
| `searchContacts(query)` | `GET /contacts/search` | Recherche par nom/email/telephone |
| `updateContact(id, data)` | `PUT /contacts/:id` | Modifie un contact |
| `createConversation(data)` | `POST /conversations` | Cree une conversation |
| `getConversation(id)` | `GET /conversations/:id` | Recupere une conversation |
| `resolveConversation(id)` | `POST /conversations/:id/toggle_status` | Passe en "resolved" |
| `sendMessage(convId, content, opts)` | `POST /conversations/:id/messages` | Envoie un message |
| `sendPrivateNote(convId, content)` | idem (private: true) | Note interne (visible agents uniquement) |
| `sendQuickReplies(convId, text, opts)` | idem (input_select) | Boutons de reponse rapide |
| `addLabel(convId, label)` | `POST /conversations/:id/labels` | Ajoute un label |
| `assignAgent(convId, agentId)` | `POST /conversations/:id/assignments` | Assigne un agent |
| `unassign(convId)` | idem (null) | Desassigne |
| `createInbox(data)` | `POST /inboxes` | Cree un inbox |
| `getInbox(id)` | `GET /inboxes/:id` | Recupere un inbox |

### Exemple d'utilisation

```typescript
import { chatwoot } from "./chatwoot/client.js";

// Envoyer un message dans une conversation
await chatwoot.sendMessage(1, "Bonjour ! Comment puis-je vous aider ?");

// Envoyer une note privee (visible uniquement par les agents)
await chatwoot.sendPrivateNote(1, "Client interesse par un tatouage floral");

// Proposer des boutons de reponse rapide
await chatwoot.sendQuickReplies(1, "Que souhaitez-vous ?", [
  { title: "Voir les tarifs", value: "tarifs" },
  { title: "Prendre rendez-vous", value: "rdv" },
  { title: "Parler a un humain", value: "humain" },
]);

// Escalader vers un agent humain
await chatwoot.assignAgent(1, 2);
await chatwoot.addLabel(1, "escalade_humaine");
```

### Gestion d'erreurs

Le client lance une `Error` avec le code HTTP et le message si l'API Chatwoot retourne une erreur :

```
Chatwoot API POST /conversations/999/messages failed (404): {"error":"Not Found"}
```

## 7. Detection d'intention — `src/ai/intent.ts`

Detection par regex adaptee au francais, avant l'appel LLM (rapide, zero cout).

### Intentions supportees

| Intent | Patterns detectes | Exemple |
|--------|-------------------|---------|
| `booking` | reserv, rendez-vous, rdv, dispo, quand, creneau | "Avez-vous des dispos la semaine prochaine ?" |
| `pricing` | prix, tarif, combien, cout, devis, budget | "Combien coute un tatouage geometrique ?" |
| `faq` | arrhes, annul, aftercare, retouche, soin, cicatris, hygiene | "Comment entretenir mon tatouage ?" |
| `human_handoff` | parler a, humain, vrai personne, agent, artiste, robot | "Je veux parler a un vrai humain" |
| `general` | (fallback si aucun pattern) | "Bonjour" |

### Utilisation

```typescript
import { detectIntent } from "./ai/intent.js";

detectIntent("Quels sont vos tarifs ?");        // → "pricing"
detectIntent("Je veux un rdv mardi");            // → "booking"
detectIntent("Comment cicatrise un tatouage ?"); // → "faq"
detectIntent("Parler a un humain");              // → "human_handoff"
detectIntent("Bonjour !");                       // → "general"
```

## 8. Templates de prompts — `src/ai/prompts.ts`

Le prompt systeme est construit dynamiquement par tenant :

```typescript
import { buildSystemPrompt } from "./ai/prompts.js";

const prompt = buildSystemPrompt({
  businessName: "Ink Studio Paris",
  language: "francais",
  escalationMessage: "Je vais transmettre votre demande a l'artiste.",
  aiPersonality: "Decontracte et enthousiaste",
  ragContext: "Services: tatouage geometrique 150-300€, floral 200-500€...",
});
```

Prompt genere :

```
Tu es l'assistant virtuel de Ink Studio Paris, un(e) tatoueur/tatoueuse professionnel(le).

PERSONNALITE : Decontracte et enthousiaste

REGLES STRICTES :
1. Reponds UNIQUEMENT a partir du contexte fourni ci-dessous.
2. Si tu ne trouves pas l'information dans le contexte, dis : "Je vais transmettre..."
3. Sois chaleureux, professionnel et concis (max 3 phrases).
4. Ne donne JAMAIS de conseils medicaux.
5. Pour les reservations, guide vers le formulaire de demande.
6. Langue : francais

CONTEXTE (base de connaissances de Ink Studio Paris) :
Services: tatouage geometrique 150-300€, floral 200-500€...
```

## 9. Logger — `src/logger.ts`

Pino avec pretty-print en dev :

```typescript
import { logger } from "./logger.js";

logger.info({ conversationId: 1 }, "Message recu");
logger.error({ error }, "Erreur pipeline IA");
logger.debug({ payload }, "Webhook payload");
```

Sortie dev (pretty-print avec couleurs) :

```
[22:38:20] INFO: Dispatching webhook event
    event: "message_created"
[22:38:20] INFO: Incoming message
    conversationId: 1
    sender: "Marie Dupont"
    content: "Bonjour, avez-vous des disponibilites la semaine..."
```

Sortie prod (JSON structuré, compatible ELK/Loki) :

```json
{"level":30,"time":1772145500,"msg":"Incoming message","conversationId":1,"sender":"Marie Dupont"}
```

## 10. Build et deploiement

### Build TypeScript

```bash
cd orchestrator
npm run build
# Genere dist/ avec les fichiers .js compiles
```

### Lancer en production

```bash
node dist/index.js
```

### Docker build

Le Dockerfile dans `orchestrator/` :

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY dist/ ./dist/
CMD ["node", "dist/index.js"]
```
