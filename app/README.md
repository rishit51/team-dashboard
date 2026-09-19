# Team Dashboard Backend (`app/`) - Architecture & Progress Report

## 1. Executive Summary

The `app/` directory contains the backend implementation for a **Team Dashboard & Agile Task Management Platform**. Built with **FastAPI** and **SQLAlchemy 2.0 (Async)**, the application is designed to support multi-tenant project spaces, role-based access control (RBAC), sprint planning, task tracking with status workflows, audit logging, and threaded task comments.

### Key Technology Stack within `app/`:
- **Web Framework**: FastAPI (Asynchronous ASGI application)
- **Database & ORM**: PostgreSQL, SQLAlchemy 2.0 (Async with `asyncpg`, sync fallback with `psycopg2`)
- **Authentication**: `fastapi-users` utilizing a database-backed opaque token strategy (`DatabaseStrategy`, stored in the `accesstoken` table, 1-hour expiration)
- **Data Validation & Serialization**: Pydantic v2
- **Architecture Pattern**: Layered Service-Repository Pattern:
  $$\text{HTTP Request} \longrightarrow \text{Routes} \longrightarrow \text{Dependencies (RBAC/Auth)} \longrightarrow \text{Services} \longrightarrow \text{SQLAlchemy Models (PostgreSQL)}$$

### Current Overall Progress: **~68% Complete**
The core foundational domain—**Authentication, Projects, Project Memberships, and Task CRUD with Audit Logging**—is well-architected and functional. However, several data models (**Sprints**, **Comments**, and **Task Activity Logs**) have been modeled at the database layer but lack corresponding service layers, schemas, and API endpoints.

---

## 2. Directory Structure & Component Breakdown

```
app/
├── __init__.py                  # Environment initialization (loads .env)
├── main.py                      # FastAPI application entry point & OpenAPI config
├── config/
│   ├── __init__.py
│   └── auth/                    # Authentication configuration
│       ├── __init__.py
│       ├── backend.py           # Bearer transport & database strategy binding
│       ├── strategy.py          # Database-backed token strategy (1-hr TTL)
│       ├── user_manager.py      # Custom UserManager with event hooks
│       └── users.py             # FastAPIUsers instance & current_user dependency
├── db/                          # Database connection & SQLAlchemy models
│   ├── __init__.py              # Central model exports
│   ├── base.py                  # DeclarativeBase foundation
│   ├── db_connection.py         # Async/Sync engine, sessions & DB providers
│   ├── users.py                 # User & AccessToken models
│   ├── roles.py                 # UserRole Enum & ProjectMembership model
│   ├── project.py               # Project model
│   ├── sprints.py               # Sprint model with date constraints
│   ├── tasks.py                 # Task model, TaskStatus & TaskPriority Enums
│   ├── comments.py              # Comment model for tasks
│   └── task_activity_log.py     # TaskActivityLog model & ActivityAction Enum
├── dependencies/
│   └── membership.py            # RBAC dependency factory (require_project_role)
├── schemas/                     # Pydantic v2 DTOs / Request & Response schemas
│   ├── user.py                  # UserRead, UserCreate, UserUpdate
│   ├── project.py               # ProjectCreate, ProjectRead
│   ├── membership.py            # MembershipCreate, MembershipRead
│   └── tasks.py                 # TaskCreate, TaskRead, TaskUpdate, TaskAssign
├── services/                    # Business logic & transactional operations
│   ├── project_services.py      # Project creation & querying
│   ├── membership_services.py   # Membership assignment & member listing
│   └── task_services.py         # Task lifecycle, assignment, diffing & audit logging
└── routes/                      # API endpoint definitions (Routers)
    ├── auth/
    │   └── authentication.py    # /auth login, logout, and register routes
    ├── project.py               # /projects endpoints
    ├── membership.py            # /projects/{project_id}/members endpoints
    ├── tasks.py                 # /projects/{project_id}/tasks endpoints
    └── learning.py              # Scratch/educational endpoints (disabled in main.py)
```

---

## 3. Deep-Dive Component Analysis

### 3.1. Application Entry Point (`app/main.py`)
- **App Instance**: Initializes `FastAPI()`.
- **OpenAPI Customization**: Contains a custom `custom_openapi()` hook that overrides auto-generated OAuth2 schemes with an explicit HTTP Bearer scheme (`BearerAuth`), noting that tokens are opaque database tokens rather than client-decoded JWTs.
- **Root Endpoint**: `GET /` returning `{"data": "Hello World!"}`.
- **Active Routers**:
  - `auth_router` (`/auth`)
  - `projects_router` (`/projects`)
  - `membership_router` (`/projects/{project_id}/members`)
  - `task_router` (`/projects/{project_id}/tasks`)
  - *(Note: `learning_router` is commented out).*

