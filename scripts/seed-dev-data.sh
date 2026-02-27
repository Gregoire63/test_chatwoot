#!/usr/bin/env bash
###############################################################################
# SWEB — Seed development data
# Creates test tenants with sample RAG data for local development
#
# Usage : ./scripts/seed-dev-data.sh
# Prerequisites : stack running + orchestrator running
###############################################################################

set -euo pipefail

BLUE='\033[0;34m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BOLD='\033[1m'; NC='\033[0m'
log() { echo -e "${BLUE}[SEED]${NC} $1"; }
ok()  { echo -e "${GREEN}  ✓${NC} $1"; }

ORCHESTRATOR_URL="${ORCHESTRATOR_URL:-http://localhost:3100}"

echo -e "\n${BOLD}Seeding development data...${NC}\n"

log "This script will be implemented in Phase 1"
log "It will create:"
echo "  - 2 test tenants (pro tattoo artists)"
echo "  - Sample services, FAQ, and bio data"
echo "  - RAG embeddings for each tenant"
echo ""

echo -e "${YELLOW}Waiting for Phase 1 implementation of the provisioning API.${NC}\n"
