#!/usr/bin/env bash
###############################################################################
# SWEB — Setup developpement local
#
# Ce script :
#   1. Verifie les prerequis (Docker, Docker Compose, Node.js)
#   2. Genere le .env avec des secrets aleatoires
#   3. Lance tous les containers (Chatwoot + PG + Redis + Ollama)
#   4. Initialise la base de donnees Chatwoot
#   5. Telecharge les modeles IA (Qwen3-8B + nomic-embed-text)
#   6. Installe les dependances de l'orchestrateur
#   7. Verifie que tout fonctionne
#
# Usage : chmod +x scripts/setup-dev.sh && ./scripts/setup-dev.sh
###############################################################################

set -euo pipefail

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

log()   { echo -e "${BLUE}[SWEB]${NC} $1"; }
ok()    { echo -e "${GREEN}  ✓${NC} $1"; }
warn()  { echo -e "${YELLOW}  ⚠${NC} $1"; }
err()   { echo -e "${RED}  ✗${NC} $1"; }
header(){ echo -e "\n${BOLD}${CYAN}═══════════════════════════════════════════${NC}"; echo -e "${BOLD}${CYAN}  $1${NC}"; echo -e "${BOLD}${CYAN}═══════════════════════════════════════════${NC}\n"; }

# Resolve project root
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
DOCKER_DIR="$PROJECT_ROOT/docker"

cd "$DOCKER_DIR"

# ── Step 0: Prerequisites ───────────────────────────────────
header "Step 0/7 — Prerequisites"

if ! command -v docker &> /dev/null; then
    err "Docker is not installed."
    echo "   -> Install Docker: https://docs.docker.com/get-docker/"
    exit 1
fi
ok "Docker $(docker --version | grep -oP '\d+\.\d+\.\d+' || echo 'installed')"

if ! docker compose version &> /dev/null; then
    err "Docker Compose v2 is not installed."
    exit 1
fi
ok "Docker Compose $(docker compose version --short 2>/dev/null || echo 'v2')"

if ! docker info &> /dev/null 2>&1; then
    err "Docker daemon is not running. Start Docker Desktop."
    exit 1
fi
ok "Docker daemon active"

if ! command -v node &> /dev/null; then
    warn "Node.js not found — needed for the orchestrator"
    warn "Install: https://nodejs.org/ (v20 LTS or later)"
else
    ok "Node.js $(node --version)"
fi

# Check NVIDIA GPU (optional)
GPU_AVAILABLE=false
if command -v nvidia-smi &> /dev/null; then
    if nvidia-smi &> /dev/null 2>&1; then
        GPU_NAME=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1)
        ok "NVIDIA GPU detected: ${GPU_NAME}"
        GPU_AVAILABLE=true
    fi
fi

if [ "$GPU_AVAILABLE" = false ]; then
    warn "No NVIDIA GPU detected — Ollama will run in CPU mode"
    warn "Responses will be slower (~15-30s instead of ~3-6s)"
fi

# ── Step 1: Generate .env ───────────────────────────────────
header "Step 1/7 — Environment configuration"

if [ -f .env ]; then
    warn "Existing .env file detected — keeping it"
    ok "Using existing .env"
else
    log "Generating secrets..."

    SECRET_KEY=$(openssl rand -hex 64)
    PG_PASS=$(openssl rand -hex 16)
    REDIS_PASS=$(openssl rand -hex 16)
    WEBHOOK_SECRET=$(openssl rand -hex 32)

    cp .env.example .env
    sed -i "s|changeme_openssl_rand_hex_64|${SECRET_KEY}|g" .env
    sed -i "s|changeme_pg_password|${PG_PASS}|g" .env
    sed -i "s|changeme_redis_password|${REDIS_PASS}|g" .env
    sed -i "s|changeme_webhook_secret|${WEBHOOK_SECRET}|g" .env

    ok ".env generated with random secrets"
fi

# ── Step 2: Pull Docker images ──────────────────────────────
header "Step 2/7 — Pulling Docker images"

docker compose pull
ok "All images pulled"

# ── Step 3: Start infrastructure services ────────────────────
header "Step 3/7 — Starting infrastructure"

log "Starting PostgreSQL + Redis..."
docker compose up -d postgres redis