### 3.2. Authentication & User Management (`app/config/auth/`, `app/schemas/user.py`, `app/routes/auth/`)
- **Mechanism**: Implements `fastapi-users` with `SQLAlchemyUserDatabase` and `SQLAlchemyAccessTokenDatabase`.
- **Strategy**: `DatabaseStrategy` with `lifetime_seconds=3600` (tokens stored in DB).
- **Hooks**: `UserManager` defines callbacks:
  - `on_after_register`: Logs user registration.
  - `on_after_forgot_password`: Logs reset token.
  - `on_after_request_verify`: Logs verification token.
- **Exposed Routes**:
  - `POST /auth/login` (Standard username/password form-encoded or JSON body returning bearer token).
  - `POST /auth/logout` (Revokes the current token in DB).
  - `POST /auth/register` (Registers a new user; default flags `is_active=True`, `is_superuser=False`, `is_verified=False`).
- **Shortcomings**:
  - `SECRET = "SECRET"` is hardcoded in both [backend.py](file:///home/labuser/Desktop/3233577-team-dashboard/app/config/auth/backend.py#L5) and [user_manager.py](file:///home/labuser/Desktop/3233577-team-dashboard/app/config/auth/user_manager.py#L8) rather than reading from environment variables.
  - The password reset router (`get_reset_password_router`), verify router (`get_verify_router`), and users router (`get_users_router`) are not mounted.

### 3.3. Database Infrastructure (`app/db/db_connection.py`, `app/db/base.py`)
- **Engines**:
  - Synchronous engine (`create_engine`) connecting via `psycopg2` to `postgresql+psycopg2://...:8050/inventory` (provides `get_db`).
  - Asynchronous engine (`create_async_engine`) connecting via `asyncpg` to `postgresql+asyncpg://...:8050/inventory` (provides `get_async_session`).
- **Session Lifecycle**: `get_async_session()` uses an async context manager that automatically invokes `await session.commit()` on success and `await session.rollback()` on exception.
- **Model Registry**: `app/db/__init__.py` imports all models (`Base`, `User`, `AccessToken`, `Project`, `ProjectMembership`, `Sprint`, `Task`, `Comment`, `TaskActivityLog`) ensuring proper SQLAlchemy metadata resolution.

### 3.4. Role-Based Access Control (RBAC) & Dependencies (`app/dependencies/membership.py`)
- **Roles Defined**:
  - `UserRole.MANAGER` ("manager")
  - `UserRole.TEAM_MEMBER` ("team_member")
- **Dependency**: `require_project_role(required_role: UserRole | None = None)`:
  - Validates that the requesting user is authenticated via `current_user`.
  - Queries `project_membership` table for the pair `(project_id, user.id)`.
  - Rejects unauthorized users with `403 Forbidden` (`"You do not have access to this project"`).
  - If a specific role is demanded (e.g. `MANAGER`) and the user does not possess it, rejects with `403 Forbidden` (`"You do not have the required role"`).
  - Used as an endpoint dependency across all project-scoped routes.

### 3.5. Project Domain (`app/db/project.py`, `app/schemas/project.py`, `app/services/project_services.py`, `app/routes/project.py`)
- **Model**: `Project` with unique `name`, `description`, timestamps, and relationships to `tasks` and `sprints`.
- **Implemented Functionality**:
  - **Create Project** (`POST /projects`): Creates the project and atomically assigns the creator as `MANAGER` in `project_membership`. Handles unique name collisions gracefully with `409 Conflict`.
  - **List Projects** (`GET /projects`): Returns all projects where the authenticated user holds membership.
- **Missing Features**:
  - No `GET /projects/{project_id}` (read single project details).
  - No `PATCH /projects/{project_id}` (update project metadata).
  - No `DELETE /projects/{project_id}` (delete/archive project).

### 3.6. Project Membership Domain (`app/db/roles.py`, `app/schemas/membership.py`, `app/services/membership_services.py`, `app/routes/membership.py`)
- **Model**: `ProjectMembership` with `user_id`, `project_id`, `role`, and unique constraint `uq_user_project_membership`.
- **Implemented Functionality**:
  - **Add Member** (`POST /projects/{project_id}/members`): Restricted to project `MANAGER`. Validates that the project exists and the user is not already a member (raises `409 Conflict` if already present).
  - **List Members** (`GET /projects/{project_id}/members`): Accessible to any member (`MANAGER` or `TEAM_MEMBER`). Joins `User.email` to return membership details with user identity.
- **Missing Features**:
  - No endpoint to remove a member (`DELETE /projects/{project_id}/members/{user_id}`).
  - No endpoint to modify a member's role (`PATCH /projects/{project_id}/members/{user_id}`).

### 3.7. Task Management Domain (`app/db/tasks.py`, `app/schemas/tasks.py`, `app/services/task_services.py`, `app/routes/tasks.py`)
- **Model**: Rich `Task` entity with:
  - `status`: `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `BLOCKED`, `DONE`, `CANCELLED`
  - `priority`: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`
  - Foreign keys: `project_id`, `sprint_id`, `assignee_id`, `created_by`
  - Attributes: `story_points` ($\ge 0$), `due_date`, `completed_at`, `deleted_at`
  - Constraints & Indexes: Compound index `(project_id, status)`.
- **Implemented Functionality**:
  - **Create Task** (`POST /projects/{project_id}/tasks`): Creates task with default `TODO` status and `MEDIUM` priority; validates that the referenced `sprint_id` belongs to the project; writes a `CREATED` activity log entry.
  - **List Tasks** (`GET /projects/{project_id}/tasks`): Lists non-deleted tasks with filters (`status`, `priority`, `sprint_id`) and pagination (`limit`, `offset`), sorted newest first.
  - **Get Task** (`GET /projects/{project_id}/tasks/{task_id}`): Retrieves a single task ensuring it matches `project_id`.
  - **Update Task** (`PATCH /projects/{project_id}/tasks/{task_id}`): Updates arbitrary fields (excluding assignee); validates sprint ownership; automatically sets `completed_at = now()` when transitioning to `DONE` and clears it when transitioning away; records an audit log with field-by-field `"old"` vs `"new"` JSON diff.
  - **Assign Task** (`PATCH /projects/{project_id}/tasks/{task_id}/assignee`): Restricted to `MANAGER`; verifies that assignee is a project member; writes an `ASSIGNED` activity log.
  - **Soft-Delete Task** (`DELETE /projects/{project_id}/tasks/{task_id}`): Restricted to `MANAGER`; sets `deleted_at`; writes a `DELETED` activity log.

### 3.8. Sprints Domain (`app/db/sprints.py`)
- **Model**: `Sprint` table exists with `name`, `project_id`, `start_date`, `end_date`, a unique constraint on `(name, project_id)`, and a check constraint `start_date < end_date`.
- **Current Status**: **20% (Model only)**.
  - While tasks reference `sprint_id` and `task_services` validates sprint existence, **no routes, schemas, or service functions exist to create, list, view, update, or delete sprints**.

### 3.9. Comments Domain (`app/db/comments.py`)
- **Model**: `Comment` table exists with `task_id`, `author_id`, `body`, `created_at`, `updated_at`, `deleted_at`, and an index on `(task_id, created_at)`.
- **Current Status**: **15% (Model only)**.
  - **No routes, schemas, or service functions exist** to add, view, or manage comments on tasks.

### 3.10. Task Activity Logs (Audit Trail) Domain (`app/db/task_activity_log.py`)
- **Model**: `TaskActivityLog` records `task_id`, `actor_id`, `action` (`CREATED`, `MODIFIED`, `ASSIGNED`, `DELETED`), `changes` (`JSONB`), and `created_at`.
- **Current Status**: **40% (Logging works, but no read API)**.
  - `task_services.py` writes audit entries during every task mutation.
  - **No endpoints or services exist** to query or retrieve the audit trail for a task.

---

## 4. Current Supported API Endpoints Summary

| HTTP Method | Path | Required Auth / Role | Description | Implemented? |
|---|---|---|---|:---:|
| `GET` | `/` | Public | Health / Welcome check | Yes |
| `POST` | `/auth/register` | Public | Register new user account | Yes |
| `POST` | `/auth/login` | Public | Authenticate and obtain bearer token | Yes |
| `POST` | `/auth/logout` | Authenticated User | Revoke active access token | Yes |
| `POST` | `/projects` | Authenticated User | Create project (creator becomes `MANAGER`) | Yes |
| `GET` | `/projects` | Authenticated User | List projects accessible to user | Yes |
| `POST` | `/projects/{project_id}/members` | Project `MANAGER` | Add a member with role | Yes |
| `GET` | `/projects/{project_id}/members` | Any Project Member | List members and their emails | Yes |
| `POST` | `/projects/{project_id}/tasks` | Any Project Member | Create a new task | Yes |
| `GET` | `/projects/{project_id}/tasks` | Any Project Member | Filter & list tasks (pagination supported) | Yes |
| `GET` | `/projects/{project_id}/tasks/{task_id}` | Any Project Member | Retrieve specific task details | Yes |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}` | Any Project Member | Update task attributes & status | Yes |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}/assignee` | Project `MANAGER` | Assign/unassign task to member | Yes |
| `DELETE` | `/projects/{project_id}/tasks/{task_id}` | Project `MANAGER` | Soft-delete a task | Yes |

