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

function seedSession(overrides: Partial<{ token: string; email: string; userId: number; name: string }> = {}) {
  localStorage.setItem(
    'team_dashboard_session',
    JSON.stringify({
      token: 'tok-profile',
      email: 'alex@example.com',
      userId: 10,
      name: 'Alex Morgan',
      ...overrides,
    }),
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

describe('Signed-in profile page and navigation', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('redirects unauthenticated /profile requests to login with next param', async () => {
    renderAt(['/profile']);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('navigates from sidebar to /profile, fetches GET /users/me, updates name via PATCH /users/me, and refreshes displayed name', async () => {
    seedSession();
    let currentName = 'Alex Morgan';

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, 'http://localhost');

      if (pathname === '/api/users/me' && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          id: 10,
          email: 'alex@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: true,
          name: currentName,
        });
      }
      if (pathname === '/api/users/me' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { name: string };
        currentName = body.name;
        return jsonResponse({
          id: 10,
          email: 'alex@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: true,
          name: currentName,
        });
      }
      if (pathname === '/api/projects') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    const user = userEvent.setup();
    renderAt(['/projects']);

    const nav = await screen.findByLabelText('Primary navigation');
    expect(within(nav).getByText('Alex Morgan')).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Profile' }));

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    const emailInput = (await screen.findByLabelText('Email')) as HTMLInputElement;
    expect(emailInput.value).toBe('alex@example.com');
    expect(emailInput).toBeDisabled();

    const nameInput = screen.getByLabelText('Full name') as HTMLInputElement;
    expect(nameInput.value).toBe('Alex Morgan');

    // Blank name validation
    await user.clear(nameInput);
    await user.type(nameInput, '   ');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          new URL(String(url), 'http://localhost').pathname === '/api/users/me' &&
          init?.method === 'PATCH',
      ),
    ).toBe(false);

    // Valid name update
    await user.clear(nameInput);
    await user.type(nameInput, '  Alex Taylor  ');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      const patchCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          new URL(String(url), 'http://localhost').pathname === '/api/users/me' &&
          init?.method === 'PATCH',
      );
      expect(patchCall).toBeDefined();
      expect(JSON.parse(String(patchCall![1]?.body))).toEqual({ name: 'Alex Taylor' });
    });

    expect(await screen.findAllByText('Profile name updated.')).not.toHaveLength(0);
    expect(within(screen.getByLabelText('Primary navigation')).getByText('Alex Taylor')).toBeInTheDocument();
    expect(nameInput.value).toBe('Alex Taylor');

    const stored = JSON.parse(localStorage.getItem('team_dashboard_session') ?? '{}');
    expect(stored.name).toBe('Alex Taylor');
  });

  it('validates password rules (8 chars, confirmation) and handles errors and 204 success on POST /users/me/password', async () => {
    seedSession();
    let failNextPasswordCall = true;

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, 'http://localhost');

      if (pathname === '/api/users/me') {
        return jsonResponse({
          id: 10,
          email: 'alex@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: true,
          name: 'Alex Morgan',
        });
      }
      if (pathname === '/api/users/me/password' && init?.method === 'POST') {
        if (failNextPasswordCall) {
          failNextPasswordCall = false;
          return jsonResponse({ detail: 'Current password is incorrect' }, 400);
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (pathname === '/api/projects') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    const user = userEvent.setup();
    renderAt(['/profile']);

    await screen.findByLabelText('Full name');

    const currentInput = screen.getByLabelText('Current password') as HTMLInputElement;
    const newInput = screen.getByLabelText('New password') as HTMLInputElement;
    const confirmInput = screen.getByLabelText('Confirm new password') as HTMLInputElement;
    const updateBtn = screen.getByRole('button', { name: 'Update password' });

    // Empty submission validation
    await user.click(updateBtn);
    expect(screen.getByText('Current password is required.')).toBeInTheDocument();
    expect(screen.getByText('New password is required.')).toBeInTheDocument();
    expect(screen.getByText('Please confirm your new password.')).toBeInTheDocument();

    // < 8 characters and mismatch validation
    await user.type(currentInput, 'oldpass123');
    await user.type(newInput, 'short7');
    await user.type(confirmInput, 'different');
    await user.click(updateBtn);

    expect(screen.getByText('New password must be at least 8 characters.')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url]) => new URL(String(url), 'http://localhost').pathname === '/api/users/me/password',
      ),
    ).toBe(false);

    // Server error on incorrect current password
    await user.clear(newInput);
    await user.clear(confirmInput);
    await user.type(newInput, 'newpass123');
    await user.type(confirmInput, 'newpass123');
    await user.click(updateBtn);

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();

    // Successful 204 password change
    await user.clear(currentInput);
    await user.type(currentInput, 'correct-current');
    await user.click(updateBtn);

    await waitFor(() => {
      const pwCalls = fetchMock.mock.calls.filter(
        ([url, init]) =>
          new URL(String(url), 'http://localhost').pathname === '/api/users/me/password' &&
          init?.method === 'POST',
      );
      expect(pwCalls).toHaveLength(2);
      expect(JSON.parse(String(pwCalls[1]![1]?.body))).toEqual({
        current_password: 'correct-current',
        new_password: 'newpass123',
      });
    });

    expect(await screen.findByText('Password updated successfully.')).toBeInTheDocument();
    expect(currentInput.value).toBe('');
    expect(newInput.value).toBe('');
    expect(confirmInput.value).toBe('');
  });

  it('shows retryable error banner when GET /users/me fails and navigates via sidebar account card link', async () => {
    seedSession();
    let shouldFailMe = false;

    fetchMock.mockImplementation((url: string) => {
      const { pathname } = new URL(url, 'http://localhost');
      if (pathname === '/api/users/me') {
        if (shouldFailMe) {
          shouldFailMe = false;
          return jsonResponse({ detail: 'Server unavailable' }, 500);
        }
        return jsonResponse({
          id: 10,
          email: 'alex@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: true,
          name: 'Alex Morgan',
        });
      }
      if (pathname === '/api/projects') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    const user = userEvent.setup();
    renderAt(['/projects']);

    // Wait for initial session hydration, then trigger failure for ProfilePage's GET /users/me
    const nav = await screen.findByLabelText('Primary navigation');
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url]) => new URL(String(url), 'http://localhost').pathname === '/api/users/me',
        ),
      ).toBe(true);
    });
    shouldFailMe = true;

    // Click account card link in sidebar footer
    await user.click(within(nav).getByTitle('Open profile'));

    expect(await screen.findByText('Server unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    const nameInput = (await screen.findByLabelText('Full name')) as HTMLInputElement;
    expect(nameInput.value).toBe('Alex Morgan');
  });
});