log "Waiting for PostgreSQL..."
for i in {1..30}; do
    if docker compose exec -T postgres pg_isready -U postgres -d chatwoot &> /dev/null; then
        ok "PostgreSQL ready"
        break
    fi
    if [ $i -eq 30 ]; then
        err "PostgreSQL failed to start"
        exit 1
    fi
    sleep 2
done

log "Waiting for Redis..."
REDIS_PASS_VAL=$(grep "^REDIS_PASSWORD=" .env | cut -d= -f2)
for i in {1..15}; do
    if docker compose exec -T redis redis-cli -a "$REDIS_PASS_VAL" ping 2>/dev/null | grep -q PONG; then
        ok "Redis ready"
        break
    fi
    sleep 2
done

log "Starting Chatwoot (Rails + Sidekiq)..."
docker compose up -d rails sidekiq
ok "Chatwoot started"

log "Starting Ollama..."
docker compose up -d ollama
ok "Ollama started"

# ── Step 4: Initialize Chatwoot database ─────────────────────
header "Step 4/7 — Database initialization"

log "Waiting for Rails to be ready..."
sleep 15

log "Running Chatwoot database preparation..."
docker compose exec -T rails bundle exec rails db:chatwoot_prepare 2>&1 || {
    warn "Database may already be initialized — continuing"
}
ok "Database initialized"

# ── Step 5: Download AI models ───────────────────────────────
header "Step 5/7 — Downloading AI models"

log "Waiting for Ollama API..."
for i in {1..30}; do
    if curl -sf http://localhost:11434/api/tags > /dev/null 2>&1; then
        ok "Ollama API ready"
        break
    fi
    if [ $i -eq 30 ]; then
        err "Ollama did not start"
        exit 1
    fi
    sleep 2
done

log "Downloading Qwen3-8B (~4.9 GB)..."
docker compose exec -T ollama ollama pull qwen3:8b
ok "Qwen3-8B installed"

log "Downloading nomic-embed-text (~274 MB)..."
docker compose exec -T ollama ollama pull nomic-embed-text
ok "nomic-embed-text installed"

# ── Step 6: Install orchestrator dependencies ────────────────
header "Step 6/7 — Orchestrator setup"

if command -v node &> /dev/null; then
    cd "$PROJECT_ROOT/orchestrator"
    log "Installing Node.js dependencies..."
    npm install
    ok "Dependencies installed"
    cd "$DOCKER_DIR"
else
    warn "Skipping orchestrator setup (Node.js not installed)"
fi

# ── Step 7: Summary ──────────────────────────────────────────
header "Step 7/7 — Setup complete!"

echo -e "${BOLD}Services running:${NC}"
echo ""
echo -e "  ${GREEN}Chatwoot${NC}       -> ${BOLD}http://localhost:3000${NC}"
echo -e "  ${GREEN}Ollama API${NC}    -> ${BOLD}http://localhost:11434${NC}"
echo -e "  ${GREEN}PostgreSQL${NC}    -> localhost:5432"
echo -e "  ${GREEN}Redis${NC}         -> localhost:6379"
echo ""
echo -e "${BOLD}AI models:${NC}"
echo -e "  qwen3:8b           (chat + tool calling)"
echo -e "  nomic-embed-text   (RAG embeddings)"
echo ""
echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BOLD}NEXT STEPS:${NC}"
echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo -e "  ${CYAN}1.${NC} Open ${BOLD}http://localhost:3000${NC} and create your admin account"
echo -e "  ${CYAN}2.${NC} Configure Captain AI in Super Admin:"
echo -e "       OpenAI API Key     : ${BOLD}ollama${NC}"
echo -e "       OpenAI Model       : ${BOLD}qwen3:8b${NC}"
echo -e "       OpenAI API Endpoint: ${BOLD}http://sweb-ollama:11434/v1${NC}"
echo -e "  ${CYAN}3.${NC} Start the orchestrator:"
echo -e "       ${BOLD}cd orchestrator && npm run dev${NC}"
echo -e "  ${CYAN}4.${NC} Run health checks:"
echo -e "       ${BOLD}./scripts/test-stack.sh${NC}"
echo ""