---

## 5. Progress Assessment & Scorecard

```
[=============================         ] 68% Overall Progress
```

| Module / Area | DB Model | Schemas | Service Layer | Routes / Endpoints | Overall Completion |
|---|:---:|:---:|:---:|:---:|:---:|
| **Auth & Users** | Complete | Partial | Integrated (`fastapi-users`) | Partial (Login/Register/Logout only) | **75%** |
| **Projects** | Complete | Partial | Partial (Create/List only) | Partial (Create/List only) | **70%** |
| **Project Memberships** | Complete | Complete | Partial (Add/List only) | Partial (Add/List only) | **70%** |
| **Tasks** | Complete | Complete | Complete | Complete (Full CRUD + Assign) | **85%** |
| **Task Activity Logs** | Complete | None | Partial (Write only) | None | **40%** |
| **Sprints** | Complete | None | None | None | **20%** |
| **Comments** | Complete | None | None | None | **15%** |
| **Learning / Sandbox** | N/A | N/A | N/A | Disabled (Commented out) | **N/A** |

---

## 6. Identified Deficiencies & Technical Debt

1. **Security Vulnerability - Hardcoded Secrets**:
   - In `app/config/auth/backend.py` (Line 5) and `app/config/auth/user_manager.py` (Line 8), `SECRET = "SECRET"` is hardcoded instead of pulling from environment variables (`SECRET_KEY` in `.env`).
