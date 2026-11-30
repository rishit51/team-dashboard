# Team Dashboard & Agile Management Platform

A comprehensive full-stack Agile task and project management dashboard. Built with a **FastAPI** asynchronous backend (PostgreSQL + SQLAlchemy 2.0 asyncpg) and a **React (Vite)** frontend, supporting multi-tenant project spaces, role-based access control (RBAC), sprint planning, Kanban & task workflows, audit trails, and member assignment.

---

## 🚀 Features

- **Authentication & RBAC**:
  - Secure registration, login, and token revocation via opaque database-backed bearer tokens.
  - Granular project-level Role-Based Access Control: `MANAGER` and `TEAM_MEMBER`.
- **Project Management**:
  - Multi-tenant project workspace management.
  - Project creation (creator automatically becomes `MANAGER`).
  - Project listing and project metadata updates (`PATCH /projects/{project_id}` for managers).
- **Team & Membership**:
  - Invite members to projects by email with designated roles (`MANAGER` or `TEAM_MEMBER`).
  - View member list with user names and roles.
- **Sprint Planning**:
  - Full CRUD lifecycle for project sprints.
  - Date interval integrity checking (`start_date < end_date`, paired date validation).
  - Status classification (`upcoming`, `active`, `completed`), sorting, and pagination.
