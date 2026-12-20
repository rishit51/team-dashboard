import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

function renderWithAuth(route: string) {
  localStorage.setItem(
    'team_dashboard_session',
    JSON.stringify({ token: 'tok', email: 'sam@example.com', userId: 2, name: 'Sam' }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[route]}>
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('Active-project member permissions, single-POST task creation, and Kanban optimistic rollback', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  function setupProjectFetch(
    role: 'manager' | 'team_member',
    options: { archivedAt?: string | null; patchTaskStatus?: number } = {},
  ) {
    const { archivedAt = null, patchTaskStatus } = options;
    const project = {
      id: 1,
      name: 'Core',
      description: 'Main workspace',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      archived_at: archivedAt,
    };
    const task42 = {
      id: 42,
      project_id: 1,
      sprint_id: null,
      title: 'Configure CI',
      description: null,
      status: 'TODO',
      priority: 'MEDIUM',
      assignee_id: null,
      created_by: 2,
      story_points: 5,
      due_date: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      completed_at: null,
      deleted_at: null,
    };

    let createdTask: typeof task42 | null = null;

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, 'http://localhost');

      if (pathname === '/api/users/me') {
        return jsonResponse({
          id: 2,
          email: 'sam@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: false,
          name: 'Sam',
        });
      }
      if (pathname === '/api/projects') {
        return jsonResponse({ items: [project], total: 1, limit: 50, offset: 0 });
      }
      if (pathname === '/api/projects/1') {
        return jsonResponse(project);
      }
      if (pathname === '/api/projects/1/members' && init?.method === 'POST') {
        return jsonResponse(
          { id: 9, project_id: 1, user_id: 5, role: 'team_member' },
          201,
        );
      }
      if (pathname === '/api/projects/1/members') {
        return jsonResponse({
          items: [
            { id: 1, project_id: 1, user_id: 2, email: 'sam@example.com', name: 'Sam', role },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/sprints') {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0 });
      }
      if (pathname === '/api/projects/1/tasks/42' && init?.method === 'PATCH') {
        if (patchTaskStatus && patchTaskStatus >= 400) {
          return jsonResponse({ detail: 'Forbidden' }, patchTaskStatus);
        }
        return jsonResponse({ ...task42, ...JSON.parse(String(init.body)) });
      }
      if (pathname === '/api/projects/1/tasks/42') {
        return jsonResponse(task42);
      }
      if (pathname === '/api/projects/1/tasks/77' && createdTask) {
        return jsonResponse(createdTask);
      }
      if (pathname === '/api/projects/1/tasks' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        createdTask = {
          ...task42,
          id: 77,
          title: body.title,
          status: body.status ?? 'TODO',
          priority: body.priority ?? 'MEDIUM',
          assignee_id: body.assignee_id ?? null,
        };
        return jsonResponse(createdTask, 201);
      }
      if (pathname === '/api/projects/1/tasks') {
        const items = createdTask ? [task42, createdTask] : [task42];
        return jsonResponse({ items, total: items.length, limit: 100, offset: 0 });
      }
      if (pathname.endsWith('/comments')) {
        return jsonResponse({ items: [], total: 0, limit: 10, offset: 0 });
      }
      if (pathname.endsWith('/activity')) {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });
  }

  it('allows team_member to write on active project Members and Task details', async () => {
    setupProjectFetch('team_member');
    const user = userEvent.setup();
    renderWithAuth('/projects/1/members');

    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Add member' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('User email'), 'newdev@example.com');
    await user.click(screen.getByRole('button', { name: 'Add to project' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            new URL(String(url), 'http://localhost').pathname === '/api/projects/1/members' &&
            init?.method === 'POST',
        ),
      ).toBe(true);
    });
  });

  it('creates a task with status and assignee_id in a single POST for an active team_member', async () => {
    setupProjectFetch('team_member');
    const user = userEvent.setup();
    renderWithAuth('/projects/1/board');

    await user.click(await screen.findByRole('button', { name: 'New task' }));

    await user.type(screen.getByLabelText('Title'), 'Single request task');
    await user.selectOptions(screen.getByLabelText('Initial status'), 'IN_PROGRESS');
    await user.selectOptions(screen.getByLabelText('Assignee'), '2');
    await user.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter(
        ([url, init]) =>
          new URL(String(url), 'http://localhost').pathname === '/api/projects/1/tasks' &&
          init?.method === 'POST',
      );
      expect(postCalls).toHaveLength(1);
      const sent = JSON.parse(String(postCalls[0]![1]?.body));
      expect(sent).toMatchObject({
        title: 'Single request task',
        status: 'IN_PROGRESS',
        assignee_id: 2,
      });
    });

    const followUpPatches = fetchMock.mock.calls.filter(
      ([url, init]) =>
        new URL(String(url), 'http://localhost').pathname.startsWith('/api/projects/1/tasks/') &&
        init?.method === 'PATCH',
    );
    expect(followUpPatches).toHaveLength(0);
  });

  it('disables write controls on archived projects even for managers', async () => {
    setupProjectFetch('manager', { archivedAt: '2026-01-10T00:00:00Z' });
    renderWithAuth('/projects/1/tasks/42');

    const titleInput = (await screen.findByLabelText('Title')) as HTMLInputElement;
    expect(titleInput).toBeDisabled();
    expect(screen.getByLabelText('Status')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Delete task' })).not.toBeInTheDocument();
  });

  it('rolls back optimistic Kanban move when PATCH fails', async () => {
    setupProjectFetch('manager', { patchTaskStatus: 403 });
    const user = userEvent.setup();
    renderWithAuth('/projects/1/board');

    const statusSelect = (await screen.findByLabelText(
      'Change status for task #42',
    )) as HTMLSelectElement;
    expect(statusSelect.value).toBe('TODO');

    await user.selectOptions(statusSelect, 'IN_PROGRESS');

    await waitFor(() => {
      expect(screen.getByText('Forbidden')).toBeInTheDocument();
    });
    expect(statusSelect.value).toBe('TODO');
  });
});
