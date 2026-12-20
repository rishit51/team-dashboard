import { apiRequest } from './client';
import type {
  CommentCreate,
  CommentList,
  CommentRecord,
  CommentUpdate,
  LoginResponse,
  MembershipCreate,
  MembershipRead,
  MembershipRecord,
  ProjectCreate,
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
  TaskActivityLogRead,
  TaskAssign,
  TaskCreate,
  TaskPriority,
  TaskRead,
  TaskSprintAssign,
  TaskStatus,
  TaskUpdate,
  UserRead,
} from '../types/api';

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      sp.set(key, String(value));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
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
};

export const projectsApi = {
  list(): Promise<ProjectRead[]> {
    return apiRequest<ProjectRead[]>('/projects');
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
  list(projectId: number): Promise<MembershipRead[]> {
    return apiRequest<MembershipRead[]>(`/projects/${projectId}/members`);
  },

  add(projectId: number, payload: MembershipCreate): Promise<MembershipRecord> {
    return apiRequest<MembershipRecord>(`/projects/${projectId}/members`, {
      method: 'POST',
      body: payload,
    });
  },
};

export interface ListSprintsParams {
  limit?: number;
  offset?: number;
  status?: SprintStatus;
  order_by?: SprintOrderBy;
  order?: SortOrder;
}

export const sprintsApi = {
  list(projectId: number, params: ListSprintsParams = {}): Promise<SprintList> {
    const query = buildQuery({
      limit: params.limit,
      offset: params.offset,
      status: params.status,
      order_by: params.order_by,
      order: params.order,
    });
    return apiRequest<SprintList>(`/projects/${projectId}/sprints${query}`);
  },

  async listAll(projectId: number): Promise<{ items: SprintRead[]; total: number; complete: boolean }> {
    const limit = 100;
    let offset = 0;
    const all: SprintRead[] = [];
    let total = 0;

    while (true) {
      const page = await sprintsApi.list(projectId, {
        limit,
        offset,
        order_by: 'created_at',
        order: 'desc',
      });
      all.push(...page.items);
      total = page.total;
      if (all.length >= page.total || page.items.length < limit) {
        break;
      }
      offset += limit;
    }

    return { items: all, total, complete: all.length >= total };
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

export interface ListTasksParams {
  status?: TaskStatus;
  priority?: TaskPriority;
  sprint_id?: number;
  limit?: number;
  offset?: number;
}

export interface AllTasksResult {
  items: TaskRead[];
  complete: boolean;
  pagesFetched: number;
}

export const tasksApi = {
  list(projectId: number, params: ListTasksParams = {}, signal?: AbortSignal): Promise<TaskRead[]> {
    const query = buildQuery({
      status: params.status,
      priority: params.priority,
      sprint_id: params.sprint_id,
      limit: params.limit,
      offset: params.offset,
    });
    return apiRequest<TaskRead[]>(`/projects/${projectId}/tasks${query}`, { signal });
  },

  /**
   * Iteratively fetches all paginated task pages (100 per page) because
   * GET /projects/{id}/tasks does not return a total count.
   */
  async listAll(
    projectId: number,
    filters: Omit<ListTasksParams, 'limit' | 'offset'> = {},
    signal?: AbortSignal,
  ): Promise<AllTasksResult> {
    const pageSize = 100;
    let offset = 0;
    let pagesFetched = 0;
    const all: TaskRead[] = [];

    while (true) {
      const page = await tasksApi.list(
        projectId,
        {
          ...filters,
          limit: pageSize,
          offset,
        },
        signal,
      );
      pagesFetched += 1;
      all.push(...page);
      if (page.length < pageSize) {
        return { items: all, complete: true, pagesFetched };
      }
      offset += pageSize;
    }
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

export const activityApi = {
  list(projectId: number, taskId: number): Promise<TaskActivityLogRead[]> {
    return apiRequest<TaskActivityLogRead[]>(`/projects/${projectId}/tasks/${taskId}/activity`);
  },
};

export interface ListCommentsParams {
  parent_id?: number;
  limit?: number;
  offset?: number;
}

export const commentsApi = {
  list(projectId: number, taskId: number, params: ListCommentsParams = {}): Promise<CommentList> {
    const query = buildQuery({
      parent_id: params.parent_id,
      limit: params.limit,
      offset: params.offset,
    });
    return apiRequest<CommentList>(`/projects/${projectId}/tasks/${taskId}/comments${query}`);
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
