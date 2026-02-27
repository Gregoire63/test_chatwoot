# 06 — Systeme de Webhooks

> Flux complet message → webhook → orchestrateur, types de webhooks, payloads, exemples.

---

## 1. Vue d'ensemble

Quand un evenement se produit dans Chatwoot (nouveau message, nouvelle conversation, etc.), Sidekiq envoie un `POST` HTTP vers l'URL configuree dans le webhook.

```
Client envoie un message
        │
        ▼
  Chatwoot Rails (cree le Message en DB)
        │
        ▼
  Sidekiq (EventDispatcherJob → WebhookJob)
        │
        ▼  POST http://host.docker.internal:3100/webhooks/chatwoot
        │  Body: JSON payload avec event + donnees
        │
        ▼
  Orchestrateur (Express.js)
        │
  webhook.ts → handler.ts → dispatch vers le bon handler
```

**Delai** : le webhook est envoye de maniere asynchrone par Sidekiq. En pratique, la latence est de 50-200ms apres la creation du message.

## 2. Types de webhooks

Chatwoot a **deux mecanismes** de webhook distincts. C'est une source de confusion frequente.

### Account webhook (celui qu'on utilise)

| Aspect | Detail |
|--------|--------|
| Configuration | Via API `POST /api/v1/accounts/:id/webhooks` |
| Declencheur | Tout evenement du compte (messages, conversations, contacts) |
| Signature | **Aucune** (Chatwoot v3.16 ne signe pas les account webhooks) |
| URL | `http://host.docker.internal:3100/webhooks/chatwoot` |
| Livraison | Sidekiq `WebhookJob` (queue: medium) |
| Timeout | 5 secondes |

### Channel API webhook (a ne PAS utiliser avec l'orchestrateur)

| Aspect | Detail |
|--------|--------|
| Configuration | Champ `webhook_url` sur un inbox de type Channel::Api |
| Declencheur | Messages envoyes/recus sur cet inbox specifique |
| Signature | Aucune |
| Impact erreur | Si le webhook retourne une erreur, le message passe en status `failed` |

> **Important** : ne pas mettre la meme URL pour les deux. Si l'inbox Channel::Api a un `webhook_url` et que l'orchestrateur retourne une erreur (ex: 401), le message sera marque `failed` dans Chatwoot. C'est pourquoi on a retire le `webhook_url` de l'inbox.

## 3. Webhook actuel

```bash
# Voir le webhook configure
curl -s "http://localhost:3000/api/v1/accounts/2/webhooks" \
  -H "api_access_token: Qocc7xMB3txmMbM6AjboAxMh"
```

```json
{
  "payload": {
    "webhooks": [{
      "id": 1,
      "url": "http://host.docker.internal:3100/webhooks/chatwoot",
      "account_id": 2,
      "subscriptions": [
        "message_created",
        "message_updated",
        "conversation_created",
        "conversation_status_changed",
        "conversation_updated",
        "contact_created",
        "contact_updated"
      ]
    }]
  }
}
```

## 4. Events souscrits

| Event | Declencheur | Utilisation orchestrateur |
|-------|-------------|--------------------------|
| `message_created` | Nouveau message (entrant ou sortant) | **Principal** — declenche le pipeline IA |
| `message_updated` | Message modifie (statut, contenu) | Monitoring des erreurs de livraison |
| `conversation_created` | Nouvelle conversation | Message de bienvenue personnalise |
| `conversation_status_changed` | Open → Resolved, etc. | Nettoyage, analytics |
| `conversation_updated` | Modification conversation | Monitoring |
| `contact_created` | Nouveau contact | Provisioning tenant (Phase 1) |
| `contact_updated` | Modification contact | Sync donnees |

## 5. Payloads — Exemples reels

### `message_created` (message entrant)

C'est l'event principal. Voici un payload reel capture en dev :

```json
{
  "event": "message_created",
  "id": 3,
  "content": "Bonjour, avez-vous des disponibilites la semaine prochaine ?",
  "message_type": "incoming",
  "content_type": "text",
  "private": false,
  "source_id": null,
  "created_at": "2026-02-26T22:38:20.867Z",
  "account": {
    "id": 2,
    "name": "SWEB"
  },
  "inbox": {
    "id": 1,
    "name": "Website Chat"
  },
  "conversation": {
    "id": 1,
    "inbox_id": 1,
    "status": "open",
    "channel": "Channel::Api",
    "can_reply": true,
    "unread_count": 3,
    "waiting_since": 1772144663,
    "contact_inbox": {
      "source_id": "2fbd0eeb-dc56-4a70-a68e-75f1b80d5285"
    },
    "meta": {
      "sender": {
        "id": 1,
        "name": "Marie Dupont",
        "email": "marie.dupont@test.fr",
        "phone_number": "+33612345678",
        "type": "contact"
      },
      "assignee": null,
      "team": null
    },
    "messages": [
      {
        "id": 3,
        "content": "Bonjour, avez-vous des disponibilites la semaine prochaine ?",
        "message_type": 0,
        "status": "sent",
        "sender": {
          "id": 1,
          "name": "Marie Dupont",
          "type": "contact"
        }
      }
    ]
  },
  "sender": {
    "id": 1,
    "name": "Marie Dupont",
    "email": "marie.dupont@test.fr",
    "phone_number": "+33612345678",
    "avatar": ""
  }
}
```

### `conversation_created`

```json
{
  "event": "conversation_created",
  "conversation": {
    "id": 1,
    "inbox_id": 1,
    "status": "open",
    "contact": {
      "id": 1,
      "name": "Marie Dupont",
      "email": "marie.dupont@test.fr"
    }
  },
  "inbox": {
    "id": 1,
    "name": "Website Chat"
  },
  "account": {
    "id": 2,
    "name": "SWEB"
  }
}
```

