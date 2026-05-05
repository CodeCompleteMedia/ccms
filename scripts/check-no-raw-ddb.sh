#!/usr/bin/env bash
# Phase 1 §1.3 — fail if any tracked source file outside dynamoSource imports
# the AWS DynamoDB SDK directly.
#
# Spec §6.3: every DDB call must go through the withTenant wrapper inside
# packages/core/src/sources/dynamo.ts. The editor API Lambda, SSR Lambda,
# and any other consumer must use createDynamoSource — never the SDK directly.
#
# This is enforced as a pre-CI check rather than a Biome rule because Biome
# 1.9 lacks noRestrictedImports. Upgrade path: switch to a Biome rule when we
# move to 2.x.
set -euo pipefail

ALLOWED_PATHS=(
  "packages/core/src/sources/dynamo.ts"
  "packages/core/src/sources/dynamo.test.ts"
  # Test files that mock the DDB client to verify Lambda handlers go through
  # dynamoSource correctly. Production handler code does NOT import the SDK —
  # it constructs dynamoSource which internally creates the client.
  "packages/server/src/api/handler.test.ts"
)

# Build a grep -v alternation of allowed paths
allowed_re=$(IFS='|'; echo "${ALLOWED_PATHS[*]}" | sed 's/\./\\./g')

forbidden_re='@aws-sdk/(client-dynamodb|lib-dynamodb)'

# Get list of tracked .ts/.tsx/.mts/.js/.mjs files, excluding allowed and dist.
candidates=$(git ls-files \
  | grep -E '\.(ts|tsx|mts|js|mjs)$' \
  | grep -Ev "^($allowed_re)$" \
  | grep -Ev '(^|/)(dist|node_modules|\.sst)/' \
  || true)

if [[ -z "$candidates" ]]; then
  echo "check-no-raw-ddb: no candidate files (clean)"
  exit 0
fi

violations=$(echo "$candidates" | xargs grep -l -E "$forbidden_re" 2>/dev/null || true)

if [[ -n "$violations" ]]; then
  echo "ERROR: Direct AWS DynamoDB SDK imports found outside dynamoSource:" >&2
  echo "$violations" | sed 's/^/  - /' >&2
  echo "" >&2
  echo "All DDB access must go through @ccms/core/sources/dynamo (spec §6.3)." >&2
  echo "If you genuinely need raw SDK access (e.g., in the editor API Lambda)," >&2
  echo "add the file path to ALLOWED_PATHS in scripts/check-no-raw-ddb.sh and" >&2
  echo "document why in the PR." >&2
  exit 1
fi

echo "check-no-raw-ddb: ok"
