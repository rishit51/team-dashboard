import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

function renderCommentsRoute() {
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
            <MemoryRouter initialEntries={['/projects/1/tasks/10']}>
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('Comments, one-level replies, and unsaved changes protection', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('supports deleted root replies, forbids nested reply buttons, and protects author edit permissions', async () => {
    let repliesLoaded = [
      {
        id: 201,
        task_id: 10,
        author_id: 3,
        parent_id: 101,
        body: 'Reply from Lee',
        created_at: '2026-01-01T01:00:00Z',
        updated_at: '2026-01-01T01:00:00Z',
        deleted_at: null,
        author_name: 'Lee',
        reply_count: 0,
      },
    ];

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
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
              { id: 2, project_id: 1, user_id: 3, email: 'lee@example.com', name: 'Lee', role: 'team_member' },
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
      if (url === '/api/projects/1/tasks/10') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 10,
              project_id: 1,
              sprint_id: null,
              title: 'Audit comment thread',
              description: 'Initial notes',
              status: 'TODO',
              priority: 'MEDIUM',
              assignee_id: null,
              created_by: 2,
              story_points: null,
              due_date: null,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
              completed_at: null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.includes('/comments') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const newReply = {
          id: 202,
          task_id: 10,
          author_id: 2,
          parent_id: body.parent_id ?? null,
          body: body.body,
          created_at: '2026-01-01T02:00:00Z',
          updated_at: '2026-01-01T02:00:00Z',
          deleted_at: null,
        };
        if (body.parent_id === 101) {
          repliesLoaded = [
            ...repliesLoaded,
            { ...newReply, author_name: 'Sam', reply_count: 0 },
          ];
        }
        return Promise.resolve(
          new Response(JSON.stringify(newReply), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.includes('parent_id=101')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: repliesLoaded,
              total: repliesLoaded.length,
              limit: 10,
              offset: 0,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.startsWith('/api/projects/1/tasks/10/comments')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: 101,
                  task_id: 10,
                  author_id: 3,
                  parent_id: null,
                  body: 'Comment deleted',
                  created_at: '2026-01-01T00:10:00Z',
                  updated_at: '2026-01-01T00:20:00Z',
                  deleted_at: '2026-01-01T00:20:00Z',
                  author_name: 'Lee',
                  reply_count: repliesLoaded.length,
                },
              ],
              total: 1,
              limit: 10,
              offset: 0,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });

    const user = userEvent.setup();
    renderCommentsRoute();

    // Deleted root placeholder is shown without Edit/Delete controls
    expect(await screen.findByText('Comment deleted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete comment' })).not.toBeInTheDocument();

    // Expand replies on the deleted root
    await user.click(screen.getByRole('button', { name: /1 reply/i }));
    expect(await screen.findByText('Reply from Lee')).toBeInTheDocument();

    // Manager (Sam) can delete Lee's reply, but cannot edit Lee's reply
    expect(screen.getByRole('button', { name: 'Delete reply' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit reply' })).not.toBeInTheDocument();

    // Only 1 Reply button exists (on the root comment, NOT on replies)
    const replyButtons = screen.getAllByRole('button', { name: 'Reply' });
    expect(replyButtons).toHaveLength(1);

    // Post a new reply to the deleted root
    await user.click(replyButtons[0]!);
    await user.type(screen.getByLabelText('Reply text'), 'Follow-up on deleted thread');
    await user.click(screen.getByRole('button', { name: 'Post reply' }));

    await waitFor(() => {
      expect(screen.getByText('Follow-up on deleted thread')).toBeInTheDocument();
    });

    // Unsaved changes indicator when editing task title
    const titleInput = screen.getByLabelText('Title');
    await user.type(titleInput, ' updated');
    expect(screen.getByText('You have unsaved text or story-point changes.')).toBeInTheDocument();
  });
});
