#!/usr/bin/env bash
set -euo pipefail
cd /opt/dashboard-code
export GIT_SSH_COMMAND='ssh -i /root/.ssh/dashboard -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes'
git fetch -q origin refs/heads/dashboard-release
revision=$(git rev-parse FETCH_HEAD)
state=/opt/dashboard-deployed
if [[ -f "$state" && $(cat "$state") == "$revision" ]]; then exit 0; fi
git checkout --quiet --detach "$revision"
# Keep the existing production database volume and host-only credentials.
compose=(docker compose -p team-dashboard-release -f compose.release.yaml --env-file /etc/dashboard.env)
"${compose[@]}" config --quiet
"${compose[@]}" build api
"${compose[@]}" build web
"${compose[@]}" up -d --wait --wait-timeout 240 db api
# Reload the bind-mounted Nginx config even if only that file changed.
"${compose[@]}" up -d --no-deps --force-recreate --wait --wait-timeout 90 web
curl -fsS --max-time 10 http://127.0.0.1/ >/dev/null
curl -fsS --max-time 10 http://127.0.0.1/api/ >/dev/null
echo "$revision" > "$state"
echo "Deployed $revision"
