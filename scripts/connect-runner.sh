#!/usr/bin/env bash
# Points the Hourglass connector at the runner on this Mac (the same one Social Connect uses,
# behind the Cloudflare Tunnel at runner.jasonleitao.com) and deploys it. Run on the Mac after
# emailAndSocialConnector's scripts/mac-runner/install.sh has installed a runner with /v1/site.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE="$HOME/.multi-account-connector/runner.env"
RUNNER_URL="${RUNNER_URL:-https://runner.jasonleitao.com}"

[ -f "$ENV_FILE" ] || { echo "No $ENV_FILE: install the runner first (emailAndSocialConnector/scripts/mac-runner/install.sh)."; exit 1; }
curl -fsS "$RUNNER_URL/health" >/dev/null || { echo "$RUNNER_URL isn't answering: is the runner and its tunnel running?"; exit 1; }

echo "Giving the connector the runner's address and shared secret..."
printf '%s' "$RUNNER_URL" | npx wrangler secret put RUNNER_URL
grep -E '^RUNNER_SECRET=' "$ENV_FILE" | cut -d= -f2- | tr -d '\n' | npx wrangler secret put RUNNER_SECRET

echo "Deploying..."
npx wrangler deploy
echo
echo "Done. Open https://hourglass.jasonleitao.com and click \"Sign in to Hourglass\"."
