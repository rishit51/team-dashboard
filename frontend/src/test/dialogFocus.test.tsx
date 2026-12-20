import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

describe('Dialog focus stability during typing', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('keeps focus inside the project name input across multiple keystrokes', async () => {
    localStorage.setItem(
      'team_dashboard_session',
      JSON.stringify({ token: 'tok', email: 'maya@example.com', userId: 1, name: 'Maya' }),
    );
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <ToastProvider>
              <MemoryRouter initialEntries={['/projects']}>
                <AppRoutes />
              </MemoryRouter>
            </ToastProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'New project' }));

    const nameInput = screen.getByLabelText('Project name');
    expect(document.activeElement).toBe(nameInput);

    await user.type(nameInput, 'Apollo Core');
    expect(nameInput).toHaveValue('Apollo Core');
    expect(document.activeElement).toBe(nameInput);

    const descInput = screen.getByLabelText(/Description/);
    await user.click(descInput);
    await user.type(descInput, 'Sprint workspace');
    expect(descInput).toHaveValue('Sprint workspace');
    expect(document.activeElement).toBe(descInput);
  });
});
