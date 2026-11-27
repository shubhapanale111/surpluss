#!/usr/bin/env bash
# =============================================================================
# demo.sh — Surpluss Webhook Processor Demonstration Script
#
# Usage (against running docker compose stack):
#   chmod +x scripts/demo.sh
#   ./scripts/demo.sh
#
# Prerequisite: docker compose up -d (all services healthy)
# =============================================================================

set -euo pipefail

API="http://localhost:3000"
SLEEP_SHORT=1
SLEEP_LONG=5

GREEN="\033[0;32m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
CYAN="\033[0;36m"
RESET="\033[0m"

section() { echo -e "\n${CYAN}=== $1 ===${RESET}"; }
ok()      { echo -e "${GREEN}✓ $1${RESET}"; }
info()    { echo -e "${YELLOW}  $1${RESET}"; }

check_api() {
  if ! curl -sf "$API/health" > /dev/null 2>&1; then
    echo -e "${RED}ERROR: API not reachable at $API. Run 'docker compose up' first.${RESET}"
    exit 1
  fi
}

post_event() {
  local event_id="$1" type="$2" order_id="$3" customer_id="$4" simulate="${5:-}"
  local data="{\"orderId\":\"$order_id\",\"customerId\":\"$customer_id\""
  [[ -n "$simulate" ]] && data="$data,\"simulate\":\"$simulate\""
  data="$data}"
  curl -sf -X POST "$API/webhooks" \
    -H "Content-Type: application/json" \
    -d "{\"eventId\":\"$event_id\",\"type\":\"$type\",\"data\":$data}"
}

get_event() {
  curl -sf "$API/operations/events/$1"
}

count_processed_orders() {
  # Requires psql available or uses docker exec
  docker exec surpluss-webhook-processor-postgres-1 \
    psql -U surpluss -d surpluss -t -c \
    "SELECT COUNT(*) FROM processed_orders WHERE event_id = '$1';" 2>/dev/null | tr -d ' '
}

# =============================================================================

check_api

# ─── SCENARIO 1: Duplicate events ───────────────────────────────────────────
section "SCENARIO 1 — Duplicate events (concurrent)"
EVT_DUP="evt-dup-$(date +%s)"

info "Sending the same eventId 5 times concurrently..."
for i in 1 2 3 4 5; do
  post_event "$EVT_DUP" "order.created" "ORD-DUP" "CUS-1" "ok" &
done
wait
sleep "$SLEEP_LONG"

info "Checking processed_orders count for $EVT_DUP..."
CNT=$(count_processed_orders "$EVT_DUP" || echo "?")
ok "processed_orders rows for $EVT_DUP: $CNT (expected: 1)"
get_event "$EVT_DUP" | python3 -m json.tool 2>/dev/null || true

# ─── SCENARIO 2: Temporary failure ─────────────────────────────────────────
section "SCENARIO 2 — Temporary failure (fail_then_succeed:2)"
EVT_TRANS="evt-transient-$(date +%s)"

info "Sending event with simulate=fail_then_succeed:2 ..."
post_event "$EVT_TRANS" "order.created" "ORD-TRANS" "CUS-2" "fail_then_succeed:2"
sleep $((SLEEP_LONG * 3))

info "Event should be COMPLETED after 3 attempts..."
get_event "$EVT_TRANS" | python3 -m json.tool 2>/dev/null || true
CNT=$(count_processed_orders "$EVT_TRANS" || echo "?")
ok "processed_orders rows for $EVT_TRANS: $CNT (expected: 1)"

# ─── SCENARIO 3: Permanent failure ─────────────────────────────────────────
section "SCENARIO 3 — Permanent failure (always_fail)"
EVT_FAIL="evt-fail-$(date +%s)"

info "Sending event with simulate=always_fail ..."
post_event "$EVT_FAIL" "order.created" "ORD-FAIL" "CUS-3" "always_fail"
info "Waiting for all 5 attempts to exhaust (backoff + retries)..."
sleep 30

info "Event should be FAILED with 5 attempts..."
get_event "$EVT_FAIL" | python3 -m json.tool 2>/dev/null || true
CNT=$(count_processed_orders "$EVT_FAIL" || echo "?")
ok "processed_orders rows for $EVT_FAIL: $CNT (expected: 0)"

# ─── SCENARIO 4: Parallel processing (slow events) ─────────────────────────
section "SCENARIO 4 — Parallel processing (slow events)"
info "Sending 4 slow events (slow:8) — both workers pick them up concurrently..."
for i in 1 2 3 4; do
  EVT="evt-slow-$i-$(date +%s)"
  post_event "$EVT" "order.created" "ORD-SLOW-$i" "CUS-$i" "slow:8"
  info "  Sent $EVT"
done
info "Watch logs: docker compose logs -f worker-1 worker-2"
info "You should see worker-1 and worker-2 processing different events simultaneously."
sleep 15

# ─── SCENARIO 5: Worker crash recovery ────────────────────────────────────
section "SCENARIO 5 — Worker crash recovery"
EVT_CRASH="evt-crash-$(date +%s)"
info "Sending slow:60 event (takes 60s) — will kill the claiming worker..."
post_event "$EVT_CRASH" "order.created" "ORD-CRASH" "CUS-5" "slow:60"
sleep 3
info "Killing worker-1 (simulates docker kill)..."
docker kill surpluss-webhook-processor-worker-1-1 2>/dev/null || \
  docker kill webhook-worker-1-1 2>/dev/null || \
  info "Could not find worker-1 container — check container name with 'docker ps'"
info "Waiting for lease to expire and worker-2 to recover event (up to 35s)..."
sleep 35
info "Restarting worker-1..."
docker start surpluss-webhook-processor-worker-1-1 2>/dev/null || true
info "Event status after recovery:"
get_event "$EVT_CRASH" | python3 -m json.tool 2>/dev/null || true

# ─── SCENARIO 6: Burst (stretch) ──────────────────────────────────────────
section "SCENARIO 6 — Burst (500 events)"
info "Sending 500 events in background..."
for i in $(seq 1 500); do
  post_event "evt-burst-$i-$(date +%s)" "order.created" "ORD-BURST-$i" "CUS-$i" "ok" > /dev/null &
done
wait
ok "All 500 event POST requests dispatched."
info "Monitor progress: curl -s $API/operations/events?limit=10 | python3 -m json.tool"

section "DEMO COMPLETE"
ok "Review event states at: $API/operations/events"
ok "Integration tests: cd backend && npm run test:e2e (requires running DB)"