### `contact_updated`

```json
{
  "event": "contact_updated",
  "id": 1,
  "name": "Marie Dupont",
  "email": "marie.dupont@test.fr",
  "phone_number": "+33612345678",
  "account": { "id": 2, "name": "SWEB" },
  "changed_attributes": [
    { "last_activity_at": {
        "previous_value": "2026-02-26T22:24:46Z",
        "current_value": "2026-02-26T22:38:20Z"
    }}
  ]
}
```

## 6. Traitement cote orchestrateur

### Parcours du code

```
POST /webhooks/chatwoot
  │
  └─> webhook.ts (Express Router)
        │
        ├─ Verifie la signature (verifyWebhookSignature)
        │   En dev: accepte tout (Chatwoot ne signe pas)
        │   En prod: reseau Docker interne uniquement
        │
        ├─ Repond 200 immediatement (traitement async apres)
        │
        └─ dispatchWebhookEvent(payload)
             │
             └─> handler.ts
                  │
                  ├─ Extrait payload.event
                  ├─ Cherche le handler enregistre
                  └─ Appelle le handler (ex: onChatwootEvent("message_created", ...))
```

### Filtres anti-boucle (handler `message_created`)

Pour eviter que l'orchestrateur reponde a ses propres messages :

```typescript
// N'accepter que les messages entrants (pas outgoing, pas activity)
if (messageType !== "incoming") return;

// Ignorer les notes privees
if (isPrivate) return;

// Ignorer les messages vides
if (!content.trim()) return;

// Ignorer si pas de conversation associee
if (!conversationId) return;
```

### Enregistrer un handler custom

```typescript
import { onChatwootEvent } from "./chatwoot/handler.js";

onChatwootEvent("message_created", async (payload) => {
  const content = payload.content || "";
  const conversationId = payload.conversation?.id;
  // ... logique metier
});
```

## 7. Verification de signature

### Situation actuelle (Chatwoot v3.16)

Chatwoot v3.16 **ne signe PAS** les account webhooks. Le code source (`Webhooks::Trigger`) fait un simple `RestClient::Request.execute` sans ajouter de header de signature.

### Strategie de securite

| Environnement | Protection |
|---------------|------------|
| Dev local | Aucune verification (accepte tout) |
| Dev Docker | Reseau Docker isole (non accessible depuis l'exterieur) |
| Production | Orchestrateur dans le reseau Docker, pas de port expose |

### Si besoin de signature custom (prod avancee)

Le handler supporte une verification HMAC optionnelle via le header `x-chatwoot-signature` :

```typescript
// handler.ts - verification en production
if (config.nodeEnv !== "development" && signature) {
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  // Compare en temps constant (timing-safe)
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
```

## 8. Tester les webhooks manuellement

### Simuler un webhook avec curl

```bash
# Payload de test
PAYLOAD='{"event":"message_created","message_type":"incoming","content":"Test webhook","private":false,"conversation":{"id":1},"inbox":{"id":1,"name":"Website Chat"},"sender":{"name":"Test Client"}}'

# Envoyer (sans signature — dev mode)
curl -X POST http://localhost:3100/webhooks/chatwoot \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD"

# Reponse attendue :
# {"status":"received"}
```

### Simuler avec signature HMAC

```bash
SECRET="4b96412af4a0d9532a9d9a263db9dab87e9306b7352e86d75a4e12283fc09205"
PAYLOAD='{"event":"message_created","content":"Test signe"}'

SIGNATURE=$(echo -n "$PAYLOAD" | openssl dgst -sha256 -hmac "$SECRET" | awk '{print $NF}')

curl -X POST http://localhost:3100/webhooks/chatwoot \
  -H "Content-Type: application/json" \
  -H "x-chatwoot-signature: $SIGNATURE" \
  -d "$PAYLOAD"
```

### Envoyer un vrai message (declenche le webhook automatiquement)

```bash
curl -X POST "http://localhost:3000/api/v1/accounts/2/conversations/1/messages" \
  -H "api_access_token: Qocc7xMB3txmMbM6AjboAxMh" \
  -H "Content-Type: application/json" \
  -d '{"content":"Message de test","message_type":"incoming"}'
```

Verifier dans les logs Sidekiq :

```bash
docker compose -f docker/docker-compose.yml logs sidekiq | grep -i webhook | tail -5
```

## 9. Debugging

### Webhook pas delivre ?

1. Verifier que le webhook existe :
   ```bash
   curl -s "http://localhost:3000/api/v1/accounts/2/webhooks" \
     -H "api_access_token: $TOKEN"
   ```

2. Verifier que Sidekiq tourne :
   ```bash
   docker compose ps sidekiq
   ```

3. Verifier les logs Sidekiq :
   ```bash
   docker compose logs sidekiq | grep -i "WebhookJob\|Exception"
   ```

4. Verifier que l'orchestrateur est accessible depuis Docker :
   ```bash
   docker compose exec rails curl -s http://host.docker.internal:3100/api/health
   ```

### Webhook retourne 401 ?

- Verifier que `NODE_ENV=development` (la verification est relaxee en dev)
- Ou desactiver temporairement le `CHATWOOT_WEBHOOK_SECRET` dans `.env`

### Message en status "failed" ?

- C'est le Channel API webhook (pas l'account webhook) qui cause ca
- Verifier que l'inbox n'a PAS de `webhook_url` :
  ```bash
  curl -s "http://localhost:3000/api/v1/accounts/2/inboxes/1" \
    -H "api_access_token: $TOKEN" | grep webhook_url
  ```
