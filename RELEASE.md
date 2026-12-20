# Team Dashboard Release Deployment

This guide covers deploying the standalone production/release Docker Compose stack using [`compose.release.yaml`](./compose.release.yaml). The existing [`docker-compose.yml`](./docker-compose.yml) remains development-only.

## Architecture

- **`db`** (`postgres:16.1-alpine3.19`): PostgreSQL database with persistent named volume `postgres_data`. Not exposed on any host port.
- **`api`** ([`Dockerfile`](./Dockerfile)): FastAPI backend built with `uv`. Runs `alembic -n devdb upgrade head` on container startup and listens internally on `api:8080`. Not exposed on any host port.
- **`web`** ([`frontend/Dockerfile`](./frontend/Dockerfile) + [`docker/nginx.conf`](./docker/nginx.conf)): Multi-stage Vite SPA build (`npm ci && npm run build`) served by `nginx:1.27-alpine`.
  - Serves the SPA with `try_files $uri $uri/ /index.html` fallback for client-side routes.
  - Proxies same-origin `/api/` requests to `http://api:8080/`, stripping the `/api/` prefix.
  - Binds **only to loopback** (`127.0.0.1:${WEB_PORT:-8080}:80`) so an external TLS-terminating reverse proxy handles HTTPS.
- **No Adminer**: Adminer is intentionally omitted from the release stack.

## Configuration & Secrets

`compose.release.yaml` requires `POSTGRES_PASSWORD` and `SECRET` to be explicitly set with no insecure defaults.

Create an environment file outside version control (for example `.env.release` — note `.env.*` is excluded by `.dockerignore`, and avoid committing it):

```bash
(umask 077
set -C
cat <<EOF > .env.release
POSTGRES_USER=teamdashboard
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=inventory
SECRET=$(openssl rand -hex 32)
ACCESS_TOKEN_LIFETIME_SECONDS=3600
WEB_PORT=8080
EOF
)
```

> **Important:** Always pass `--env-file .env.release` to `docker compose -f compose.release.yaml` so Compose does not fall back to a local development `.env` file. Never reuse development secrets (`postgres`, `SECRET`, `replace-with-a-random-secret`).

## Validate, Build, and Run

Validate the resolved Compose configuration:

```bash
docker compose -f compose.release.yaml --env-file .env.release config --quiet
```

Build and start the stack:

```bash
docker compose -f compose.release.yaml --env-file .env.release up --build -d
```

Check container health and logs:

```bash
docker compose -f compose.release.yaml --env-file .env.release ps
docker compose -f compose.release.yaml --env-file .env.release logs -f api web
```

Verify local loopback health before enabling external traffic:

```bash
curl -fsS http://127.0.0.1:8080/ >/dev/null && echo "SPA OK"
curl -fsS http://127.0.0.1:8080/api/ && echo ""
```

## Updating / Rebuilding

After backend or frontend changes (for example after `git pull`), rebuild and recreate containers:

```bash
docker compose -f compose.release.yaml --env-file .env.release up --build -d
```

## Stopping & Data Persistence

Stop containers while keeping the `postgres_data` volume intact:

```bash
docker compose -f compose.release.yaml --env-file .env.release down
```

> **Warning:** Running `down -v` permanently deletes the `postgres_data` volume and all database data.

### Database Backup

```bash
docker compose -f compose.release.yaml --env-file .env.release exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup_$(date +%Y%m%d_%H%M%S).sql
```

## TLS Reverse Proxy Setup

Expose `127.0.0.1:8080` (or your chosen `WEB_PORT`) behind a host TLS reverse proxy. `docker/nginx.conf` preserves incoming `X-Forwarded-Proto` and `X-Forwarded-Host` headers.

### Caddy Example

```caddyfile
dashboard.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

### Nginx Example

```nginx
server {
    listen 443 ssl http2;
    server_name dashboard.example.com;

    # ssl_certificate /etc/letsencrypt/live/dashboard.example.com/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/dashboard.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $http_host;
    }
}
```
