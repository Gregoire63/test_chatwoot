# Prévisionnel — Messagerie IA & Infra Chatwoot

> Date : 17 février 2026
> 

> Contexte : Analyse complémentaire à l'Analyse — Pivot Tatoueur
> 

> Objectif : Estimer les coûts et l'architecture d'une messagerie omnicanale IA self-hosted pour Sweb
> 

> Sources : Rapport sur Chatwoot, benchmarks LLM open-source, architecture multi-tenant RAG
> 

---

---

## 1. Décision technologique

### Stack retenue

| Composant | Choix | Justification |
| --- | --- | --- |
| **Plateforme messagerie** | Chatwoot self-hosted (MIT) | Seule plateforme omnicanale open-source à cette échelle (~27k stars GitHub). Canaux : live chat, WhatsApp, Instagram DM, Facebook Messenger, email, Telegram, SMS via Twilio. |
| **Moteur IA (LLM)** | Qwen3-8B via Ollama | Meilleur modèle 8B en tool calling et dialogue multilingue. Mode thinking/non-thinking. 100+ langues. Compatible endpoint OpenAI (`/v1/chat/completions`). |
| **Embeddings** | nomic-embed-text via Ollama | 768 dimensions, léger, compatible pgvector. Exposé via le même endpoint Ollama. |
| **Vector store** | pgvector (dans PostgreSQL Chatwoot) | Zéro service supplémentaire. Intégré nativement dans Chatwoot pour Captain AI. |
| **Licence Chatwoot** | Premium Support self-hosted (19 $/agent/mois) | Minimum requis pour activer Captain AI. Les "agents" = uniquement l'équipe interne Sweb, pas les pros. |

### Alternatives écartées

| Option | Raison d'exclusion |
| --- | --- |
| **Kimi K2** (Moonshot AI) | 1T de paramètres MoE — nécessite **247 Go RAM+VRAM minimum**. À 1-2 tokens/s sur un GPU 24 Go, temps de réponse de 10-30s par message = inutilisable en live chat. Pas de version plus petite disponible. Coût VPS : 500-2000+ $/mois. |
| **Llama 3.1 8B** | Solide et stable, mais Qwen3-8B le surpasse en tool calling (essentiel pour les Custom Tools de Captain AI) et en support multilingue. |
| **Mistral 7B** | Excellent en français, mais moins bon que Qwen3 en tool calling. Option de fallback si le français de Qwen3 pose problème en production. |
| **Phi-4-mini** (3.8B) | Ultra léger mais trop limité en capacités conversationnelles pour du support client. |
| **Chatwoot Cloud** | 19 $/agent/mois **par professionnel** = coût prohibitif à l'échelle (200 pros = 3 800 $/mois). |
| **Intercom / Zendesk** | Propriétaires, cloud-only, 39-55 $/siège. Aucune option self-hosted. |

---

## 2. Architecture multi-tenant RAG

### Principe

Une seule instance Chatwoot + PostgreSQL/pgvector. **La séparation des données est logique, pas physique** : chaque professionnel a sa propre collection d'embeddings identifiée par un `tenant_id` sur chaque vecteur.

### Schéma d'architecture

```mermaid
flowchart TB
    subgraph Clients["Côté Client"]
        C1["Client A via WhatsApp"]
        C2["Client B via Live Chat"]
        C3["Client C via Instagram DM"]
    end

    subgraph CW["Chatwoot Self-Hosted"]
        INBOX1["Inbox Pro 1"]
        INBOX2["Inbox Pro 2"]
        INBOXS["Inbox Sweb Global"]
        ROUTER["Router Multi-Tenant"]
    end

    subgraph AI["Infra IA (VPS GPU)"]
        OLLAMA["Ollama"]
        QWEN["Qwen3-8B"]
        EMBED["nomic-embed-text"]
    end

    subgraph DB["PostgreSQL + pgvector"]
        RAG1["RAG Pro 1<br>services, FAQ, arrhes"]
        RAG2["RAG Pro 2<br>services, FAQ, arrhes"]
        RAGS["RAG Sweb<br>FAQ plateforme, pricing"]
    end

    C1 --> INBOX1
    C2 --> INBOX2
    C3 --> INBOXS
    INBOX1 --> ROUTER
    INBOX2 --> ROUTER
    INBOXS --> ROUTER
    ROUTER --> OLLAMA
    OLLAMA --> QWEN
    OLLAMA --> EMBED
    ROUTER --> RAG1
    ROUTER --> RAG2
    ROUTER --> RAGS
```

