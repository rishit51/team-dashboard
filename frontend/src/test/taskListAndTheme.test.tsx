import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('Task list server-side search/filtering via tasksApi.listPage and theme persistence', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('uses server-side search and filters via tasksApi.listPage without exhaustive client pagination, and persists theme', async () => {
    localStorage.setItem(
      'team_dashboard_session',
      JSON.stringify({ token: 'tok', email: 'sam@example.com', userId: 2, name: 'Sam' }),
    );

    const page1Slice = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      project_id: 1,
      sprint_id: null,
      title: `Routine task ${i + 1}`,
      description: null,
      status: 'TODO',
      priority: 'MEDIUM',
      assignee_id: null,
      created_by: 2,
      story_points: null,
      due_date: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      completed_at: null,
      deleted_at: null,
    }));

    const needleTask = {
      id: 101,
      project_id: 1,
      sprint_id: null,
      title: 'Needle on second page',
      description: null,
      status: 'TODO',
      priority: 'HIGH',
      assignee_id: null,
      created_by: 2,
      story_points: 2,
      due_date: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      completed_at: null,
      deleted_at: null,
    };

    fetchMock.mockImplementation((url: string) => {
      const { pathname, searchParams } = new URL(url, 'http://localhost');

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
      if (pathname === '/api/projects' || pathname === '/api/projects/1') {
        const proj = {
          id: 1,
          name: 'Core',
          description: 'Desc',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          archived_at: null,
        };
        return jsonResponse(
          pathname === '/api/projects'
            ? { items: [proj], total: 1, limit: 50, offset: 0 }
            : proj,
        );
      }
      if (pathname === '/api/projects/1/members') {
        return jsonResponse({
          items: [
            { id: 1, project_id: 1, user_id: 2, email: 'sam@example.com', name: 'Sam', role: 'manager' },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/sprints') {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0 });
      }
      if (pathname === '/api/projects/1/tasks') {
        const search = searchParams.get('search');
        const limit = Number(searchParams.get('limit') ?? 25);
        const offset = Number(searchParams.get('offset') ?? 0);

        if (search === 'Needle') {
          return jsonResponse({
            items: [needleTask],
            total: 1,
            limit,
            offset,
          });
        }

        return jsonResponse({
          items: page1Slice,
          total: 101,
          limit,
          offset,
        });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <ToastProvider>
              <MemoryRouter initialEntries={['/projects/1/tasks']}>
                <AppRoutes />
              </MemoryRouter>
            </ToastProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Routine task 1')).toBeInTheDocument();

    const searchInput = screen.getByLabelText(/Filter project tasks|Search tasks/i);
    await user.type(searchInput, 'Needle');

    await waitFor(() => {
      expect(screen.getByText('Needle on second page')).toBeInTheDocument();
    });
    expect(screen.getByText(/Showing 1–1 of 1 task/i)).toBeInTheDocument();

    const taskRequests = fetchMock.mock.calls
      .map(([url]) => new URL(String(url), 'http://localhost'))
      .filter((u) => u.pathname === '/api/projects/1/tasks');

    expect(
      taskRequests.some((u) => u.searchParams.get('search') === 'Needle'),
    ).toBe(true);
    expect(
      taskRequests.some((u) => u.searchParams.get('limit') === '100'),
    ).toBe(false);

    // Server-side filters send backlog, unassigned, and overdue params
    await user.clear(searchInput);
    await user.selectOptions(screen.getByLabelText('Filter by sprint'), 'backlog');
    await user.selectOptions(screen.getByLabelText('Filter by assignee'), 'unassigned');
    await user.click(screen.getByLabelText('Overdue only'));

    await waitFor(() => {
      const filteredCalls = fetchMock.mock.calls
        .map(([url]) => new URL(String(url), 'http://localhost'))
        .filter((u) => u.pathname === '/api/projects/1/tasks');
      expect(
        filteredCalls.some(
          (u) =>
            u.searchParams.get('backlog') === 'true' &&
            u.searchParams.get('unassigned') === 'true' &&
            u.searchParams.get('overdue') === 'true',
        ),
      ).toBe(true);
    });

    // Appearance switcher persists theme preference
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(localStorage.getItem('team_dashboard_theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});
