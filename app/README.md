# Team Dashboard Backend (`app/`) - Architecture & Progress Report

## Route and service contract

Project, membership, sprint, task, and activity routers handle HTTP input,
authentication dependencies, response models, and status codes. They delegate
operations to the corresponding service module using the `svc` alias.

Services perform database operations, enforce business rules, assemble joined
read models, and raise domain exceptions. Single-record getters return a record
or raise the corresponding `NotFound` exception. Permission dependencies delegate
membership and role decisions to the membership service.

`core/error_handlers.py` is the HTTP translation boundary: invalid operations map
to 400, permission failures to 403, missing records to 404, conflicts to 409,
and domain validation failures to 422. Services do not import FastAPI.
Only known PostgreSQL constraint violations are translated into conflict errors;
unexpected database errors propagate so that the session dependency rolls back.

Run the service and in-process API tests without PostgreSQL or Docker:

```bash
uv run --extra test pytest tests/unit
```

The original `tests/models` suite still requires its Docker database fixture.

## 1. Executive Summary

The `app/` directory contains the backend implementation for a **Team Dashboard & Agile Task Management Platform**. Built with **FastAPI** and **SQLAlchemy 2.0 (Async)**, the application is designed to support multi-tenant project spaces, role-based access control (RBAC), sprint planning, task tracking with status workflows, audit logging, and threaded task comments.

### Key Technology Stack within `app/`:
- **Web Framework**: FastAPI (Asynchronous ASGI application)
- **Database & ORM**: PostgreSQL, SQLAlchemy 2.0 (Pure asynchronous engine with `asyncpg`)
- **Authentication**: `fastapi-users` utilizing a database-backed opaque token strategy (`DatabaseStrategy`, stored in the `accesstoken` table, 1-hour expiration)
- **Data Validation & Serialization**: Pydantic v2
- **Error Handling**: Centralized domain exception hierarchy (`app/core/base_exceptions.py`, `app/core/exceptions/`) with registered FastAPI error handlers (`app/core/error_handlers.py`)
- **Architecture Pattern**: Layered Service-Repository Pattern:
  $$\text{HTTP Request} \longrightarrow \text{Routes} \longrightarrow \text{Dependencies (RBAC/Auth)} \longrightarrow \text{Services} \longrightarrow \text{SQLAlchemy Models (PostgreSQL)}$$

### Current Overall Progress: **~90% Complete**
The core foundational domains—**Authentication with user names, Projects, Project Memberships (by email), Sprints (full CRUD, validation, sorting & filtering), Task CRUD with Audit Logging & Sprint linking, and Task Activity History Retrieval**—are well-architected and functional. Comments now support creation, editing, soft deletion, and one level of replies through project-scoped APIs.

---

## 2. Directory Structure & Component Breakdown