- **Task Management**:
  - Complete task tracking with statuses (`TODO`, `IN_PROGRESS`, `IN_REVIEW`, `BLOCKED`, `DONE`, `CANCELLED`) and priorities (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
  - Automatic timestamping (`completed_at`) when tasks transition to `DONE`.
  - Sprint assignment and personal assignment restricted to verified project members.
  - Soft deletion retaining full audit history.
- **Audit Logging & Activity Trails**:
  - Transactional logging (`CREATED`, `MODIFIED`, `ASSIGNED`, `DELETED`) with field-level JSON diffs.
  - View activity log per task with actor name attribution.
- **Interactive Frontend**:
  - Responsive modern UI built with React, Vite, and custom CSS.
  - Kanban board and task list views, interactive task drawers, sprint boards, and rich task detail pages.

---

## 🛠️ Tech Stack

### Backend
- **Framework**: FastAPI (Async ASGI)
- **Database & ORM**: PostgreSQL 16, SQLAlchemy 2.0 (Asyncpg)
- **Authentication**: `fastapi-users` with `DatabaseStrategy`
- **Validation**: Pydantic v2
- **Database Migrations**: Alembic
- **Error Handling**: Centralized domain exceptions mapped to clean HTTP responses

### Frontend
- **Framework**: React 18
- **Build Tool**: Vite
- **Styling**: Modern Vanilla CSS (Glassmorphism, CSS variables, dark/clean theme)

---

## 📁 Project Structure

```
├── app/                          # FastAPI Backend Application
│   ├── config/auth/              # Authentication backend & user manager configuration
│   ├── core/                     # Central domain exceptions & global error handlers
│   ├── db/                       # SQLAlchemy models & async database connection
│   ├── dependencies/             # Fastapi dependencies (RBAC membership checks)
│   ├── routes/                   # API routers (auth, projects, members, sprints, tasks, activity)
│   ├── schemas/                  # Pydantic v2 schemas / DTOs
│   └── services/                 # Business logic and database operations
├── frontend/                     # React + Vite Frontend Application
│   ├── src/
│   │   ├── components/           # KanbanBoard, TaskListView, TaskDrawer, TaskDetailPage, etc.
│   │   ├── api.js                # Centralized frontend API client
│   │   ├── App.jsx               # Main React dashboard application
│   │   └── App.css               # Design system & component styles
│   └── package.json
├── migrations/                   # Alembic database migrations
├── scripts/                      # Database seed and initialization scripts
├── tests/                        # Pytest suite
├── Dockerfile                    # Python API image
├── docker-compose.yml            # API, PostgreSQL & Adminer development stack
├── alembic.ini                   # Alembic configuration
└── README.md
```

---

## 🚦 Getting Started

### Prerequisites
- Python 3.14+ (only for running the backend outside Docker)
- Node.js 18+ and npm
- Docker and Docker Compose

### 1. Start the Docker Stack
Copy `.env.example` to `.env` and adjust the settings, then build and start the
API, PostgreSQL, and Adminer:
```bash
docker compose up --build -d
```
- API: `http://localhost:8080`
- API docs: `http://localhost:8080/docs`
- PostgreSQL will be available on `localhost:8050`
- Adminer (Database GUI): `http://localhost:8081` (server: `dev-db`)

The API waits for PostgreSQL to become healthy and applies Alembic migrations
before starting. Inside Docker it connects to `dev-db:5432`; the host's
`DEV_DATABASE` override is deliberately not passed to the container. Secrets
are supplied at runtime, and `.env` is excluded from the image build context.

View API logs with `docker compose logs -f api`. Stop the stack with
`docker compose down`.

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in the root directory and adjust its values:
```env
POSTGRES_USER=admin
POSTGRES_PASSWORD=admin
POSTGRES_DB=inventory
POSTGRES_PORT=8050
POSTGRES_HOST=localhost
SECRET=replace-with-a-random-secret
ACCESS_TOKEN_LIFETIME_SECONDS=3600
```

`app/config/settings.py` loads and validates configuration. Environment variables
override `.env`; omitted values use the settings defaults. An optional
`DEV_DATABASE` URL overrides the `POSTGRES_*` connection fields for both the app
and development migrations. `TEST_DATABASE` is required only for database
integration tests and test migrations. Passwords containing URL-reserved
characters work directly in `POSTGRES_PASSWORD`; encode them when using a URL.

### 3. Backend Setup Outside Docker (Optional)
When running the API locally, start only the database and Adminer to leave
port `8080` free:

```bash
docker compose up -d dev-db adminer
```

Create a virtual environment and install dependencies:
```bash
python -m venv .venv
source .venv/bin/activate
pip install -r req.txt
```

Run database migrations:
```bash
alembic -n devdb upgrade head
```

Run the backend development server:
```bash
uvicorn app.main:app --reload --port 8080
```
- Interactive API Docs (Swagger UI): `http://localhost:8080/docs`
- ReDoc: `http://localhost:8080/redoc`

### 4. Frontend Setup
In a new terminal:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000` (or the Vite dev URL provided in the terminal) in your browser.

---

## 🔌 API Endpoints Overview

| Method | Endpoint | Auth / Permission | Description |
|---|---|---|---|
| `GET` | `/` | Public | Health check / API welcome |
| `POST` | `/auth/register` | Public | Register a new user (`name`, `email`, `password`) |
| `POST` | `/auth/login` | Public | Authenticate and obtain bearer token |
| `POST` | `/auth/logout` | Authenticated User | Revoke active access token |
| `POST` | `/projects` | Authenticated User | Create project (creator is made `MANAGER`) |
| `GET` | `/projects` | Authenticated User | List projects where user is a member |
| `GET` | `/projects/{project_id}` | Any Member | Retrieve project details |
| `PATCH` | `/projects/{project_id}` | Project `MANAGER` | Update project details (`name`, `description`) |
| `GET` | `/projects/{project_id}/members` | Any Member | List project members with roles & names |
| `POST` | `/projects/{project_id}/members` | Project `MANAGER` | Add a member by email with assigned role |
| `GET` | `/projects/{project_id}/sprints` | Any Member | List sprints (with status filter, sorting, pagination) |
| `POST` | `/projects/{project_id}/sprints` | Project `MANAGER` | Create sprint with optional start/end dates |
| `GET` | `/projects/{project_id}/sprints/{sprint_id}` | Any Member | Get single sprint details |
| `PATCH` | `/projects/{project_id}/sprints/{sprint_id}` | Project `MANAGER` | Update sprint name and dates |
| `DELETE` | `/projects/{project_id}/sprints/{sprint_id}` | Project `MANAGER` | Delete sprint |
| `GET` | `/projects/{project_id}/tasks` | Any Member | List tasks (filtered by `status`, `priority`, `sprint_id`) |
| `POST` | `/projects/{project_id}/tasks` | Any Member | Create task (creates `CREATED` audit log) |
| `GET` | `/projects/{project_id}/tasks/{task_id}` | Any Member | Get task details |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}` | Any Member | Update task details & status (auto-tracks `completed_at` & audit diff) |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}/assignee` | Project `MANAGER` | Assign or unassign task to a team member |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}/sprint/` | Project `MANAGER` | Move task to sprint (or unassign from sprint) |
| `DELETE` | `/projects/{project_id}/tasks/{task_id}` | Project `MANAGER` | Soft-delete a task (creates `DELETED` audit log) |
| `GET` | `/projects/{project_id}/tasks/{task_id}/activity` | Any Member | Retrieve task audit log history with actor names |

---

## 🧪 Testing

Run backend tests using `pytest`:
```bash
uv run --extra test pytest tests/unit tests/integration
```

The integration suite uses a disposable PostgreSQL container and real API
authentication. It applies migrations to that container and rolls back each
test's data; it does not use the databases configured in `.env`. Docker must be
running for these tests. The original `tests/models` suite uses its separate
legacy Docker fixture.

Task creation and updates reject blank titles, null required fields, and story
points outside the integer range `0..32767`. Omitted PATCH fields are preserved;
nullable fields can be cleared explicitly. Managers can unassign a task by
sending `{"assignee_id": null}` to its assignment endpoint.

Run frontend API regression tests with `npm test` from `frontend/`.
