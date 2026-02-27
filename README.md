# Sweb — Messagerie IA & Infra Chatwoot

Messagerie omnicanale IA self-hosted pour la plateforme Sweb (tatoueurs professionnels).

## Stack

- **Chatwoot** v3.16.0 — Plateforme messagerie omnicanale
- **PostgreSQL 16 + pgvector** — Base de donnees + RAG vectoriel
- **Redis 7** — Cache, sessions, queues Sidekiq
- **Ollama** — Moteur IA local (Qwen3-8B + nomic-embed-text)
- **Orchestrateur** — Service Node.js/TypeScript custom (multi-tenant routing, RAG, provisioning)

## Quick start (dev local)

```bash
# 1. Setup complet automatise
./scripts/setup-dev.sh

# 2. Verifier que tout tourne
./scripts/test-stack.sh

# 3. Lancer l'orchestrateur
cd orchestrator && npm run dev
```

## Structure du projet

```
docker/                  Infrastructure Docker (compose, nginx, env)
orchestrator/            Service Node.js/TypeScript custom
  src/chatwoot/          Client API + webhook handler
  src/tenant/            Router multi-tenant + provisioning
  src/rag/               Ingestion + retrieval vectoriel
  src/ai/                Ollama client + prompts + intent detection
  src/monitoring/        Health checks
scripts/                 Scripts d'automatisation
docs/                    Documentation technique
```

## Documentation

- [Cahier des Charges Techniques](CAHIER_DES_CHARGES_TECHNIQUES.md) — Architecture, phases, specs API
- [Previsionnel](Prévisionnel%20—%20Messagerie%20IA%20&%20Infra%20Chatwoot%20f4ae949f2b28478d8223ffedc7d419b2.md) — Couts, scaling, planning

## Services (dev local)

| Service | URL |
|---------|-----|
| Chatwoot | http://localhost:3000 |
| Ollama API | http://localhost:11434 |
| Orchestrateur | http://localhost:3100 |
| PostgreSQL | localhost:5432 |
| Redis | localhost:6379 |
