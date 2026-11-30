import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, test } from 'node:test';

// Load the Vite ES module without changing the package's module configuration.
const source = await readFile(new URL('../src/api.js', import.meta.url), 'utf8');
const { api } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const originalFetch = globalThis.fetch;
const originalStorage = globalThis.localStorage;
let requests;

beforeEach(() => {
  requests = [];
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, payload: JSON.parse(options.body) });
    return {
      ok: true, status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({}),
    };
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = originalStorage;
});

for (const assignee of [null, undefined, '']) {
  test(`unassignment sends null for ${JSON.stringify(assignee)}`, async () => {
    await api.tasks.assign(1, 2, assignee);
    assert.equal(requests[0].url, '/projects/1/tasks/2/assignee');
    assert.deepEqual(requests[0].payload, { assignee_id: null });
  });
}

test('assignment converts a selected member ID to an integer', async () => {
  await api.tasks.assign(1, 2, '8');
  assert.deepEqual(requests[0].payload, { assignee_id: 8 });
});

for (const points of [0, '0', 5]) {
  test(`task creation preserves story points ${JSON.stringify(points)}`, async () => {
    await api.tasks.create(1, { title: 'Task', story_points: points });
    assert.equal(requests[0].payload.story_points, Number(points));
  });
}

for (const points of [null, undefined, '']) {
  test(`task creation sends null for absent story points ${JSON.stringify(points)}`, async () => {
    await api.tasks.create(1, { title: 'Task', story_points: points });
    assert.equal(requests[0].payload.story_points, null);
  });
}