```
app/
├── __init__.py                  # Application package
├── main.py                      # FastAPI application entry point, router mounting & error handlers
├── config/
│   ├── __init__.py
│   ├── settings.py              # Validated environment and .env configuration
│   └── auth/                    # Authentication configuration
│       ├── __init__.py
│       ├── backend.py           # Bearer transport & database strategy binding
│       ├── strategy.py          # Database-backed token strategy (1-hr TTL)
│       ├── user_manager.py      # Custom UserManager with event hooks (name logging)
│       └── users.py             # FastAPIUsers instance & current_user dependency
├── core/                        # Centralized exceptions & application error handling
│   ├── __init__.py
│   ├── base_exceptions.py       # DomainError, NotFoundError, ConflictError, PermissionDeniedError, ValidationError
│   ├── error_handlers.py        # Global exception handler registration
│   ├── generic_enums.py         # SortOrder enum (asc/desc)
│   ├── sentinels.py             # UNSET sentinel for partial updates
│   └── exceptions/              # Domain-specific typed exceptions
│       ├── __init__.py
│       ├── projects.py          # ProjectNotFound, AlreadyMember, ProjectExists
│       ├── sprints.py           # SprintNotFound, SprintDurationError, SprintNameEmpty, SprintDatesIncomplete, SprintNameTaken
│       ├── tasks.py             # TaskNotFound
│       └── users.py             # UserNotFound
├── db/                          # Database connection & SQLAlchemy models
│   ├── __init__.py              # Central model exports
│   ├── base.py                  # DeclarativeBase foundation
│   ├── db_connection.py         # Async engine (asyncpg), session factory & DB providers
│   ├── users.py                 # User (with name column) & AccessToken models
│   ├── roles.py                 # UserRole Enum & ProjectMembership model
│   ├── project.py               # Project model
│   ├── sprints.py               # Sprint model with start/end date constraints
│   ├── tasks.py                 # Task model, TaskStatus & TaskPriority Enums
│   ├── comments.py              # Comment model for tasks
│   └── task_activity_log.py     # TaskActivityLog model & ActivityAction Enum
├── dependencies/
│   └── membership.py            # RBAC dependency factory (require_project_role)
├── schemas/                     # Pydantic v2 DTOs / Request & Response schemas
│   ├── user.py                  # UserRead (includes name), UserCreate (includes name), UserUpdate
│   ├── project.py               # ProjectCreate, ProjectRead, ProjectUpdate
│   ├── membership.py            # MembershipCreate (by email), MembershipRead (includes name)
│   ├── sprints.py               # SprintCreate, SprintRead, SprintUpdate, SprintList
│   ├── tasks.py                 # TaskCreate, TaskRead, TaskUpdate, TaskAssign, TaskSprintAssign
│   └── task_activity_log.py     # TaskActivityLogRead
├── services/                    # Business logic & transactional operations
│   ├── project_services.py      # Project creation & querying
│   ├── membership_services.py   # Membership assignment (by email) & member listing
│   ├── sprint_services.py       # Sprint CRUD, status filtering, sorting & validation
│   ├── task_services.py         # Task lifecycle, assignment, sprint linking, diffing & audit logging
│   ├── task_activity_log_services.py # Task audit trail querying
│   └── user_services.py         # User search (by name or email)
└── routes/                      # API endpoint definitions (Routers)
    ├── auth/
    │   └── authentication.py    # /auth login, logout, and register routes
    ├── project.py               # /projects endpoints
    ├── membership.py            # /projects/{project_id}/members endpoints
    ├── sprint.py                # /projects/{project_id}/sprints endpoints
    ├── tasks.py                 # /projects/{project_id}/tasks endpoints
    ├── task_activity_log.py     # /projects/{project_id}/tasks/{task_id}/activity endpoints
    └── learning.py              # Scratch/educational endpoints (disabled in main.py)
```

---

## 3. Deep-Dive Component Analysis

### 3.1. Application Entry Point (`app/main.py`)
- **App Instance**: Initializes `FastAPI()`.
- **Error Handling**: Registers global domain exception handlers via `register_error_handlers(app)`.
- **OpenAPI Customization**: Contains a custom `custom_openapi()` hook that overrides auto-generated OAuth2 schemes with an explicit HTTP Bearer scheme (`BearerAuth`), noting that tokens are opaque database tokens rather than client-decoded JWTs.
- **Root Endpoint**: `GET /` returning `{"data": "Hello World!"}`.
- **Active Routers**:
  - `auth_router` (`/auth`)
  - `projects_router` (`/projects`)
  - `membership_router` (`/projects/{project_id}/members`)
  - `sprint_router` (`/projects/{project_id}/sprints`)
  - `task_router` (`/projects/{project_id}/tasks`)
  - `activity_router` (`/projects/{project_id}/tasks/{task_id}/activity`)
  - *(Note: `learning_router` is commented out).*

### 3.2. Centralized Exception & Error Handling (`app/core/`)
- **Base Hierarchy (`app/core/base_exceptions.py`)**:
  - `DomainError`: Base class for all domain-specific errors.
  - `NotFoundError`: Mapped to HTTP `404 Not Found`.
  - `ConflictError`: Mapped to HTTP `409 Conflict`.
  - `PermissionDeniedError`: Mapped to HTTP `403 Forbidden`.
  - `ValidationError`: Mapped to HTTP `422 Unprocessable Entity`.
- **Domain Exceptions (`app/core/exceptions/`)**:
  - `projects.py`: `ProjectNotFound`, `AlreadyMember`, `ProjectExists`.
  - `sprints.py`: `SprintNotFound`, `SprintDurationError`, `SprintNameEmpty`, `SprintDatesIncomplete`, `SprintNameTaken`.
  - `tasks.py`: `TaskNotFound`.
  - `users.py`: `UserNotFound`.
