#!/usr/bin/env bash
# Smoke test against a running instance: checks that the API is up and its main rules answer as expected.
# Usage: ./scripts/smoke-test.sh            (default http://127.0.0.1:8080)
#        BASE_URL=http://host:port ./scripts/smoke-test.sh
# Needs only bash and curl. Exit code 0 = all checks passed, 1 = at least one failed.
# Note: it creates one approved-then-revoked request by alice, so the data file gains a few rows.

set -u
BASE="${BASE_URL:-http://127.0.0.1:8080}/api"
PASSWORD="demo-password"
FAILED=0
BODY=""

# call <user|-> <expected status> <description> <curl args...>
call() {
  local user=$1 expected=$2 label=$3; shift 3
  local auth=(); [ "$user" != "-" ] && auth=(-u "$user:$PASSWORD")
  local out code
  out=$(curl -s --max-time 10 -w '\n%{http_code}' ${auth[@]+"${auth[@]}"} "$@") || { echo "FAIL  $label (no response: is the app running on $BASE?)"; FAILED=1; return; }
  code="${out##*$'\n'}"; BODY="${out%$'\n'*}"
  if [ "$code" = "$expected" ]; then echo "PASS  $label ($code)"; else echo "FAIL  $label: expected $expected, got $code"; echo "      $BODY"; FAILED=1; fi
}

json_id() { printf '%s' "$BODY" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2; }

KEY=$(uuidgen 2>/dev/null || cat /proc/sys/kernel/random/uuid)
NEW='{"requesterId":"alice","targetSystem":"payments-ledger","roleRequested":"READ_ONLY","justification":"smoke test"}'

call -     401 "no login is rejected"                $BASE/access-requests
call alice 200 "alice can list her requests"         $BASE/access-requests
call alice 201 "alice creates a request"             -X POST $BASE/access-requests -H "Idempotency-Key: $KEY" -H 'Content-Type: application/json' -d "$NEW"
ID=$(json_id)
if [ -z "$ID" ]; then echo "FAIL  could not read the new request id; stopping"; exit 1; fi
call alice 200 "same key + same body is a replay"    -X POST $BASE/access-requests -H "Idempotency-Key: $KEY" -H 'Content-Type: application/json' -d "$NEW"
call alice 422 "same key + different body is 422"    -X POST $BASE/access-requests -H "Idempotency-Key: $KEY" -H 'Content-Type: application/json' -d "${NEW/smoke test/changed}"
call alice 403 "alice (requester) cannot approve"    -X POST $BASE/access-requests/$ID/approve
call bob   200 "bob approves alice's request"        -X POST $BASE/access-requests/$ID/approve
call bob   200 "a duplicate approval is a no-op"     -X POST $BASE/access-requests/$ID/approve
call bob   403 "bob cannot read the audit log"       $BASE/audit-log
call carol 200 "carol (auditor) reads the audit log" $BASE/audit-log
call carol 200 "carol sees pending revocations"      $BASE/reconciliation/pending
call bob   200 "bob revokes; downstream confirms"    -X POST $BASE/access-requests/$ID/revoke

echo
if [ "$FAILED" = 0 ]; then echo "All checks passed."; else echo "Some checks FAILED."; fi
exit $FAILED
