import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../api/client';
import { activityApi, authApi, membersApi, projectsApi, tasksApi } from '../api/endpoints';
import { ApiError } from '../api/errors';

describe('API client and endpoints', () => {
  const fetchMock = vi.fn();
  const onUnauthorized = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    onUnauthorized.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    configureApiClient({
      getToken: () => 'opaque-token-123',
      onUnauthorized,
    });
  });

  it('sends form-encoded username and password on login without Bearer token', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: 'tok-abc', token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await authApi.login('alice@example.com', 'secret');
    expect(res.access_token).toBe('tok-abc');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/auth/login');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(init.body.toString()).toBe('username=alice%40example.com&password=secret');
  });

  it('fetches current user profile from /users/me with Bearer token', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 7,
          email: 'alice@example.com',
          name: 'Alice',
          is_active: true,
          is_superuser: false,
          is_verified: true,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const me = await authApi.me();
    expect(me).toMatchObject({ id: 7, email: 'alice@example.com', name: 'Alice' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/users/me');
    expect(init.headers.Authorization).toBe('Bearer opaque-token-123');
  });

  it('updates current user name via PATCH /users/me and changes password via POST /users/me/password (204)', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 7,
            email: 'alice@example.com',
            name: 'Alice Updated',
            is_active: true,
            is_superuser: false,
            is_verified: true,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const updated = await authApi.updateMe({ name: 'Alice Updated' });
    expect(updated.name).toBe('Alice Updated');

    const [patchUrl, patchInit] = fetchMock.mock.calls[0]!;
    expect(patchUrl).toBe('/api/users/me');
    expect(patchInit.method).toBe('PATCH');
    expect(patchInit.headers.Authorization).toBe('Bearer opaque-token-123');
    expect(JSON.parse(String(patchInit.body))).toEqual({ name: 'Alice Updated' });

    await expect(
      authApi.changePassword({
        current_password: 'old-password',
        new_password: 'new-password-123',
      }),
    ).resolves.toBeUndefined();

    const [pwUrl, pwInit] = fetchMock.mock.calls[1]!;
    expect(pwUrl).toBe('/api/users/me/password');
    expect(pwInit.method).toBe('POST');
    expect(pwInit.headers.Authorization).toBe('Bearer opaque-token-123');
    expect(JSON.parse(String(pwInit.body))).toEqual({
      current_password: 'old-password',
      new_password: 'new-password-123',
    });
  });

  it('uses the trailing slash on sprint assignment endpoint', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 5, sprint_id: 2 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await tasksApi.assignSprint(1, 5, { sprint_id: 2 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/projects/1/tasks/5/sprint/');
    expect(init.method).toBe('PATCH');
    expect(init.headers.Authorization).toBe('Bearer opaque-token-123');
  });

  it('reads paginated { items, total, limit, offset } envelopes for projects, members, and activity', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 1,
                name: 'Core',
                description: 'Main project',
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
                archived_at: null,
              },
            ],
            total: 1,
            limit: 50,
            offset: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 11,
                project_id: 1,
                user_id: 7,
                email: 'alice@example.com',
                name: 'Alice',
                role: 'team_member',
              },
            ],
            total: 1,
            limit: 50,
            offset: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 99,
                task_id: 5,
                actor_name: 'Alice',
                action: 'CREATED',
                changes: { title: 'Test' },
                created_at: '2026-01-01T00:00:00Z',
              },
            ],
            total: 1,
            limit: 50,
            offset: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const projectsPage = await projectsApi.listPage({ limit: 50, offset: 0 });
    expect(projectsPage.total).toBe(1);
    expect(projectsPage.items[0]?.name).toBe('Core');

    const membersPage = await membersApi.listPage(1, { limit: 50, offset: 0 });
    expect(membersPage.total).toBe(1);
    expect(membersPage.items[0]?.role).toBe('team_member');

    const activityPage = await activityApi.listPage(1, 5, { limit: 50, offset: 0 });
    expect(activityPage.total).toBe(1);
    expect(activityPage.items[0]?.action).toBe('CREATED');
  });

  it('rejects legacy bare array responses when a paginated envelope is required', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(projectsApi.listPage()).rejects.toMatchObject({
      status: 502,
    });
  });

  it('fetches paginated task search results via tasksApi.listPage using backend TaskList envelope', async () => {
    const envelope = {
      items: [{ id: 12, project_id: 7, title: 'OAuth login fix', status: 'IN_PROGRESS', priority: 'HIGH' }],
      total: 63,
      limit: 25,
      offset: 50,
    };
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(envelope), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const page = await tasksApi.listPage(7, {
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      search: 'oauth',
      backlog: true,
      unassigned: true,
      overdue: true,
      limit: 25,
      offset: 50,
    });

    expect(page.total).toBe(63);
    expect(page.limit).toBe(25);
    expect(page.offset).toBe(50);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.title).toBe('OAuth login fix');

    const [url, init] = fetchMock.mock.calls[0]!;
    const parsed = new URL(String(url), 'http://localhost');
    expect(parsed.pathname).toBe('/api/projects/7/tasks');
    expect(parsed.searchParams.get('status')).toBe('IN_PROGRESS');
    expect(parsed.searchParams.get('priority')).toBe('HIGH');
    expect(parsed.searchParams.get('search')).toBe('oauth');
    expect(parsed.searchParams.get('backlog')).toBe('true');
    expect(parsed.searchParams.get('unassigned')).toBe('true');
    expect(parsed.searchParams.get('overdue')).toBe('true');
    expect(parsed.searchParams.get('limit')).toBe('25');
    expect(parsed.searchParams.get('offset')).toBe('50');
    expect(init.headers.Authorization).toBe('Bearer opaque-token-123');
  });

  it('iteratively fetches all task pages using { items, total, limit, offset } envelopes', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, title: `Task ${i + 1}` }));
    const page2 = [{ id: 101, title: 'Task 101' }];

    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ items: page1, total: 101, limit: 100, offset: 0 }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ items: page2, total: 101, limit: 100, offset: 100 }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

    const result = await tasksApi.listAll(7);
    expect(result.complete).toBe(true);
    expect(result.pagesFetched).toBe(2);
    expect(result.items).toHaveLength(101);
    expect(fetchMock.mock.calls[0]![0]).toContain('limit=100&offset=0');
    expect(fetchMock.mock.calls[1]![0]).toContain('limit=100&offset=100');
  });

  it('sends status and assignee_id in a single POST on task creation', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 99,
          project_id: 1,
          title: 'Single POST task',
          status: 'IN_REVIEW',
          priority: 'HIGH',
          assignee_id: 4,
        }),
        {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const created = await tasksApi.create(1, {
      title: 'Single POST task',
      status: 'IN_REVIEW',
      assignee_id: 4,
      priority: 'HIGH',
    });

    expect(created.id).toBe(99);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/projects/1/tasks');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      title: 'Single POST task',
      status: 'IN_REVIEW',
      assignee_id: 4,
      priority: 'HIGH',
    });
  });

  it('triggers onUnauthorized on 401 and parses 422 validation errors cleanly', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(tasksApi.get(1, 2)).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          detail: [{ loc: ['body', 'story_points'], msg: 'Input should be <= 32767' }],
        }),
        {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    try {
      await tasksApi.create(1, { title: 'Test', story_points: 99999 });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.status).toBe(422);
      expect(apiErr.fieldErrors.story_points).toBe('Input should be <= 32767');
    }
  });
});