- **Shared Helpers & Enums (`app/core/`)**:
  - `generic_enums.py`: `SortOrder` (`asc`, `desc`).
  - `sentinels.py`: `UNSET` singleton to cleanly distinguish between missing and explicitly `None` payload fields in partial updates.
- **Global Error Handlers (`app/core/error_handlers.py`)**:
  - Automatically translates domain exceptions into standard JSON error envelopes (`{"detail": "..."}`) with appropriate HTTP status codes, keeping route and service code free of raw `HTTPException` boilerplates.

### 3.3. Authentication & User Management (`app/config/auth/`, `app/schemas/user.py`, `app/routes/auth/`, `app/services/user_services.py`)
- **Mechanism**: Implements `fastapi-users` with `SQLAlchemyUserDatabase` and `SQLAlchemyAccessTokenDatabase`.
- **Model Enhancements**: `User` model includes `name: Mapped[str]` (`String(200)`).
- **Strategy**: `DatabaseStrategy` with `lifetime_seconds=3600` (tokens stored in DB).
- **Hooks**: `UserManager` defines callbacks:
  - `on_after_register`: Logs user registration including user name.
  - `on_after_forgot_password`: Logs reset token.
  - `on_after_request_verify`: Logs verification token.
- **Exposed Routes**:
  - `POST /auth/login` (Standard username/password form-encoded or JSON body returning bearer token).
  - `POST /auth/logout` (Revokes the current token in DB).
  - `POST /auth/register` (Registers a new user with `email`, `password`, and `name`; default flags `is_active=True`, `is_superuser=False`, `is_verified=False`).
  - `GET /users/me` reads the signed-in profile. `PATCH /users/me` updates name or email.
  - `POST /users/me/password` requires `current_password` and `new_password` (at least eight characters). Success returns 204.
- **User Services**:
  - `search_users(session, query, limit)`: Performs case-insensitive matching across `name` and `email` for user lookups.
- **Shortcomings**:
  - Database connection fields, authentication secrets, and token lifetime are centralized in `app/config/settings.py`, loaded from environment variables or the root `.env`. Authentication receives settings through FastAPI dependencies; database and migration setup use the cached `get_settings()` provider.
  - The password reset router (`get_reset_password_router`) and verify router (`get_verify_router`) are not mounted.

### 3.4. Database Infrastructure (`app/db/db_connection.py`, `app/db/base.py`)
- **Engine**: Pure asynchronous engine (`create_async_engine`) connecting via `asyncpg` to `postgresql+asyncpg://...:8050/inventory` (provides `get_async_session`). Synchronous engine and session definitions have been deprecated and removed.
- **Session Lifecycle**: `get_async_session()` uses an async context manager that automatically invokes `await session.commit()` on success and `await session.rollback()` on exception.
- **Model Registry**: `app/db/__init__.py` imports all models (`Base`, `User`, `AccessToken`, `Project`, `ProjectMembership`, `Sprint`, `Task`, `Comment`, `TaskActivityLog`) ensuring proper SQLAlchemy metadata resolution.

### 3.5. Role-Based Access Control (RBAC) & Dependencies (`app/dependencies/membership.py`)
- **Roles Defined**:
  - `UserRole.MANAGER` ("manager")
  - `UserRole.TEAM_MEMBER` ("team_member")
- **Dependency**: `require_project_role(required_role: UserRole | None = None)`:
  - Validates that the requesting user is authenticated via `current_user`.
  - Queries `project_membership` table for the pair `(project_id, user.id)`.
  - Rejects unauthorized users with `403 Forbidden` (`"You do not have access to this project"`).
  - If a specific role is demanded (e.g. `MANAGER`) and the user does not possess it, rejects with `403 Forbidden` (`"You do not have the required role"`).
  - Used as an endpoint dependency across all project-scoped routes.