### Flux d'une requête client

1. Le client envoie un message via n'importe quel canal (WhatsApp, Instagram, live chat, email)
2. Chatwoot reçoit le message dans l'**inbox du professionnel** concerné
3. Le **Router multi-tenant** identifie le `tenant_id` (= le pro) via l'inbox
4. **Recherche vectorielle** pgvector dans la collection du pro (~5-15 ms)
5. Le contexte récupéré + le message sont envoyés à **Qwen3-8B** via Ollama
6. Qwen3 génère la réponse (~3-6 secondes)
7. La réponse est renvoyée au client via le canal d'origine

### Contenu du RAG par professionnel

Chaque pro a sa propre base de connaissances alimentée automatiquement depuis ses données Sweb :

| Source de données | Contenu vectorisé | Tokens estimés | Vecteurs (~200 tokens/chunk) |
| --- | --- | --- | --- |
| Services + grille tarifaire | Types de projets, prix par taille/zone, taux horaire, politique retouche | ~5 000 | ~25 |
| FAQ / Politique | Politique d'arrhes, conditions d'annulation, aftercare, hygiène | ~3 000 | ~15 |
| Bio + horaires + styles | Présentation, styles pratiqués, horaires, localisation | ~1 500 | ~8 |
| Templates de réponse | Réponses types (première prise de contact, confirmation, aftercare) | ~1 000 | ~5 |
| **Total par pro** |  | **~10 500 tokens** | **~53 vecteurs** |

### RAG Sweb Global (support plateforme)

| Source de données | Contenu vectorisé | Tokens estimés |
| --- | --- | --- |
| FAQ plateforme | Comment s'inscrire, comment réserver, comment payer, etc. | ~10 000 |
| Offres et pricing | Plans Pro/Business, fonctionnalités par plan, paliers SMS | ~5 000 |
| Guides onboarding | Configuration du profil, ajout de services, premier flash, etc. | ~8 000 |
| Troubleshooting | Problèmes courants, erreurs, procédures de debug | ~5 000 |
| **Total Sweb** |  | **~28 000 tokens → ~140 vecteurs** |

---

## 3. Estimation des coûts par palier

### Coût de stockage RAG (pgvector)

Le stockage est **essentiellement gratuit**. Un vecteur en dimension 768 = ~3 Ko. Avec `halfvec` (quantification scalaire), on divise par 2.

| Palier | Vecteurs totaux | Stockage brut | Avec halfvec | Coût disque |
| --- | --- | --- | --- | --- |
| 50 pros | ~2 790 | ~8 Mo | ~4 Mo | **~0 €** |
| 200 pros | ~10 740 | ~32 Mo | ~16 Mo | **~0 €** |
| 1 000 pros | ~53 140 | ~160 Mo | ~80 Mo | **< 1 €/mois** |
| 5 000 pros | ~265 140 | ~795 Mo | ~400 Mo | **< 2 €/mois** |

### Coût d'inférence par requête

| Étape | Temps | Coût (self-hosted) |
| --- | --- | --- |
| Recherche vectorielle pgvector | ~5-15 ms | **0 €** |
| Génération réponse Qwen3-8B (~200 tokens) | ~3-6 secondes | **0 €** |
| **Total par message** | **~3-6 secondes** | **0 €** (coût fixe VPS) |

### Coût d'ingestion par nouveau pro (one-time)

| Étape | Détail | Coût |
| --- | --- | --- |
| Extraction données Sweb | API interne → JSON | 0 € |
| Chunking + Embedding (~53 vecteurs) | nomic-embed-text via Ollama | 0 € (< 1 seconde) |
| Insertion pgvector | INSERT + indexation IVFFlat | 0 € |
| **Total par pro** |  | **0 €** (< 2 secondes de compute) |

### Coût infra total mensuel

| Composant | 50 pros | 200 pros | 1 000 pros | 5 000 pros |
| --- | --- | --- | --- | --- |
| **VPS GPU** (Qwen3-8B + Ollama + embeddings) | ~50 € | ~50 € | ~100 € (2 GPU) | ~250 € (4-5 GPU) |
| **VPS Chatwoot** (Rails + Redis + Sidekiq + PG) | ~30 € | ~30 € | ~60 € | ~120 € |
| **Licence Chatwoot** (agents internes Sweb) | ~35 € (2 agents) | ~52 € (3 agents) | ~70 € (4 agents) | ~105 € (6 agents) |
| **Stockage RAG** (pgvector) | ~0 € | ~0 € | < 1 € | < 2 € |
| **Total mensuel** | **~115 €** | **~132 €** | **~231 €** | **~477 €** |
| **Coût par pro/mois** | **2,30 €** | **0,66 €** | **0,23 €** | **0,10 €** |

