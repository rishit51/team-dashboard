export type UserRole = 'manager' | 'team_member';

export type TaskStatus =
  | 'TODO'
  | 'IN_PROGRESS'
  | 'IN_REVIEW'
  | 'BLOCKED'
  | 'DONE'
  | 'CANCELLED';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SprintStatus = 'upcoming' | 'active' | 'completed' | 'unscheduled';

export type SprintOrderBy = 'created_at' | 'start_date' | 'end_date' | 'name';

export type TaskOrderBy =
  | 'created_at'
  | 'updated_at'
  | 'due_date'
  | 'priority'
  | 'status'
  | 'title'
  | 'deleted_at';

export type SortOrder = 'asc' | 'desc';

export type ActivityAction = 'CREATED' | 'MODIFIED' | 'ASSIGNED' | 'DELETED';

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
}

export interface UserRead {
  id: number;
  email: string;
  is_active: boolean;
  is_superuser: boolean;
  is_verified: boolean;
  name: string;
}

export interface UserUpdate {
  name?: string;
}

export interface PasswordChangeRequest {
  current_password: string;
  new_password: string;
}

export interface ProjectRead {
  id: number;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
}

export type ProjectList = PaginatedResponse<ProjectRead>;

export interface ProjectCreate {
  name: string;
  description: string;
}

export interface ProjectUpdate {
  name?: string;
  description?: string;
}

export interface MembershipCreate {
  email: string;
  role: UserRole;
}

export interface MembershipRecord {
  id: number;
  project_id: number;
  user_id: number;
  role: UserRole;
}

export interface MembershipRead extends MembershipRecord {
  email: string;
  name: string;
}

export type MembershipList = PaginatedResponse<MembershipRead>;

export interface SprintRead {
  id: number;
  project_id: number;
  name: string;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
}

export interface SprintList {
  items: SprintRead[];
  total: number;
  limit: number;
  offset: number;
}

export interface SprintCreate {
  name: string;
  start_date?: string | null;
  end_date?: string | null;
}

export interface SprintUpdate {
  name?: string;
  start_date?: string | null;
  end_date?: string | null;
}

export interface TaskRead {
  id: number;
  project_id: number;
  sprint_id: number | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: number | null;
  created_by: number;
  story_points: number | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  deleted_at?: string | null;
}

export type TaskList = PaginatedResponse<TaskRead>;

export interface TaskCreate {
  status?: TaskStatus;
  assignee_id?: number | null;
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  story_points?: number | null;
  sprint_id?: number | null;
  due_date?: string | null;
}

export interface TaskUpdate {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  story_points?: number | null;
  due_date?: string | null;
}

export interface TaskAssign {
  assignee_id: number | null;
}

export interface TaskSprintAssign {
  sprint_id: number | null;
}

export interface TaskActivityLogRead {
  id: number;
  task_id: number;
  actor_name: string | null;
  action: ActivityAction;
  changes: Record<string, unknown> | null;
  created_at: string;
}

export type TaskActivityLogList = PaginatedResponse<TaskActivityLogRead>;

export interface CommentRecord {
  id: number;
  task_id: number;
  author_id: number;
  parent_id: number | null;
  body: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CommentRead extends CommentRecord {
  author_name: string;
  reply_count: number;
}

export interface CommentList {
  items: CommentRead[];
  total: number;
  limit: number;
  offset: number;
}

export interface CommentCreate {
  body: string;
  parent_id?: number | null;
}

export interface CommentUpdate {
  body: string;
}
