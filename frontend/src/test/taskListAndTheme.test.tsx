import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

describe('Task list filtering with exhaustive pagination and theme persistence', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('fetches all pages when a client-side search filter is applied so page 2 items are found', async () => {
    localStorage.setItem(
      'team_dashboard_session',
      JSON.stringify({ token: 'tok', email: 'sam@example.com', userId: 2, name: 'Sam' }),
    );

    const page1 = Array.from({ length: 100 }, (_, i) => ({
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
    }));

    const page2 = [
      {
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
      },
    ];

    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/projects' || url === '/api/projects/1') {
        const proj = {
          id: 1,
          name: 'Core',
          description: 'Desc',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        };
        return Promise.resolve(
          new Response(JSON.stringify(url === '/api/projects' ? [proj] : proj), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url === '/api/projects/1/members') {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              { id: 1, project_id: 1, user_id: 2, email: 'sam@example.com', name: 'Sam', role: 'manager' },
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
      if (url === '/api/projects/1/tasks?limit=25&offset=0') {
        return Promise.resolve(
          new Response(JSON.stringify(page1.slice(0, 25)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url === '/api/projects/1/tasks?limit=100&offset=0') {
        return Promise.resolve(
          new Response(JSON.stringify(page1), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url === '/api/projects/1/tasks?limit=100&offset=100') {
        return Promise.resolve(
          new Response(JSON.stringify(page2), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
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

    const searchInput = screen.getByLabelText('Filter project tasks by title or ID');
    await user.type(searchInput, 'Needle');

    await waitFor(() => {
      expect(screen.getByText('Needle on second page')).toBeInTheDocument();
    });
    expect(screen.getByText(/searched all 101 fetched/i)).toBeInTheDocument();

    // Appearance switcher persists theme preference
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(localStorage.getItem('team_dashboard_theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});
