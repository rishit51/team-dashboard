#!/usr/bin/env bash
set -euo pipefail
umask 077
repo=/home/rishit007grey/team-dashboard
envfile="$repo/.env.release"
base=/var/lib/dashboard-release
state="$base/deployed"
exec 9>/run/dashboard-deploy.lock
flock -n 9 || exit 0
test -s "$envfile"
export GIT_SSH_COMMAND='ssh -i /root/.ssh/dashboard -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes'
# Independent release cache leaves the VM checkout untouched.

cd "$base"
if [[ ! -d releases.git ]]; then git init --bare -q releases.git; fi
git --git-dir=releases.git fetch -q --depth=1 --no-tags git@github.com:rishit51/team-dashboard.git refs/heads/dashboard-release
revision=$(git --git-dir=releases.git rev-parse FETCH_HEAD)
git --git-dir=releases.git update-ref refs/heads/release "$revision"
if [[ -f "$state" && $(cat "$state") == "$revision" ]]; then exit 0; fi
db=$(docker ps -q --filter label=com.docker.compose.project=team-dashboard-release --filter label=com.docker.compose.service=db)
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$db")
[[ $volume == team-dashboard-release_postgres_data ]] || { echo "Unexpected database mount, aborting"; exit 1; }
mkdir -p "$revision"
git --git-dir=releases.git archive "$revision" -- . ":(exclude).env" | tar -xp -C "$revision"
cd "$revision"
export WEB_BIND=0.0.0.0 WEB_PORT=80
compose=(docker compose -p team-dashboard-release -f compose.release.yaml --env-file "$envfile")
"${compose[@]}" config --quiet
"${compose[@]}" build api
"${compose[@]}" build web
if [[ ! -s "$base/before-$revision.dump" ]]; then
    docker exec "$db" sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$base/backup.tmp"
    docker exec -i "$db" pg_restore --list < "$base/backup.tmp" >/dev/null
    mv "$base/backup.tmp" "$base/before-$revision.dump"
fi
# Leave the existing database container running.
"${compose[@]}" up --no-deps -d --wait --wait-timeout 240 api
"${compose[@]}" up --no-deps -d --force-recreate --wait --wait-timeout 90 web
curl -fsS --max-time 10 http://127.0.0.1/ >/dev/null
curl -fsS --max-time 10 http://127.0.0.1/api/ >/dev/null
echo "$revision" > "$state"
echo "Deployed $revision"