### 3.6. Project Domain (`app/db/project.py`, `app/schemas/project.py`, `app/services/project_services.py`, `app/routes/project.py`)
- **Model**: `Project` with unique `name`, `description`, timestamps, and relationships to `tasks` and `sprints`.
- **Implemented Functionality**:
  - **Create Project** (`POST /projects`): Creates the project and atomically assigns the creator as `MANAGER` in `project_membership`. Raises `ProjectExists` on name conflict (returning `409 Conflict`).
  - **List Projects** (`GET /projects`): Returns all projects where the authenticated user holds membership (validated with `ProjectRead.model_validate`).
  - **Get Project** (`GET /projects/{project_id}`): Accessible to any member of the project via `require_project_role()`. Returns `ProjectRead` or raises `ProjectNotFound` (returning `404 Not Found`).
  - **Update Project** (`PATCH /projects/{project_id}`): Restricted to `MANAGER`. Updates `name` and `description` with whitespace stripping, forbidding extra fields and null values (`ProjectUpdate`). Raises `ProjectNotFound` or `ProjectExists`.
- **Missing Features**:
  - No `DELETE /projects/{project_id}` (delete/archive project).

### 3.7. Project Membership Domain (`app/db/roles.py`, `app/schemas/membership.py`, `app/services/membership_services.py`, `app/routes/membership.py`)
- **Model**: `ProjectMembership` with `user_id`, `project_id`, `role`, and unique constraint `uq_user_project_membership`.
- **Implemented Functionality**:
  - **Add Member** (`POST /projects/{project_id}/members`): Restricted to project `MANAGER`. Accepts `email` and `role` (`MembershipCreate`). Resolves user by normalized email (raises `UserNotFound` if nonexistent) and assigns membership using savepoints (`AlreadyMember` on conflict).
  - **List Members** (`GET /projects/{project_id}/members`): Accessible to any project member (`MANAGER` or `TEAM_MEMBER`). Joins `User.email` and `User.name` to return membership details with user identity (`MembershipRead`).
- **Missing Features**:
  - No endpoint to remove a member (`DELETE /projects/{project_id}/members/{user_id}`).
  - No endpoint to modify a member's role (`PATCH /projects/{project_id}/members/{user_id}`).

### 3.8. Sprints Domain (`app/db/sprints.py`, `app/schemas/sprints.py`, `app/services/sprint_services.py`, `app/routes/sprint.py`)
- **Model**: `Sprint` entity with:
  - `name`: Sprint title (unique per project via `unique_sprint_name_per_project`).
  - `project_id`: Foreign key referencing `Project.id`.
  - `start_date`, `end_date`: Optional dates enforced by `valid_date_sprints` (`start_date < end_date`) and `sprint_dates_both_or_neither` (`(start_date IS NULL) = (end_date IS NULL)`).
  - Relationships to `Project` and `Task`.
- **Current Status**: **100% Complete**.
- **Implemented Functionality**:
  - **Create Sprint** (`POST /projects/{project_id}/sprints`): Restricted to `MANAGER`. Accepts `name`, optional `start_date`, `end_date`. Validates date intervals and non-empty name; handles duplicate names via `SprintNameTaken` (`409 Conflict`).
  - **List Sprints** (`GET /projects/{project_id}/sprints`): Accessible to any member. Supports status filtering (`upcoming`, `active`, `completed`), ordering (`created_at`, `start_date`, `end_date`, `name`), direction (`asc`, `desc`), and pagination (`limit`, `offset`). Returns `SprintList` with total count.
  - **Get Sprint** (`GET /projects/{project_id}/sprints/{sprint_id}`): Accessible to any member. Returns `SprintRead` or `SprintNotFound` (`404`).
  - **Update Sprint** (`PATCH /projects/{project_id}/sprints/{sprint_id}`): Restricted to `MANAGER`. Partial updates supported via `UNSET` sentinels for `name`, `start_date`, and `end_date` with constraint validation.
  - **Delete Sprint** (`DELETE /projects/{project_id}/sprints/{sprint_id}`): Restricted to `MANAGER`. Deletes sprint record and returns `204 No Content`.

### 3.9. Task Management Domain (`app/db/tasks.py`, `app/schemas/tasks.py`, `app/services/task_services.py`, `app/routes/tasks.py`)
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
  - **Update Task** (`PATCH /projects/{project_id}/tasks/{task_id}`): Updates arbitrary fields (excluding assignee and sprint); automatically sets `completed_at = now()` when transitioning to `DONE` and clears it when transitioning away; records an audit log with field-by-field `"old"` vs `"new"` JSON diff.
  - **Assign Task** (`PATCH /projects/{project_id}/tasks/{task_id}/assignee`): Restricted to `MANAGER`; verifies that assignee is a project member; writes an `ASSIGNED` activity log.
  - **Assign / Move Task to Sprint** (`PATCH /projects/{project_id}/tasks/{task_id}/sprint/`): Restricted to `MANAGER`; accepts `sprint_id` (or `null` to unassign); validates sprint project ownership; records a `MODIFIED` activity log with sprint diff.
  - **Soft-Delete Task** (`DELETE /projects/{project_id}/tasks/{task_id}`): Restricted to `MANAGER`; sets `deleted_at`; writes a `DELETED` activity log.

