import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

function renderAt(initialEntries: string[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={initialEntries}>
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('Authentication and route preservation', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('redirects unauthenticated deep link to login with next param and returns after login', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/auth/login') {
        return Promise.resolve(
          new Response(JSON.stringify({ access_token: 'tok-1', token_type: 'bearer' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url === '/api/projects') {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (url === '/api/projects/3') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 3,
              name: 'Alpha',
              description: 'Desc',
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url === '/api/projects/3/members') {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 1,
                project_id: 3,
                user_id: 10,
                email: 'alex@example.com',
                name: 'Alex',
                role: 'manager',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url === '/api/projects/3/tasks/9') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 9,
              project_id: 3,
              sprint_id: null,
              title: 'Deep linked task',
              description: null,
              status: 'TODO',
              priority: 'HIGH',
              assignee_id: null,
              created_by: 10,
              story_points: 3,
              due_date: null,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
              completed_at: null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.startsWith('/api/projects/3/sprints')) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, limit: 100, offset: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.startsWith('/api/projects/3/tasks/9/comments')) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, limit: 10, offset: 0 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });

    const user = userEvent.setup();
    renderAt(['/projects/3/tasks/9']);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'pass123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Deep linked task')).toBeInTheDocument();
    });
  });

  it('handles 401 session expiry by clearing session and displaying notice on login page', async () => {
    localStorage.setItem(
      'team_dashboard_session',
      JSON.stringify({ token: 'expired-tok', email: 'alex@example.com' }),
    );
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderAt(['/projects']);

    expect(
      await screen.findByText(/Your session has expired or was signed out/i),
    ).toBeInTheDocument();
    expect(localStorage.getItem('team_dashboard_session')).toBeNull();
  });
});
