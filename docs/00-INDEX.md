# Documentation Technique — Sweb Messagerie IA

> **Projet** : Messagerie omnicanale IA self-hosted pour tatoueurs professionnels
> **Stack** : Chatwoot v3.16 + PostgreSQL 16/pgvector + Redis 7 + Ollama (Qwen3-8B)
> **Date** : 26 fevrier 2026

---

## Sommaire

| # | Document | Description |
|---|----------|-------------|
| 01 | [Architecture](01-ARCHITECTURE.md) | Vue globale du systeme, composants, flux de donnees, diagrammes |
| 02 | [Installation](02-INSTALLATION.md) | Guide pas a pas pour installer le projet en local (Windows/Linux/Mac) |
| 03 | [Docker](03-DOCKER.md) | Compose files, services, reseau, volumes, commandes utiles |
| 04 | [Orchestrateur](04-ORCHESTRATEUR.md) | Service TypeScript custom : structure, config, API, code annote |
| 05 | [Configuration Chatwoot](05-CHATWOOT-CONFIG.md) | Compte admin, Captain AI, feature flags, tables Enterprise |
| 06 | [Webhooks](06-WEBHOOKS.md) | Flux complet message → webhook → orchestrateur, payloads, exemples |
| 07 | [Ollama & IA](07-OLLAMA-IA.md) | Modeles IA, API compatible OpenAI, prompts, intent detection |
| 08 | [Troubleshooting](08-TROUBLESHOOTING.md) | Problemes rencontres et solutions detaillees |
| 09 | [Phase 1 — Plan](09-PHASE1-PLAN.md) | Plan technique pour le multi-tenant, RAG, pipeline IA |

---

## Reference rapide — Commandes essentielles

```bash
# Demarrer toute la stack
cd docker && docker compose up -d

# Verifier l'etat
./scripts/test-stack.sh

# Lancer l'orchestrateur (dev, hot-reload)
cd orchestrator && npx tsx watch src/index.ts

# Health check orchestrateur
curl http://localhost:3100/api/health

# Logs d'un service
docker compose -f docker/docker-compose.yml logs -f rails
docker compose -f docker/docker-compose.yml logs -f sidekiq

# Console Rails (debug)
docker compose -f docker/docker-compose.yml exec rails bundle exec rails console
```

## URLs des services (dev local)

| Service | URL | Identifiant |
|---------|-----|-------------|
| Chatwoot | http://localhost:3000 | Admin : voir .env |
| Ollama API | http://localhost:11434 | — |
| Orchestrateur | http://localhost:3100 | — |
| PostgreSQL | localhost:5432 | postgres / voir POSTGRES_PASSWORD |
| Redis | localhost:6379 | voir REDIS_PASSWORD |

## Documents connexes

- [Cahier des Charges Techniques](../CAHIER_DES_CHARGES_TECHNIQUES.md) — Specifications completes, phases, criteres d'acceptation
- [README](../README.md) — Quick start
