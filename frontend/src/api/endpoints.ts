import { apiRequest } from './client';
import {
  validateCommentRead,
  validateMembershipRead,
  validatePaginatedResponse,
  validateProjectRead,
  validateSprintRead,
  validateTaskActivityLogRead,
  validateTaskRead,
  validateUserRead,
} from './validation';
import type {
  CommentCreate,
  CommentList,
  CommentRecord,
  CommentUpdate,
  LoginResponse,
  MembershipCreate,
  MembershipList,
  MembershipRead,
  MembershipRecord,
  PaginatedResponse,
  PasswordChangeRequest,
  ProjectCreate,
  ProjectList,
  ProjectRead,
  ProjectUpdate,
  RegisterRequest,
  SortOrder,
  SprintCreate,
  SprintList,
  SprintOrderBy,
  SprintRead,
  SprintStatus,
  SprintUpdate,
  TaskActivityLogList,
  TaskActivityLogRead,
  TaskAssign,
  TaskCreate,
  TaskList,
  TaskOrderBy,
  TaskPriority,
  TaskRead,
  TaskSprintAssign,
  TaskStatus,
  TaskUpdate,
  UserRead,
  UserUpdate,
} from '../types/api';

const MAX_PAGE_SIZE = 100;

function buildQuery(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      sp.set(key, String(value));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

async function exhaustPages<T>(
  fetchPage: (limit: number, offset: number) => Promise<PaginatedResponse<T>>,
): Promise<{ items: T[]; total: number; complete: boolean; pagesFetched: number }> {
  let offset = 0;
  let total = 0;
  let pagesFetched = 0;
  const items: T[] = [];

  while (true) {
    const page = await fetchPage(MAX_PAGE_SIZE, offset);
    pagesFetched += 1;
    items.push(...page.items);
    total = page.total;

    if (
      items.length >= page.total ||
      page.items.length === 0 ||
      page.items.length < page.limit
    ) {
      break;
    }

    offset += page.items.length;
  }

  return {
    items,
    total,
    complete: items.length >= total,
    pagesFetched,
  };
}

export interface PaginationParams {
  limit?: number;
  offset?: number;
}

export const authApi = {
  register(payload: RegisterRequest): Promise<UserRead> {
    return apiRequest<UserRead>('/auth/register', {
      method: 'POST',
      body: payload,
      skipAuth: true,
      handleUnauthorized: false,
    });
  },

  login(email: string, password: string): Promise<LoginResponse> {
    const form = new URLSearchParams();
    form.set('username', email);
    form.set('password', password);
    return apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: form,
      skipAuth: true,
      handleUnauthorized: false,
    });
  },

  logout(): Promise<void> {
    return apiRequest<void>('/auth/logout', {
      method: 'POST',
      handleUnauthorized: false,
    });
  },

  async me(signal?: AbortSignal): Promise<UserRead> {
    const raw = await apiRequest<unknown>('/users/me', { signal });
    return validateUserRead(raw, '/users/me');
  },

  async updateMe(payload: UserUpdate): Promise<UserRead> {
    const raw = await apiRequest<unknown>('/users/me', {
      method: 'PATCH',
      body: payload,
    });
    return validateUserRead(raw, '/users/me');
  },

  changePassword(payload: PasswordChangeRequest): Promise<void> {
    return apiRequest<void>('/users/me/password', {
      method: 'POST',
      body: payload,
    });
  },
};

export interface ListProjectsParams extends PaginationParams {
  archived?: boolean;
}

export const projectsApi = {
  async listPage(
    params: ListProjectsParams = {},
    signal?: AbortSignal,
  ): Promise<ProjectList> {
    const query = buildQuery({
      archived: params.archived,
      limit: params.limit,
      offset: params.offset,
    });
    const path = `/projects${query}`;
    const raw = await apiRequest<unknown>(path, { signal });
    return validatePaginatedResponse(raw, path, validateProjectRead);
  },

  async list(
    params: Omit<ListProjectsParams, 'limit' | 'offset'> = {},
    signal?: AbortSignal,
  ): Promise<ProjectRead[]> {
    const result = await exhaustPages((limit, offset) =>
      projectsApi.listPage({ ...params, limit, offset }, signal),
    );
    return result.items;
  },

  get(projectId: number): Promise<ProjectRead> {
    return apiRequest<ProjectRead>(`/projects/${projectId}`);
  },

  create(payload: ProjectCreate): Promise<ProjectRead> {
    return apiRequest<ProjectRead>('/projects', {
      method: 'POST',
      body: payload,
    });
  },

  update(projectId: number, payload: ProjectUpdate): Promise<ProjectRead> {
    return apiRequest<ProjectRead>(`/projects/${projectId}`, {
      method: 'PATCH',
      body: payload,
    });
  },
};

