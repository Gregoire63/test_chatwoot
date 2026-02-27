#!/usr/bin/env bash
###############################################################################
# SWEB — Stack health check
# Usage : ./scripts/test-stack.sh
###############################################################################

set -uo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; BOLD='\033[1m'; NC='\033[0m'
ok()   { echo -e "  ${GREEN}✓${NC} $1"; PASS=$((PASS+1)); }
fail() { echo -e "  ${RED}✗${NC} $1"; FAIL=$((FAIL+1)); }
warn() { echo -e "  ${YELLOW}⚠${NC} $1"; }

PASS=0; FAIL=0

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT/docker"

echo -e "\n${BOLD}${CYAN}═══ Sweb Stack — Health Check ═══${NC}\n"

# ── Docker containers ──
echo -e "${BOLD}Docker containers:${NC}"
for svc in sweb-chatwoot sweb-sidekiq sweb-postgres sweb-redis sweb-ollama; do
    if docker ps --format '{{.Names}}' | grep -q "^${svc}$"; then
        ok "$svc -> running"
    else
        fail "$svc -> not running"
    fi
done

# ── PostgreSQL ──
echo -e "\n${BOLD}PostgreSQL + pgvector:${NC}"
if docker compose exec -T postgres pg_isready -U postgres -d chatwoot &>/dev/null; then
    ok "PostgreSQL accepting connections"
else
    fail "PostgreSQL not responding"
fi

PGVECTOR=$(docker compose exec -T postgres psql -U postgres -d chatwoot -tAc "SELECT count(*) FROM pg_extension WHERE extname='vector';" 2>/dev/null || echo "0")
if [ "$PGVECTOR" = "1" ]; then
    ok "pgvector extension active"
else
    fail "pgvector extension not found"
fi

# ── Redis ──
echo -e "\n${BOLD}Redis:${NC}"
REDIS_PASS=$(grep "^REDIS_PASSWORD=" .env 2>/dev/null | cut -d= -f2)
if docker compose exec -T redis redis-cli -a "$REDIS_PASS" ping 2>/dev/null | grep -q PONG; then
    ok "Redis PONG"
else
    fail "Redis not responding"
fi

# ── Chatwoot ──
echo -e "\n${BOLD}Chatwoot:${NC}"
HTTP=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/auth/sign_in 2>/dev/null || echo "000")
if [ "$HTTP" = "200" ] || [ "$HTTP" = "302" ]; then
    ok "Dashboard accessible (HTTP $HTTP)"
else
    fail "Dashboard inaccessible (HTTP $HTTP)"
fi

HTTP_API=$(curl -sf -o /dev/null -w "%{http_code}" http://localhost:3000/api 2>/dev/null || echo "000")
if [ "$HTTP_API" != "000" ]; then
    ok "API accessible (HTTP $HTTP_API)"
else
    fail "API inaccessible"
fi

# ── Ollama ──
echo -e "\n${BOLD}Ollama:${NC}"
if curl -sf http://localhost:11434/api/tags > /dev/null 2>&1; then
    ok "Ollama API accessible"
else
    fail "Ollama API inaccessible"
fi

MODELS=$(curl -sf http://localhost:11434/api/tags 2>/dev/null)
if echo "$MODELS" | grep -q "qwen3:8b"; then
    ok "Model qwen3:8b installed"
else
    fail "Model qwen3:8b not found"
fi
if echo "$MODELS" | grep -q "nomic-embed-text"; then
    ok "Model nomic-embed-text installed"
else
    fail "Model nomic-embed-text not found"
fi

# ── OpenAI-compatible endpoints ──
echo -e "\n${BOLD}OpenAI-compatible API:${NC}"
CHAT=$(curl -sf --max-time 30 http://localhost:11434/v1/chat/completions \
    -H "Content-Type: application/json" \
    -d '{"model":"qwen3:8b","messages":[{"role":"user","content":"Say OK"}],"max_tokens":5}' 2>/dev/null || echo "")
if echo "$CHAT" | grep -q "choices"; then
    ok "/v1/chat/completions -> works"
else
    warn "/v1/chat/completions -> no response (model may be loading)"
fi

EMBED=$(curl -sf --max-time 10 http://localhost:11434/v1/embeddings \
    -H "Content-Type: application/json" \
    -d '{"model":"nomic-embed-text","input":"test"}' 2>/dev/null || echo "")
if echo "$EMBED" | grep -q "embedding"; then
    ok "/v1/embeddings -> works"
else
    warn "/v1/embeddings -> no response"
fi

# ── Docker network ──
echo -e "\n${BOLD}Docker network (Chatwoot -> Ollama):${NC}"
# Chatwoot image may not have curl, try wget first then curl
INTERNAL=$(docker compose exec -T rails wget -q -O /dev/null --spider http://sweb-ollama:11434/api/tags 2>&1 && echo "200" || \
           docker compose exec -T rails curl -sf -o /dev/null -w "%{http_code}" http://sweb-ollama:11434/api/tags 2>/dev/null || echo "000")
if [ "$INTERNAL" = "200" ]; then
    ok "Chatwoot can reach Ollama via Docker network"
else
    # Try via ping as fallback (just check DNS resolution)
    if docker compose exec -T rails ruby -e "require 'socket'; TCPSocket.new('sweb-ollama', 11434).close; puts 'OK'" 2>/dev/null | grep -q OK; then
        ok "Chatwoot can reach Ollama via Docker network (Ruby socket)"
    else
        fail "Chatwoot CANNOT reach Ollama (check Docker network)"
    fi
fi

# ── Orchestrator ──
echo -e "\n${BOLD}Orchestrator:${NC}"
ORCH=$(curl -sf -o /dev/null -w "%{http_code}" http://localhost:3100/api/health 2>/dev/null || echo "000")
if [ "$ORCH" = "200" ] || [ "$ORCH" = "503" ]; then
    ok "Orchestrator accessible (HTTP $ORCH)"
else
    warn "Orchestrator not running (start with: cd orchestrator && npm run dev)"
fi

# ── Summary ──
TOTAL=$((PASS+FAIL))
echo -e "\n${BOLD}${CYAN}═══ Result: ${GREEN}${PASS}/${TOTAL} OK${NC}${FAIL:+${RED} · ${FAIL} error(s)${NC}} ${BOLD}${CYAN}═══${NC}\n"

if [ "$FAIL" -gt 0 ]; then
    echo -e "${YELLOW}Check docker logs for failing services: docker compose logs <service>${NC}\n"
    exit 1
fi
