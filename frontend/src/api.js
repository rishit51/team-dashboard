// Centralized API Client for Team Dashboard

const API_BASE = ''; // Uses relative URLs configured with Vite proxy

class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

// Token management
export const tokenStorage = {
  get: () => localStorage.getItem('teamflow_token'),
  set: (token) => localStorage.setItem('teamflow_token', token),
  clear: () => {
    localStorage.removeItem('teamflow_token');
    localStorage.removeItem('teamflow_user');
  },
  getUser: () => {
    const raw = localStorage.getItem('teamflow_user');
    try {
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  setUser: (user) => localStorage.setItem('teamflow_user', JSON.stringify(user)),
};

// Generic request wrapper
async function request(endpoint, options = {}) {
  const token = tokenStorage.get();
  const headers = {
    ...options.headers,
  };

  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let body = options.body;
  if (body && typeof body === 'object' && !(body instanceof URLSearchParams)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
    body,
  });

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    let errorMessage = 'An unexpected error occurred';
    if (typeof data === 'object' && data !== null) {
      if (typeof data.detail === 'string') {
        errorMessage = data.detail;
      } else if (Array.isArray(data.detail)) {
        errorMessage = data.detail.map((err) => `${err.loc?.slice(-1)[0] || 'field'}: ${err.msg}`).join(', ');
      }
    } else if (typeof data === 'string' && data) {
      errorMessage = data;
    }

    if (response.status === 401) {
      tokenStorage.clear();
      window.dispatchEvent(new CustomEvent('teamflow_unauthorized'));
    }

    throw new ApiError(errorMessage, response.status, data);
  }

  return data;
}

export const api = {
  auth: {
    login: async (email, password) => {
      const params = new URLSearchParams();
      params.append('username', email);
      params.append('password', password);

      const res = await request('/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      });

      if (res && res.access_token) {
        tokenStorage.set(res.access_token);
        tokenStorage.setUser({ email });
      }
      return res;
    },

    register: async (email, password,name) => {
      return await request('/auth/register', {
        method: 'POST',
        body: { email, password ,name},
      });
    },

    logout: async () => {
      try {
        await request('/auth/logout', { method: 'POST' });
      } catch (err) {
        console.warn('Backend logout failed:', err);
      } finally {
        tokenStorage.clear();
      }
    },
  },

  projects: {
    list: async () => {
      return await request('/projects', { method: 'GET' });
    },

    create: async ({ name, description }) => {
      return await request('/projects', {
        method: 'POST',
        body: { name, description },
      });
    },
  },

  members: {
    list: async (projectId) => {
      return await request(`/projects/${projectId}/members`, { method: 'GET' });
    },

    add: async (projectId, { email, role }) => {
      return await request(`/projects/${projectId}/members`, {
        method: 'POST',
        body: { email, role },
      });
    },
  },

  tasks: {
    list: async (projectId, params = {}) => {
      const search = new URLSearchParams();
      if (params.status) search.append('status', params.status);
      if (params.priority) search.append('priority', params.priority);
      if (params.sprint_id) search.append('sprint_id', params.sprint_id);
      if (params.limit !== undefined) search.append('limit', params.limit);
      if (params.offset !== undefined) search.append('offset', params.offset);

      const query = search.toString();
      const url = `/projects/${projectId}/tasks${query ? `?${query}` : ''}`;
      return await request(url, { method: 'GET' });
    },

    get: async (projectId, taskId) => {
      return await request(`/projects/${projectId}/tasks/${taskId}`, { method: 'GET' });
    },

    create: async (projectId, taskData) => {
      const payload = {
        title: taskData.title,
        description: taskData.description || null,
        priority: taskData.priority || 'MEDIUM',
        story_points: taskData.story_points !== '' && taskData.story_points != null ? Number(taskData.story_points) : null,
        sprint_id: taskData.sprint_id ? Number(taskData.sprint_id) : null,
        due_date: taskData.due_date || null,
      };
      return await request(`/projects/${projectId}/tasks`, {
        method: 'POST',
        body: payload,
      });
    },

    update: async (projectId, taskId, updates) => {
      return await request(`/projects/${projectId}/tasks/${taskId}`, {
        method: 'PATCH',
        body: updates,
      });
    },

    assign: async (projectId, taskId, assigneeId) => {
      return await request(`/projects/${projectId}/tasks/${taskId}/assignee`, {
        method: 'PATCH',
        body: { assignee_id: assigneeId !== '' && assigneeId != null ? Number(assigneeId) : null },
      });
    },

    assignSprint: async (projectId, taskId, sprintId) => {
      return await request(`/projects/${projectId}/tasks/${taskId}/sprint/`, {
        method: 'PATCH',
        body: { sprint_id: sprintId !== null && sprintId !== undefined && sprintId !== '' ? Number(sprintId) : null },
      });
    },

    delete: async (projectId, taskId) => {
      return await request(`/projects/${projectId}/tasks/${taskId}`, {
        method: 'DELETE',
      });
    },

    getActivity: async (projectId, taskId) => {
      return await request(`/projects/${projectId}/tasks/${taskId}/activity`, {
        method: 'GET',
      });
    },
  },

  sprints: {
    list: async (projectId, params = {}) => {
      const search = new URLSearchParams();
      if (params.status) search.append('status', params.status);
      if (params.order_by) search.append('order_by', params.order_by);
      if (params.order) search.append('order', params.order);
      if (params.limit !== undefined) search.append('limit', params.limit);
      if (params.offset !== undefined) search.append('offset', params.offset);

      const query = search.toString();
      const url = `/projects/${projectId}/sprints${query ? `?${query}` : ''}`;
      return await request(url, { method: 'GET' });
    },

    get: async (projectId, sprintId) => {
      return await request(`/projects/${projectId}/sprints/${sprintId}`, { method: 'GET' });
    },

    create: async (projectId, { name, start_date, end_date }) => {
      const payload = {
        name,
        start_date: start_date || null,
        end_date: end_date || null,
      };
      return await request(`/projects/${projectId}/sprints`, {
        method: 'POST',
        body: payload,
      });
    },

    update: async (projectId, sprintId, updates) => {
      return await request(`/projects/${projectId}/sprints/${sprintId}`, {
        method: 'PATCH',
        body: updates,
      });
    },

    delete: async (projectId, sprintId) => {
      return await request(`/projects/${projectId}/sprints/${sprintId}`, {
        method: 'DELETE',
      });
    },
  },
};