### 3.10. Task Activity Logs (Audit Trail) Domain (`app/db/task_activity_log.py`, `app/schemas/task_activity_log.py`, `app/services/task_activity_log_services.py`, `app/routes/task_activity_log.py`)
- **Model**: `TaskActivityLog` records `task_id`, `actor_id`, `action` (`CREATED`, `MODIFIED`, `ASSIGNED`, `DELETED`), `changes` (`JSONB`), and `created_at`.
- **Current Status**: **100% Complete**.
  - `task_services.py` writes audit entries during every task mutation (creation, modification, assignment, sprint assignment, deletion).
  - `list_tasks_activity()` queries audit records, joins `User.name` as `actor_name`, verifies non-deleted task ownership, and orders entries descending by `created_at`.
  - `GET /projects/{project_id}/tasks/{task_id}/activity`: Endpoint exposed and secured via `require_project_role()`, returning `list[TaskActivityLogRead]`.

### 3.11. Comments and Replies

`db/comments.py`, `schemas/comments.py`, `services/comment_services.py`, and
`routes/comments.py` follow the same route/service boundary as tasks.

Base path: `/projects/{project_id}/tasks/{task_id}/comments`.

| Method | Suffix | Behavior |
|---|---|---|
| POST | (none) | Create with `{"body": "Comment"}`; add `parent_id` to reply |
| GET | (none) | List top-level threads; supply `parent_id` to list a root's replies |
| PATCH | `/{comment_id}` | Author edits body only |
| DELETE | `/{comment_id}` | Author or project manager soft-deletes; returns 204 |

All operations require project membership and a non-deleted task in that project.
Parents must be top-level comments on the same task; replying to a reply returns
400. Missing or wrong-task comments return 404. Blank bodies and unsupported
fields return 422. Parent references cannot be changed after creation.

Lists return `items`, `total`, `limit`, and `offset`; pagination defaults to 50
(maximum 100), ordered oldest first with ID as a tie-breaker. Each list item
includes author name and reply count. Counts include deleted placeholders.
Create/edit responses return the comment record without the joined name/count.

Deletion clears the stored body, keeps the thread and replies, and lists display
`Comment deleted` with `deleted_at`. Deleted roots can still receive replies;
deleted comments cannot be edited. Repeated authorized deletion returns 204.

Apply the parent-reference migration before using the API:

```bash
alembic -n devdb upgrade head
```

---

## 4. Current Supported API Endpoints Summary

| HTTP Method | Path | Required Auth / Role | Description | Implemented? |
|---|---|---|---|:---:|
| `GET` | `/` | Public | Health / Welcome check | Yes |
| `POST` | `/auth/register` | Public | Register new user account (with `name`) | Yes |
| `POST` | `/auth/login` | Public | Authenticate and obtain bearer token | Yes |
| `POST` | `/auth/logout` | Authenticated User | Revoke active access token | Yes |
| `POST` | `/projects` | Authenticated User | Create project (creator becomes `MANAGER`) | Yes |
| `GET` | `/projects` | Authenticated User | List projects accessible to user | Yes |
| `GET` | `/projects/{project_id}` | Any Project Member | Retrieve project details | Yes |
| `PATCH` | `/projects/{project_id}` | Project `MANAGER` | Update project metadata (`name`, `description`) | Yes |
| `POST` | `/projects/{project_id}/members` | Project `MANAGER` | Add a member by email with role | Yes |
| `GET` | `/projects/{project_id}/members` | Any Project Member | List members with names and emails | Yes |
| `POST` | `/projects/{project_id}/sprints` | Project `MANAGER` | Create a new sprint | Yes |
| `GET` | `/projects/{project_id}/sprints` | Any Project Member | List sprints (status filter, sort, pagination) | Yes |
| `GET` | `/projects/{project_id}/sprints/{sprint_id}` | Any Project Member | Retrieve sprint details | Yes |
| `PATCH` | `/projects/{project_id}/sprints/{sprint_id}` | Project `MANAGER` | Update sprint name and dates | Yes |
| `DELETE` | `/projects/{project_id}/sprints/{sprint_id}` | Project `MANAGER` | Delete sprint | Yes |
| `POST` | `/projects/{project_id}/tasks` | Any Project Member | Create a new task | Yes |
| `GET` | `/projects/{project_id}/tasks` | Any Project Member | Filter & list tasks (pagination supported) | Yes |
| `GET` | `/projects/{project_id}/tasks/{task_id}` | Any Project Member | Retrieve specific task details | Yes |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}` | Any Project Member | Update task attributes & status | Yes |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}/assignee` | Project `MANAGER` | Assign/unassign task to member | Yes |
| `PATCH` | `/projects/{project_id}/tasks/{task_id}/sprint/` | Project `MANAGER` | Assign/unassign task to sprint | Yes |
| `DELETE` | `/projects/{project_id}/tasks/{task_id}` | Project `MANAGER` | Soft-delete a task | Yes |
| `GET` | `/projects/{project_id}/tasks/{task_id}/activity` | Any Project Member | Retrieve task audit history & activity log | Yes |

