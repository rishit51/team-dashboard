import type { ListProjectsParams, ListSprintsParams, ListTasksParams } from './endpoints';

export const queryKeys = {
  auth: {
    me: ['auth', 'me'] as const,
  },
  projects: {
    all: ['projects'] as const,
    list: (params: ListProjectsParams = {}) => ['projects', 'list', params] as const,
    detail: (projectId: number) => ['projects', projectId] as const,
  },
  members: {
    list: (projectId: number) => ['projects', projectId, 'members'] as const,
  },
  sprints: {
    all: (projectId: number) => ['projects', projectId, 'sprints'] as const,
    list: (projectId: number, params: ListSprintsParams) =>
      ['projects', projectId, 'sprints', 'list', params] as const,
    listAll: (projectId: number) => ['projects', projectId, 'sprints', 'all'] as const,
  },
  tasks: {
    all: (projectId: number) => ['projects', projectId, 'tasks'] as const,
    listAll: (projectId: number, filters: Omit<ListTasksParams, 'limit' | 'offset'> = {}) =>
      ['projects', projectId, 'tasks', 'listAll', filters] as const,
    page: (projectId: number, params: ListTasksParams) =>
      ['projects', projectId, 'tasks', 'page', params] as const,
    detail: (projectId: number, taskId: number) =>
      ['projects', projectId, 'tasks', 'detail', taskId] as const,
    activity: (projectId: number, taskId: number) =>
      ['projects', projectId, 'tasks', taskId, 'activity'] as const,
    comments: (projectId: number, taskId: number, offset: number, limit: number) =>
      ['projects', projectId, 'tasks', taskId, 'comments', { offset, limit }] as const,
    replies: (projectId: number, taskId: number, parentId: number, offset: number, limit: number) =>
      ['projects', projectId, 'tasks', taskId, 'comments', parentId, 'replies', { offset, limit }] as const,
  },
};
