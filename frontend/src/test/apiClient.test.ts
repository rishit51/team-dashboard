import { describe, expect, it, vi, beforeEach } from 'vitest';
import { configureApiClient } from '../api/client';
import { authApi, tasksApi } from '../api/endpoints';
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

  it('iteratively fetches all task pages until fewer than 100 items remain', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, title: `Task ${i + 1}` }));
    const page2 = [{ id: 101, title: 'Task 101' }];

    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify(page1), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(page2), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const result = await tasksApi.listAll(7);
    expect(result.complete).toBe(true);
    expect(result.pagesFetched).toBe(2);
    expect(result.items).toHaveLength(101);
    expect(fetchMock.mock.calls[0]![0]).toContain('limit=100&offset=0');
    expect(fetchMock.mock.calls[1]![0]).toContain('limit=100&offset=100');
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