---

## 5. Progress Assessment & Scorecard

```
[====================================  ] 92% Overall Progress
```

| Module / Area | DB Model | Schemas | Service Layer | Routes / Endpoints | Overall Completion |
|---|:---:|:---:|:---:|:---:|:---:|
| **Auth & Users** | Complete | Complete | Integrated (`fastapi-users`) + Search | Partial (Login/Register/Logout only) | **80%** |
| **Projects** | Complete | Complete | Complete (Create/List/Update/Get) | Complete (Create/List/Get/Update) | **90%** |
| **Project Memberships** | Complete | Complete | Partial (Add by email / List) | Partial (Add/List only) | **75%** |
| **Sprints** | Complete | Complete | Complete | Complete (Full CRUD + Filters) | **100%** |
| **Tasks** | Complete | Complete | Complete | Complete (Full CRUD + Assign + Sprint Assign) | **90%** |
| **Task Activity Logs** | Complete | Complete | Complete | Complete (`GET .../activity`) | **100%** |
| **Core Error Handling** | N/A | N/A | Complete | Complete (Global exception handlers) | **100%** |
| **Comments** | Complete | Complete | Complete | Complete | Implemented, one-level replies |
| **Learning / Sandbox** | N/A | N/A | N/A | Disabled (Commented out) | **N/A** |

---

## 6. Identified Deficiencies & Technical Debt

1. **Comment Extensions**:
   - Mentions, notifications, and attachments are not implemented; replies intentionally support one level.
2. **Incomplete Project & Membership CRUD**:
   - Projects can now be retrieved (`GET /projects/{project_id}`) and updated (`PATCH /projects/{project_id}`), but cannot yet be deleted/archived.
   - Project members cannot be removed or have their roles altered.
3. **Task Filtering Limitations**:
   - `list_tasks` supports filtering by `status`, `priority`, and `sprint_id`, but lacks filtering by `assignee_id` (a critical feature for personal task views).
4. **Database Configuration**:
   - `app/config/settings.py` provides validated connection settings and builds SQLAlchemy URLs for the asynchronous application and synchronous migrations. Existing local defaults (`inventory`, port `8050`) are preserved and configurable.

---

## 7. Recommended Implementation Roadmap

1. **Phase 1: Connect the Comments UI**
   - Use the implemented comment and reply APIs in the replacement frontend.
2. **Phase 2: Enhance Membership & Project Management**
   - Add member role update and member removal endpoints.
   - Add project delete / archive endpoint (`DELETE /projects/{project_id}`).
   - Add `assignee_id` filter to task listing.

## Task comment mentions

Task comment mentions use `@[Display name](user:123)` in the comment `body`.
The web editor inserts these through its `@` project-member picker and displays
readable names while preserving user IDs through edits. Create and update validate
all mention IDs against the task's project and normalize labels to member names.
The same format works in replies. Ordinary text and email addresses remain plain
text; deleting a comment removes its mentions along with its body. Mentions are
stored in the existing body column, so no additional migration is required.
