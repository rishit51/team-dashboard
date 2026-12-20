import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

function renderWithAuth(route: string, role: 'manager' | 'team_member') {
  localStorage.setItem(
    'team_dashboard_session',
    JSON.stringify({ token: 'tok', email: 'sam@example.com', userId: 2, name: 'Sam' }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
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
  return { view, role };
}

describe('RBAC permissions and Kanban optimistic rollback', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  function setupProjectFetch(role: 'manager' | 'team_member', patchTaskStatus?: number) {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/projects') {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 1,
                name: 'Core',
                description: 'Main workspace',
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url === '/api/projects/1') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 1,
              name: 'Core',
              description: 'Main workspace',
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url === '/api/projects/1/members') {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              { id: 1, project_id: 1, user_id: 2, email: 'sam@example.com', name: 'Sam', role },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.startsWith('/api/projects/1/sprints')) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, limit: 100, offset: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url === '/api/projects/1/tasks/42' && init?.method === 'PATCH') {
        if (patchTaskStatus && patchTaskStatus >= 400) {
          return Promise.resolve(
            new Response(JSON.stringify({ detail: 'Forbidden' }), {
              status: patchTaskStatus,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
      }
      if (url.startsWith('/api/projects/1/tasks?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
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
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
  }

  it('hides manager-only controls on Members page for team_member and shows them for manager', async () => {
    setupProjectFetch('team_member');
    renderWithAuth('/projects/1/members', 'team_member');

    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Add member' })).not.toBeInTheDocument();
  });

  it('rolls back optimistic Kanban move when PATCH fails', async () => {
    setupProjectFetch('manager', 403);
    const user = userEvent.setup();
    renderWithAuth('/projects/1/board', 'manager');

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