2. **Missing Sprint Management APIs**:
   - The database schema enforces sprint integrity, but users cannot create sprints via the API.
3. **Missing Commenting APIs**:
   - The `comments` table is ready with CASCADE constraints, but no discussion or commenting endpoints are exposed.
4. **Audit Trail is "Write-Only"**:
   - Changes are diligently captured into `task_activity_logs` in JSONB format, but no endpoint allows managers or team members to view a task's activity history.
5. **Incomplete Project & Membership CRUD**:
   - Projects cannot be updated or deleted.
   - Project members cannot be removed or have their roles altered.
6. **Task Filtering Limitations**:
   - `list_tasks` supports filtering by `status`, `priority`, and `sprint_id`, but lacks filtering by `assignee_id` (a critical feature for personal task views).
7. **Database Configuration Inconsistency**:
   - `app/db/db_connection.py` defaults to `POSTGRES_DB = "inventory"` on port `8050`, which appears to be a legacy copy-paste from an inventory management project.

---

## 7. Recommended Implementation Roadmap

1. **Phase 1: Security & Config Hardening**
   - Bind `SECRET` in auth modules to `os.environ.get("SECRET_KEY")`.
   - Update `POSTGRES_DB` default to reflect the team dashboard domain.
2. **Phase 2: Complete the Sprint Subsystem**
   - Implement `app/schemas/sprints.py` (`SprintCreate`, `SprintRead`, `SprintUpdate`).
   - Implement `app/services/sprint_services.py` (CRUD operations and active sprint status).
   - Implement `app/routes/sprints.py` under `/projects/{project_id}/sprints`.
3. **Phase 3: Implement Comments & Activity Feed**
   - Add schemas and routes for task comments (`POST`, `GET`, `DELETE` on `/projects/{project_id}/tasks/{task_id}/comments`).
   - Expose `GET /projects/{project_id}/tasks/{task_id}/activity` to read activity logs.
4. **Phase 4: Enhance Membership & Project Management**
   - Add member role update and member removal endpoints.
   - Add single project detail and project update endpoints.
   - Add `assignee_id` filter to task listing.