<aside>
💡

**Économies d'échelle massives** : le coût par pro passe de 2,30 € à 0,10 € entre 50 et 5 000 pros. L'essentiel du coût est fixe (VPS), pas variable.

</aside>

### Comparatif vs solutions SaaS

| Solution | Modèle | 200 pros | 1 000 pros | Facteur vs Sweb |
| --- | --- | --- | --- | --- |
| **Sweb (Chatwoot + Qwen3)** | Coût fixe infra | **~132 €** | **~231 €** | **1x** |
| Chatwoot Cloud | 19 $/agent × pros | ~3 500 € | ~17 500 € | **~27x / ~76x** |
| Intercom | 39 $/siège × pros | ~7 200 € | ~36 000 € | **~55x / ~156x** |
| Zendesk | 55 $/agent × pros | ~10 150 € | ~50 750 € | **~77x / ~220x** |
| Crisp | 45 €/équipe flat | ~9 000 € | ~45 000 € | **~68x / ~195x** |

---

## 4. Scaling — Quand ajouter des GPU

Qwen3-8B sur un GPU RTX 4060/T4 (8-16 Go VRAM) gère **~5-10 requêtes simultanées** avec un temps de réponse < 6 secondes.

| Palier | Messages/jour estimés | Pic simultané estimé | GPU nécessaires | Coût GPU/mois |
| --- | --- | --- | --- | --- |
| 50 pros | ~500-1 000 | ~3-5 | 1 | ~50 € |
| 200 pros | ~2 000-4 000 | ~8-15 | 1-2 | ~50-100 € |
| 1 000 pros | ~10 000-20 000 | ~30-60 | 3-4 | ~150-200 € |
| 5 000 pros | ~50 000-100 000 | ~100-200 | 8-12 | ~400-600 € |

<aside>
⚠️

**Hypothèse** : ~10-20 messages/jour/pro en moyenne. Les tatoueurs populaires (Kevin, Julien) peuvent atteindre 50+. Le pic simultané est estimé à ~3% du volume quotidien concentré sur les heures de pointe (17h-21h).

</aside>

---

## 5. Dev initial — Couche d'orchestration multi-tenant

La seule vraie pièce de dev custom est le **routeur multi-tenant** entre Chatwoot et le RAG.

### Composants à développer

| # | Composant | Description | Effort estimé |
| --- | --- | --- | --- |
| 1 | **API d'ingestion automatique** | Quand un pro modifie ses services/FAQ/horaires dans Sweb → webhook → re-vectorisation de sa collection RAG | 2-3 jours |
| 2 | **Router inbox → tenant** | Middleware qui intercepte les conversations Chatwoot et injecte le bon contexte RAG selon l'inbox | 2-3 jours |
| 3 | **Provisioning automatique** | À l'inscription d'un pro Sweb : créer l'inbox Chatwoot + générer le widget + ingérer les données initiales | 1-2 jours |
| 4 | **Widget intégré** | Intégration du widget Chatwoot dans la page publique du pro (storefront) avec branding personnalisé | 1 jour |
| 5 | **Dashboard monitoring** | Vue Sweb admin : messages/jour par pro, temps de réponse IA, taux de résolution auto, santé GPU | 2-3 jours |
|  | **Total dev initial** |  | **8-12 jours (~2 semaines)** |

---

## 6. Phasage dans le pivot tatoueur

| Phase pivot | Messagerie IA | Justification |
| --- | --- | --- |
| **MVP (sem. 1-4)** | ❌ Pas de Chatwoot. Le formulaire de demande tattoo (`quote_request`) remplace les DM. | Le formulaire résout la frustration #1 (DM Instagram, 9/10) de manière structurée. Suffisant pour valider le PMF. |
| **V1.1 (sem. 5-8)** | ✅ Déployer Chatwoot self-hosted + Qwen3-8B. 1 widget par pro. | Valeur ajoutée massive : les pros arrêtent de jongler entre 4-5 canaux. Différenciateur vs Planity. |
| **V1.2 (sem. 9-12)** | ✅ Agent Sweb global pour support plateforme (onboarding, billing, FAQ). | Réduit le support humain côté Sweb. |

