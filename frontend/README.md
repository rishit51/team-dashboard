# Team Dashboard Frontend

React, TypeScript, and Vite frontend for the Team Dashboard FastAPI backend.

## Setup

1. Install dependencies:
   ```bash
   cd frontend
   npm install
   ```

2. Configure API connection (optional):
   Copy `.env.example` to `.env` if you need a custom API URL or proxy target:
   ```env
   VITE_API_BASE_URL=/api
   VITE_API_PROXY_TARGET=http://127.0.0.1:8080
   ```
   By default, requests go to `/api` and the Vite dev/preview proxy forwards `/api/*` to `http://127.0.0.1:8080/*`.

3. Start the development server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Checks

- Typecheck: `npm run typecheck`
- Interaction & API tests: `npm test`
- Production build: `npm run build`

## Backend Limitations Observed

- **No `/me` or user profile endpoint**: `/auth/login` returns `{ access_token, token_type }` (an opaque DB-backed token) without user ID or name. User ID, display name, and project role are resolved from `GET /projects/{project_id}/members` once a project is opened (and from the `POST /auth/register` response on signup).
- **Task listing has no `total` count and no `assignee_id` or text search query parameter**: `GET /projects/{project_id}/tasks` supports `status`, `priority`, `sprint_id`, `limit` (max 100), and `offset`. When client-side filters (search text, assignee, backlog, or overdue) or aggregate summaries are needed, the frontend fetches all pages (`limit=100` until `< 100` items are returned) before calculating totals or filtering.
- **Task activity log cap**: `GET /projects/{project_id}/tasks/{task_id}/activity` returns at most 50 entries and does not expose pagination parameters.
- **No project delete/archive, member removal, or member role-update endpoints**: Only project create/list/get/update and member add/list are supported.
- **Sprint status is date-derived**: There are no manual start/close sprint endpoints.
- **Trailing slash on sprint assignment**: `PATCH /projects/{project_id}/tasks/{task_id}/sprint/` requires the trailing slash.
- **No CORS middleware on FastAPI**: Local browser development relies on the Vite `/api` proxy (or a reverse proxy in production).