export const membersApi = {
  async listPage(
    projectId: number,
    params: PaginationParams = {},
    signal?: AbortSignal,
  ): Promise<MembershipList> {
    const query = buildQuery({
      limit: params.limit,
      offset: params.offset,
    });
    const path = `/projects/${projectId}/members${query}`;
    const raw = await apiRequest<unknown>(path, { signal });
    return validatePaginatedResponse(raw, path, validateMembershipRead);
  },

  async list(projectId: number, signal?: AbortSignal): Promise<MembershipRead[]> {
    const result = await exhaustPages((limit, offset) =>
      membersApi.listPage(projectId, { limit, offset }, signal),
    );
    return result.items;
  },

  add(projectId: number, payload: MembershipCreate): Promise<MembershipRecord> {
    return apiRequest<MembershipRecord>(`/projects/${projectId}/members`, {
      method: 'POST',
      body: payload,
    });
  },
};

export interface ListSprintsParams extends PaginationParams {
  status?: SprintStatus;
  order_by?: SprintOrderBy;
  order?: SortOrder;
}

export const sprintsApi = {
  async list(projectId: number, params: ListSprintsParams = {}): Promise<SprintList> {
    const query = buildQuery({
      limit: params.limit,
      offset: params.offset,
      status: params.status,
      order_by: params.order_by,
      order: params.order,
    });
    const path = `/projects/${projectId}/sprints${query}`;
    const raw = await apiRequest<unknown>(path);
    return validatePaginatedResponse(raw, path, validateSprintRead);
  },

  async listAll(projectId: number): Promise<{ items: SprintRead[]; total: number; complete: boolean }> {
    const result = await exhaustPages((limit, offset) =>
      sprintsApi.list(projectId, {
        limit,
        offset,
        order_by: 'created_at',
        order: 'desc',
      }),
    );
    return {
      items: result.items,
      total: result.total,
      complete: result.complete,
    };
  },

  get(projectId: number, sprintId: number): Promise<SprintRead> {
    return apiRequest<SprintRead>(`/projects/${projectId}/sprints/${sprintId}`);
  },

  create(projectId: number, payload: SprintCreate): Promise<SprintRead> {
    return apiRequest<SprintRead>(`/projects/${projectId}/sprints`, {
      method: 'POST',
      body: payload,
    });
  },

  update(projectId: number, sprintId: number, payload: SprintUpdate): Promise<SprintRead> {
    return apiRequest<SprintRead>(`/projects/${projectId}/sprints/${sprintId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  delete(projectId: number, sprintId: number): Promise<void> {
    return apiRequest<void>(`/projects/${projectId}/sprints/${sprintId}`, {
      method: 'DELETE',
    });
  },
};

export interface ListTasksParams extends PaginationParams {
  status?: TaskStatus;
  priority?: TaskPriority;
  sprint_id?: number;
  assignee_id?: number;
  unassigned?: boolean;
  backlog?: boolean;
  overdue?: boolean;
  search?: string;
  order_by?: TaskOrderBy;
  order?: SortOrder;
}

export interface AllTasksResult {
  items: TaskRead[];
  total: number;
  complete: boolean;
  pagesFetched: number;
}

export const tasksApi = {
  async listPage(
    projectId: number,
    params: ListTasksParams = {},
    signal?: AbortSignal,
  ): Promise<TaskList> {
    const trimmedSearch = params.search?.trim();
    const query = buildQuery({
      status: params.status,
      priority: params.priority,
      sprint_id: params.sprint_id,
      assignee_id: params.assignee_id,
      unassigned: params.unassigned,
      backlog: params.backlog,
      overdue: params.overdue,
      search: trimmedSearch || undefined,
      order_by: params.order_by,
      order: params.order,
      limit: params.limit,
      offset: params.offset,
    });
    const path = `/projects/${projectId}/tasks${query}`;
    const raw = await apiRequest<unknown>(path, { signal });
    return validatePaginatedResponse(raw, path, validateTaskRead);
  },

  async list(
    projectId: number,
    params: ListTasksParams = {},
    signal?: AbortSignal,
  ): Promise<TaskRead[]> {
    const page = await tasksApi.listPage(projectId, params, signal);
    return page.items;
  },

  /**
   * Iteratively fetches all paginated task pages (100 per page) using the
   * paginated backend response envelope.
   */
  async listAll(
    projectId: number,
    filters: Omit<ListTasksParams, 'limit' | 'offset'> = {},
    signal?: AbortSignal,
  ): Promise<AllTasksResult> {
    return exhaustPages((limit, offset) =>
      tasksApi.listPage(projectId, { ...filters, limit, offset }, signal),
    );
  },

  get(projectId: number, taskId: number): Promise<TaskRead> {
    return apiRequest<TaskRead>(`/projects/${projectId}/tasks/${taskId}`);
  },

  create(projectId: number, payload: TaskCreate): Promise<TaskRead> {
    return apiRequest<TaskRead>(`/projects/${projectId}/tasks`, {
      method: 'POST',
      body: payload,
    });
  },

  update(projectId: number, taskId: number, payload: TaskUpdate): Promise<TaskRead> {
    return apiRequest<TaskRead>(`/projects/${projectId}/tasks/${taskId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  assign(projectId: number, taskId: number, payload: TaskAssign): Promise<TaskRead> {
    return apiRequest<TaskRead>(`/projects/${projectId}/tasks/${taskId}/assignee`, {
      method: 'PATCH',
      body: payload,
    });
  },

  assignSprint(projectId: number, taskId: number, payload: TaskSprintAssign): Promise<TaskRead> {
    // Backend route explicitly defines trailing slash: /{project_id}/tasks/{task_id}/sprint/
    return apiRequest<TaskRead>(`/projects/${projectId}/tasks/${taskId}/sprint/`, {
      method: 'PATCH',
      body: payload,
    });
  },

  delete(projectId: number, taskId: number): Promise<TaskRead> {
    return apiRequest<TaskRead>(`/projects/${projectId}/tasks/${taskId}`, {
      method: 'DELETE',
    });
  },
};

export interface ListActivityParams extends PaginationParams {
  order?: SortOrder;
}

export const activityApi = {
  async listPage(
    projectId: number,
    taskId: number,
    params: ListActivityParams = {},
    signal?: AbortSignal,
  ): Promise<TaskActivityLogList> {
    const query = buildQuery({
      limit: params.limit,
      offset: params.offset,
      order: params.order,
    });
    const path = `/projects/${projectId}/tasks/${taskId}/activity${query}`;
    const raw = await apiRequest<unknown>(path, { signal });
    return validatePaginatedResponse(raw, path, validateTaskActivityLogRead);
  },

  async list(
    projectId: number,
    taskId: number,
    params: Omit<ListActivityParams, 'limit' | 'offset'> = {},
    signal?: AbortSignal,
  ): Promise<TaskActivityLogRead[]> {
    const result = await exhaustPages((limit, offset) =>
      activityApi.listPage(projectId, taskId, { ...params, limit, offset }, signal),
    );
    return result.items;
  },
};

export interface ListCommentsParams extends PaginationParams {
  parent_id?: number;
}

export const commentsApi = {
  async list(
    projectId: number,
    taskId: number,
    params: ListCommentsParams = {},
  ): Promise<CommentList> {
    const query = buildQuery({
      parent_id: params.parent_id,
      limit: params.limit,
      offset: params.offset,
    });
    const path = `/projects/${projectId}/tasks/${taskId}/comments${query}`;
    const raw = await apiRequest<unknown>(path);
    return validatePaginatedResponse(raw, path, validateCommentRead);
  },

  create(projectId: number, taskId: number, payload: CommentCreate): Promise<CommentRecord> {
    return apiRequest<CommentRecord>(`/projects/${projectId}/tasks/${taskId}/comments`, {
      method: 'POST',
      body: payload,
    });
  },

  update(
    projectId: number,
    taskId: number,
    commentId: number,
    payload: CommentUpdate,
  ): Promise<CommentRecord> {
    return apiRequest<CommentRecord>(
      `/projects/${projectId}/tasks/${taskId}/comments/${commentId}`,
      {
        method: 'PATCH',
        body: payload,
      },
    );
  },

  delete(projectId: number, taskId: number, commentId: number): Promise<void> {
    return apiRequest<void>(`/projects/${projectId}/tasks/${taskId}/comments/${commentId}`, {
      method: 'DELETE',
    });
  },
};