---

## 7. Monétisation de la messagerie IA

La messagerie IA peut être **intégrée comme feature premium** dans les offres Sweb :

| Plan Sweb | Messagerie IA | Détail |
| --- | --- | --- |
| **Pro** (79 €/mois) | ❌ Non incluse | Le formulaire de demande tattoo est inclus (suffisant pour démarrer). |
| **Business** (99 €/mois) | ✅ Incluse | Widget live chat + bot IA + FAQ auto. Canaux : live chat + email. |
| **Business+** (add-on) | ✅ Omnicanal complet | WhatsApp Business + Instagram DM + Facebook Messenger + SMS. +20-30 €/mois. |

### Projection de revenus vs coûts

| Scénario | Pros avec messagerie IA | Revenu messagerie/mois | Coût infra/mois | Marge |
| --- | --- | --- | --- | --- |
| Lancement (50 pros, 30% adoption) | 15 | ~300 € (surcoût plan Business) | ~115 € | **+185 € (~62%)** |
| Croissance (200 pros, 40% adoption) | 80 | ~1 600 € | ~132 € | **+1 468 € (~92%)** |
| Scale (1 000 pros, 50% adoption) | 500 | ~10 000 € | ~231 € | **+9 769 € (~98%)** |

<aside>
🚀

**Marge brute > 90% dès 200 pros.** La messagerie IA est potentiellement la feature la plus rentable de Sweb grâce au coût fixe de l'infra self-hosted.

</aside>

---

## 8. Risques et mitigations

| Risque | Impact | Probabilité | Mitigation |
| --- | --- | --- | --- |
| **Qualité des réponses Qwen3 en français** | Moyen | Faible | Tests A/B en pré-prod. Fallback vers Mistral 7B si le français est insuffisant. Le RAG compense les faiblesses du modèle. |
| **Latence sous charge** | Élevé | Moyen | Monitoring temps réel. Auto-scaling horizontal des GPU. File d'attente Sidekiq pour absorber les pics. |
| **Hallucinations du LLM** | Élevé | Moyen | RAG strict : le bot ne répond qu'à partir de la base de connaissances. Si pas de contexte pertinent → "Je transfère votre message à l'artiste". |
| **Maintenance Chatwoot (mises à jour)** | Moyen | Faible | Suivre les releases. Docker + Helm charts simplifient les upgrades. Migration ruby_llm en cours → support multi-provider natif à terme. |
| **Réglementation RGPD (données clients)** | Élevé | Faible | 100% self-hosted = souveraineté totale. Aucune donnée ne quitte l'infra Sweb. Argument commercial fort. |
| **Chatwoot deprecate le plan self-hosted Premium** | Élevé | Très faible | Licence MIT sur l'édition communautaire. Pire cas : fork du code Captain AI avant deprecation. |

---

## 9. Checklist de déploiement (V1.1, semaines 5-8)

- [ ]  **Semaine 5** — Provisionner VPS GPU (4 cœurs, 16 Go RAM, GPU T4/RTX 4060, 100 Go SSD)
- [ ]  **Semaine 5** — Déployer Chatwoot self-hosted via Docker Compose (Rails + Sidekiq + PG + Redis)
- [ ]  **Semaine 5** — Installer Ollama + télécharger Qwen3-8B + nomic-embed-text
- [ ]  **Semaine 5** — Configurer Captain AI → endpoint custom Ollama (`http://gpu-vps:11434/v1`)
- [ ]  **Semaine 6** — Développer l'API d'ingestion (webhook Sweb → chunking → pgvector)
- [ ]  **Semaine 6** — Développer le router inbox → tenant_id → collection RAG
- [ ]  **Semaine 6** — Développer le provisioning auto (inscription pro → inbox + widget + RAG)
- [ ]  **Semaine 7** — Intégrer le widget Chatwoot dans le storefront Sweb
- [ ]  **Semaine 7** — Tests de charge : simuler 50 conversations simultanées
- [ ]  **Semaine 7** — Tests qualité français : 100 questions types → évaluation des réponses
- [ ]  **Semaine 8** — Monitoring et dashboard admin
- [ ]  **Semaine 8** — Beta avec 5-10 pros tatoueurs volontaires
- [ ]  **Semaine 8** — Itérer sur les bases de connaissances selon les retours beta

---

*Document complémentaire à l'Analyse — Pivot Tatoueur*

*Généré le 17 février 2026*