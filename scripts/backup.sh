#!/usr/bin/env bash
# Exports the production D1 database to backups/room310-YYYY-MM-DD.sql. Run weekly by the
# room310-backup systemd user timer (chezmoi). Needs `wrangler login` on this machine.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
out="backups/room310-$(date +%F).sql"
/usr/bin/npx --no-install wrangler d1 export room310 --remote --output "$out"
echo "saved $out ($(wc -c < "$out") bytes)"
