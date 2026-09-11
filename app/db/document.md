# Data Models — `app/db`

This document describes all SQLAlchemy data models defined in the `app/db` package of the Team Dashboard application.

---

## Table of Contents

1. [Base](#base)
2. [User](#user)
3. [AccessToken](#accesstoken)
4. [Project](#project)
5. [Sprint](#sprint)
6. [Task](#task)
7. [ProjectMembership](#projectmembership)
8. [Enumerations](#enumerations)
9. [Entity-Relationship Overview](#entity-relationship-overview)

---

## Base

**File:** [`base.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/base.py)

```python
class Base(DeclarativeBase)
```

The declarative base class that all other models inherit from. Uses SQLAlchemy 2.0-style `DeclarativeBase`.

---

## User

**File:** [`users.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/users.py)  
**Table name:** `user`  
**Inherits:** `SQLAlchemyBaseUserTable[int]`, `Base`

The `User` model extends `fastapi-users`' base user table, which provides built-in fields for authentication (email, hashed_password, is_active, is_superuser, is_verified).

| Column       | Type       | Constraints / Default              | Description                          |
|--------------|------------|-------------------------------------|--------------------------------------|
| `id`         | `Integer`  | Primary key                         | Unique user identifier               |
| `created_at` | `DateTime` | Default: `datetime.utcnow`         | Timestamp when the user was created  |
| `updated_at` | `DateTime` | Default: `datetime.utcnow`, onupdate: `datetime.utcnow` | Timestamp of last update |

> [!NOTE]
> Inherited fields from `SQLAlchemyBaseUserTable[int]` include `email`, `hashed_password`, `is_active`, `is_superuser`, and `is_verified`.

**Commented-out relationships:**
- `assigned_tasks` → `Task` (via `Task.assignee_id`)
- `reported_tasks` → `Task` (via `Task.created_by`)

---

## AccessToken

**File:** [`users.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/users.py#L31-L37)  
**Table name:** inherited from `SQLAlchemyBaseAccessTokenTable`  
**Inherits:** `SQLAlchemyBaseAccessTokenTable[int]`, `Base`

Stores authentication access tokens linked to users. Extends `fastapi-users`' base access token table.

| Column    | Type      | Constraints                                  | Description                      |
|-----------|-----------|----------------------------------------------|----------------------------------|
| `user_id` | `Integer` | FK → `user.id`, `ON DELETE CASCADE`, NOT NULL | The user this token belongs to   |

> [!NOTE]
> Additional fields like `token` and `created_at` are inherited from `SQLAlchemyBaseAccessTokenTable`.

---

## Project

**File:** [`project.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/project.py)  
**Table name:** `projects`  
**Inherits:** `Base`

Represents a project that contains tasks and sprints.

| Column        | Type       | Constraints / Default                         | Description                           |
|---------------|------------|------------------------------------------------|---------------------------------------|
| `id`          | `Integer`  | Primary key, autoincrement                     | Unique project identifier             |
| `name`        | `String`   | Unique                                         | Project name                          |
| `description` | `String`   | —                                              | Project description                   |
| `created_at`  | `DateTime` | Default: `datetime.utcnow`                    | Timestamp when the project was created|
| `updated_at`  | `DateTime` | Default: `datetime.utcnow`, onupdate: `datetime.utcnow` | Timestamp of last update  |

**Commented-out relationships:**
- `tasks` → `Task` (back_populates `project`)

---

## Sprint

**File:** [`sprints.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/sprints.py)  
**Table name:** `sprints`  
**Inherits:** `Base`

Represents an agile sprint that groups tasks within a project.

| Column       | Type       | Constraints / Default                         | Description                            |
|--------------|------------|------------------------------------------------|----------------------------------------|
| `id`         | `Integer`  | Primary key                                    | Unique sprint identifier               |
| `name`       | `String`   | Unique per project (see table constraints)     | Sprint name                            |
| `project_id` | `Integer`  | FK → `projects.id`, `ON DELETE CASCADE`        | Parent project                         |
| `created_at` | `DateTime` | server_default: `func.now()`                   | Creation timestamp                     |
| `updated_at` | `DateTime` | server_default: `func.now()`, onupdate: `func.now()` | Last update timestamp           |
| `start_date` | `Date`     | NOT NULL                                       | Sprint start date                      |
| `end_date`   | `Date`     | NOT NULL                                       | Sprint end date                        |

**Table-level constraints:**
- `UniqueConstraint("name", "project_id", name="unique_sprint_name_per_project")` — sprint names must be unique within a project
- `CheckConstraint("start_date < end_date", name="valid_date_sprints")` — start date must precede end date
- `Index("idx_sprint_projectId", "project_id")` — index on project foreign key

**Relationships:**
- `tasks` → `Task` (back_populates `sprint`)

---

## Task

**File:** [`tasks.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/tasks.py)  
**Table name:** `task`  
**Inherits:** `Base`

The central work-item model. Tracks individual tasks within a project, optionally assigned to a sprint and a user.

| Column         | Type                    | Constraints / Default                                  | Description                              |
|----------------|-------------------------|--------------------------------------------------------|------------------------------------------|
| `id`           | `Integer`               | Primary key                                            | Unique task identifier                   |
| `project_id`   | `Integer`               | FK → `projects.id`, `ON DELETE CASCADE`, NOT NULL, indexed | Parent project                       |
| `sprint_id`    | `Integer` ∣ `None`      | FK → `sprints.id`, nullable, indexed                   | Associated sprint (optional)             |
| `title`        | `String(255)`           | NOT NULL                                               | Task title                               |
| `description`  | `Text` ∣ `None`         | Nullable                                               | Detailed task description                |
| `status`       | `TaskStatus` (PG Enum)  | NOT NULL, default: `TODO`, server_default: `"TODO"`    | Current workflow status                  |
| `priority`     | `TaskPriority` (PG Enum)| NOT NULL, default: `MEDIUM`, server_default: `"MEDIUM"`| Task priority level                      |
| `assignee_id`  | `Integer` ∣ `None`      | FK → `user.id`, nullable, indexed                      | Assigned user (optional)                 |
| `created_by`   | `Integer`               | FK → `user.id`, NOT NULL                               | User who created the task                |
| `story_points` | `SmallInteger` ∣ `None` | Nullable, CHECK ≥ 0                                    | Estimated effort in story points         |
| `due_date`     | `Date` ∣ `None`         | Nullable                                               | Task deadline                            |
| `created_at`   | `DateTime`              | NOT NULL, server_default: `func.now()`                 | Creation timestamp                       |
| `updated_at`   | `DateTime`              | NOT NULL, server_default: `func.now()`, onupdate: `func.now()` | Last update timestamp          |
| `completed_at` | `DateTime` ∣ `None`     | Nullable                                               | When the task was completed              |
| `deleted_at`   | `DateTime` ∣ `None`     | Nullable                                               | Soft-delete timestamp                    |

**Table-level constraints:**
- `CheckConstraint("story_points >= 0", name="ck_task_story_points_positive")` — story points must be non-negative
- `Index("idx_task_project_status", "project_id", "status")` — composite index for filtering tasks by project and status

**Relationships:**
- `sprint` → `Sprint` (back_populates `tasks`)

**Commented-out relationships:**
- `project` → `Project`
- `assignee` → `User` (via `assignee_id`)
- `reporter` → `User` (via `created_by`)

---

## ProjectMembership

**File:** [`roles.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/roles.py)  
**Table name:** `project_membership`  
**Inherits:** `Base`

Associates a user with a project in a specific role. Acts as a many-to-many join table between `User` and `Project` with a role qualifier.

| Column       | Type       | Constraints                                   | Description                                    |
|--------------|------------|------------------------------------------------|------------------------------------------------|
| `id`         | `Integer`  | Primary key, autoincrement                     | Unique membership identifier                   |
| `user_id`    | `Integer`  | FK → `user.id`, `ON DELETE CASCADE`            | The user being assigned                        |
| `project_id` | `Integer`  | FK → `projects.id`, `ON DELETE CASCADE`        | The project the membership applies to          |
| `role`       | `UserRole` (Enum) | Enum(`UserRole`)                        | The role assigned (`MANAGER` or `TEAM_MEMBER`) |

---

## Enumerations

### `TaskStatus`

**File:** [`tasks.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/tasks.py#L20-L26)

Workflow states for a task:

| Value          | Description                    |
|----------------|--------------------------------|
| `TODO`         | Not yet started                |
| `IN_PROGRESS`  | Actively being worked on       |
| `IN_REVIEW`    | Submitted for review           |
| `BLOCKED`      | Blocked by a dependency/issue  |
| `DONE`         | Completed                      |
| `CANCELLED`    | Cancelled and will not be done |

### `TaskPriority`

**File:** [`tasks.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/tasks.py#L29-L33)

Priority levels for a task:

| Value      | Description       |
|------------|-------------------|
| `LOW`      | Low priority      |
| `MEDIUM`   | Medium priority   |
| `HIGH`     | High priority     |
| `CRITICAL` | Critical priority |

### `UserRole`

**File:** [`roles.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/roles.py#L9-L11)

Roles a user can hold within a project:

| Value         | Description                      |
|---------------|----------------------------------|
| `manager`     | Project manager                  |
| `team_member` | Regular team member              |

---

## Entity-Relationship Overview

```mermaid
erDiagram
    User ||--o{ AccessToken : "has"
    User ||--o{ ProjectMembership : "has memberships"
    User ||--o{ Task : "assigned to (assignee_id)"
    User ||--o{ Task : "created by (created_by)"
    Project ||--o{ Task : "contains"
    Project ||--o{ ProjectMembership : "has members"
    Project ||--o{ Sprint : "contains"
    Sprint ||--o{ Task : "groups"

    User {
        int id PK
        string email
        string hashed_password
        bool is_active
        bool is_superuser
        bool is_verified
        datetime created_at
        datetime updated_at
    }

    AccessToken {
        int user_id FK
        string token
        datetime created_at
    }

    Project {
        int id PK
        string name UK
        string description
        datetime created_at
        datetime updated_at
    }

    Sprint {
        int id PK
        string name
        int project_id FK
        datetime created_at
        datetime updated_at
        date start_date
        date end_date
    }

    Task {
        int id PK
        int project_id FK
        int sprint_id FK
        string title
        text description
        enum status
        enum priority
        int assignee_id FK
        int created_by FK
        smallint story_points
        date due_date
        datetime created_at
        datetime updated_at
        datetime completed_at
        datetime deleted_at
    }

    ProjectMembership {
        int id PK
        int user_id FK
        int project_id FK
        enum role
    }
```

---

## Database Connection

**File:** [`db_connection.py`](file:///home/labuser/Desktop/3233577-team-dashboard/app/db/db_connection.py)

The connection layer provides:

- **Sync engine** — `create_engine` with `psycopg2` driver (port `8050`)
- **Async engine** — `create_async_engine` with `asyncpg` driver (port `8050`)
- **`get_db()`** — Sync session generator (also aliased as `get_db_session`)
- **`get_async_session()`** — Async session generator
- **`get_user_db()`** — FastAPI-Users `SQLAlchemyUserDatabase` dependency
- **`get_access_token_db()`** — FastAPI-Users `SQLAlchemyAccessTokenDatabase` dependency

Environment variables: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DEV_DATABASE` (all default to local dev values).
