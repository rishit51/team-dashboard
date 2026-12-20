import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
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

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('Authentication and route preservation', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('redirects unauthenticated deep link to login, fetches /users/me on login, and returns to deep link', async () => {
    fetchMock.mockImplementation((url: string) => {
      const { pathname } = new URL(url, 'http://localhost');
      if (pathname === '/api/auth/login') {
        return jsonResponse({ access_token: 'tok-1', token_type: 'bearer' });
      }
      if (pathname === '/api/users/me') {
        return jsonResponse({
          id: 10,
          email: 'alex@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: false,
          name: 'Alex Morgan',
        });
      }
      if (pathname === '/api/projects') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (pathname === '/api/projects/3') {
        return jsonResponse({
          id: 3,
          name: 'Alpha',
          description: 'Desc',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          archived_at: null,
        });
      }
      if (pathname === '/api/projects/3/members') {
        return jsonResponse({
          items: [
            {
              id: 1,
              project_id: 3,
              user_id: 10,
              email: 'alex@example.com',
              name: 'Alex Morgan',
              role: 'manager',
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/3/tasks/9') {
        return jsonResponse({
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
          deleted_at: null,
        });
      }
      if (pathname === '/api/projects/3/sprints') {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0 });
      }
      if (pathname === '/api/projects/3/tasks/9/comments') {
        return jsonResponse({ items: [], total: 0, limit: 10, offset: 0 });
      }
      if (pathname === '/api/projects/3/tasks/9/activity') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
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

    const meCall = fetchMock.mock.calls.find(
      ([url]) => new URL(String(url), 'http://localhost').pathname === '/api/users/me',
    );
    expect(meCall).toBeDefined();
    expect((meCall![1] as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer tok-1',
    );
    expect(
      within(screen.getByLabelText('Primary navigation')).getByText('Alex Morgan'),
    ).toBeInTheDocument();
  });

  it('hydrates user identity from /users/me when restoring a stored session', async () => {
    localStorage.setItem(
      'team_dashboard_session',
      JSON.stringify({ token: 'tok-restore', email: 'alex@example.com' }),
    );

    fetchMock.mockImplementation((url: string) => {
      const { pathname } = new URL(url, 'http://localhost');
      if (pathname === '/api/users/me') {
        return jsonResponse({
          id: 10,
          email: 'alex@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: false,
          name: 'Alex Morgan',
        });
      }
      if (pathname === '/api/projects') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    renderAt(['/projects']);

    expect(await screen.findByText('Alex Morgan')).toBeInTheDocument();

    const meCall = fetchMock.mock.calls.find(
      ([url]) => new URL(String(url), 'http://localhost').pathname === '/api/users/me',
    );
    expect(meCall).toBeDefined();
    expect((meCall![1] as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer tok-restore',
    );

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('team_dashboard_session') ?? '{}');
      expect(stored).toMatchObject({
        token: 'tok-restore',
        email: 'alex@example.com',
        userId: 10,
        name: 'Alex Morgan',
      });
    });
  });

  it('handles 401 session expiry on /users/me restore by clearing session and displaying notice on login page', async () => {
    localStorage.setItem(
      'team_dashboard_session',
      JSON.stringify({ token: 'expired-tok', email: 'alex@example.com' }),
    );
    fetchMock.mockImplementation(() => jsonResponse({ detail: 'Unauthorized' }, 401));

    renderAt(['/projects']);

    expect(
      await screen.findByText(/Your session has expired or was signed out/i),
    ).toBeInTheDocument();
    expect(localStorage.getItem('team_dashboard_session')).toBeNull();
    expect(
      fetchMock.mock.calls.some(
        ([url]) => new URL(String(url), 'http://localhost').pathname === '/api/users/me',
      ),
    ).toBe(true);
  });
});
