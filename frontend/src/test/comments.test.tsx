import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { ToastProvider } from '../components/ui/Toast';
import { ThemeProvider } from '../hooks/useTheme';

function renderCommentsRoute(sessionUser: { userId: number; name: string; email: string }) {
  localStorage.setItem(
    'team_dashboard_session',
    JSON.stringify({ token: 'tok', ...sessionUser }),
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

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('Comments, one-level replies, author-only edit, and activity envelope', () => {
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
      const parsed = new URL(url, 'http://localhost');
      const { pathname, searchParams } = parsed;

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
            { id: 2, project_id: 1, user_id: 3, email: 'lee@example.com', name: 'Lee', role: 'team_member' },
          ],
          total: 2,
          limit: 50,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/sprints') {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0 });
      }
      if (pathname === '/api/projects/1/tasks/10') {
        return jsonResponse({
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
          deleted_at: null,
        });
      }
      if (pathname === '/api/projects/1/tasks/10/activity') {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (pathname === '/api/projects/1/tasks/10/comments' && init?.method === 'POST') {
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
        return jsonResponse(newReply, 201);
      }
      if (pathname === '/api/projects/1/tasks/10/comments' && searchParams.get('parent_id') === '101') {
        return jsonResponse({
          items: repliesLoaded,
          total: repliesLoaded.length,
          limit: 10,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/tasks/10/comments') {
        return jsonResponse({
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
        });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    const user = userEvent.setup();
    renderCommentsRoute({ userId: 2, name: 'Sam', email: 'sam@example.com' });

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

  it('allows active team_member to edit only their own comments, delete any comment, and view activity envelope', async () => {
    let comments = [
      {
        id: 101,
        task_id: 10,
        author_id: 2,
        parent_id: null,
        body: 'Sam note',
        created_at: '2026-01-01T00:10:00Z',
        updated_at: '2026-01-01T00:10:00Z',
        deleted_at: null,
        author_name: 'Sam',
        reply_count: 0,
      },
      {
        id: 102,
        task_id: 10,
        author_id: 3,
        parent_id: null,
        body: 'Lee initial note',
        created_at: '2026-01-01T00:15:00Z',
        updated_at: '2026-01-01T00:15:00Z',
        deleted_at: null,
        author_name: 'Lee',
        reply_count: 0,
      },
    ];

    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, 'http://localhost');
      if (pathname === '/api/users/me') {
        return jsonResponse({
          id: 3,
          email: 'lee@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: false,
          name: 'Lee',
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
            { id: 2, project_id: 1, user_id: 3, email: 'lee@example.com', name: 'Lee', role: 'team_member' },
          ],
          total: 2,
          limit: 50,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/sprints') {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0 });
      }
      if (pathname === '/api/projects/1/tasks/10') {
        return jsonResponse({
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
          deleted_at: null,
        });
      }
      if (pathname === '/api/projects/1/tasks/10/comments/102' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        comments = comments.map((c) =>
          c.id === 102 ? { ...c, body: body.body, updated_at: '2026-01-01T00:25:00Z' } : c,
        );
        return jsonResponse(comments[1]);
      }
      if (pathname === '/api/projects/1/tasks/10/comments') {
        return jsonResponse({
          items: comments,
          total: comments.length,
          limit: 10,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/tasks/10/activity') {
        return jsonResponse({
          items: [
            {
              id: 501,
              task_id: 10,
              actor_name: 'Sam',
              action: 'CREATED',
              changes: { title: 'Audit comment thread', status: 'TODO' },
              created_at: '2026-01-01T00:00:00Z',
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    const user = userEvent.setup();
    renderCommentsRoute({ userId: 3, name: 'Lee', email: 'lee@example.com' });

    expect(await screen.findByText('Sam note')).toBeInTheDocument();
    expect(screen.getByText('Lee initial note')).toBeInTheDocument();

    // Any active project member can delete any non-deleted comment (both Sam's and Lee's)
    expect(screen.getAllByRole('button', { name: 'Delete comment' })).toHaveLength(2);
    // Only the author (Lee) can edit their own comment
    const editButtons = screen.getAllByRole('button', { name: 'Edit comment' });
    expect(editButtons).toHaveLength(1);

    await user.click(editButtons[0]!);
    const editTextarea = screen.getByLabelText('Edit comment text');
    await user.clear(editTextarea);
    await user.type(editTextarea, 'Lee edited note');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.getByText('Lee edited note')).toBeInTheDocument();
    });

    // Switch to Activity tab and verify TaskActivityLogList envelope renders
    await user.click(screen.getByRole('tab', { name: /Activity/i }));
    expect(await screen.findByText(/created this task/i)).toBeInTheDocument();
  });

  it('makes comments read-only when the project is archived', async () => {
    fetchMock.mockImplementation((url: string) => {
      const { pathname } = new URL(url, 'http://localhost');
      if (pathname === '/api/users/me') {
        return jsonResponse({
          id: 3,
          email: 'lee@example.com',
          is_active: true,
          is_superuser: false,
          is_verified: false,
          name: 'Lee',
        });
      }
      if (pathname === '/api/projects' || pathname === '/api/projects/1') {
        const proj = {
          id: 1,
          name: 'Archived Core',
          description: 'Desc',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          archived_at: '2026-01-10T00:00:00Z',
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
            { id: 2, project_id: 1, user_id: 3, email: 'lee@example.com', name: 'Lee', role: 'team_member' },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      if (pathname === '/api/projects/1/sprints') {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0 });
      }
      if (pathname === '/api/projects/1/tasks/10') {
        return jsonResponse({
          id: 10,
          project_id: 1,
          sprint_id: null,
          title: 'Archived task',
          description: null,
          status: 'TODO',
          priority: 'MEDIUM',
          assignee_id: null,
          created_by: 3,
          story_points: null,
          due_date: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          completed_at: null,
          deleted_at: null,
        });
      }
      if (pathname === '/api/projects/1/tasks/10/comments') {
        return jsonResponse({
          items: [
            {
              id: 102,
              task_id: 10,
              author_id: 3,
              parent_id: null,
              body: 'Lee archived note',
              created_at: '2026-01-01T00:15:00Z',
              updated_at: '2026-01-01T00:15:00Z',
              deleted_at: null,
              author_name: 'Lee',
              reply_count: 0,
            },
          ],
          total: 1,
          limit: 10,
          offset: 0,
        });
      }
      return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
    });

    renderCommentsRoute({ userId: 3, name: 'Lee', email: 'lee@example.com' });

    expect(await screen.findByText('Lee archived note')).toBeInTheDocument();
    expect(screen.getByText(/This project is archived\. Comments are read-only\./i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete comment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reply' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Post comment' })).not.toBeInTheDocument();
  });
});
