import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommentBody, MentionTextarea } from '../components/tasks/CommentMentions';

function Editor({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <MentionTextarea projectId={1} aria-label="Comment" value={value} onValueChange={setValue} />
      <output data-testid="stored">{value}</output>
      <CommentBody body={value} />
    </>
  );
}

function setup(initial = '') {
  const fetchMock = vi.fn().mockImplementation((url: string) => {
    const { pathname } = new URL(url, 'http://localhost');
    if (pathname === '/api/projects/1/members') {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              { id: 1, project_id: 1, user_id: 3, name: 'Lee Smith', email: 'lee@example.com', role: 'team_member' },
              { id: 2, project_id: 1, user_id: 4, name: 'Lee Smith', email: 'other@example.com', role: 'manager' },
            ],
            total: 2,
            limit: 50,
            offset: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify({ items: [], total: 0, limit: 50, offset: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Editor initial={initial} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Project member mentions', () => {
  it('filters members by email and inserts a readable mention with stable identity', async () => {
    const { user, fetchMock } = setup();
    await user.type(screen.getByLabelText('Comment'), 'Hi @other');
    await user.click(await screen.findByRole('option', { name: /other@example.com/ }));
    expect(screen.getByLabelText('Comment')).toHaveValue('Hi @Lee Smith ');
    expect(screen.getByTestId('stored')).toHaveTextContent('Hi @[Lee Smith](user:4)');
    expect(screen.getByText('@Lee Smith')).toHaveAttribute('data-user-id', '4');
    expect(
      fetchMock.mock.calls.some(
        ([url]) => new URL(String(url), 'http://localhost').pathname === '/api/projects/1/members',
      ),
    ).toBe(true);
  });

  it('supports keyboard selection and keeps identity when editing around mentions', async () => {
    const { user } = setup();
    const input = screen.getByLabelText('Comment');
    await user.type(input, '@Lee');
    await screen.findAllByRole('option');
    await user.keyboard('{ArrowDown}{Enter}');
    await user.type(input, 'please review');
    expect(screen.getByTestId('stored')).toHaveTextContent('@[Lee Smith](user:4) please review');
    await user.keyboard('{Control>}{Home}{/Control}');
    await user.keyboard('Hello ');
    expect(screen.getByTestId('stored')).toHaveTextContent('Hello @[Lee Smith](user:4) please review');
  });

  it('removes mention identity if its label is edited and preserves other mentions', async () => {
    const { user } = setup('@[Lee Smith](user:3) and @[Lee Smith](user:4)');
    const input = screen.getByLabelText('Comment');
    await user.click(input);
    await user.keyboard('{Home}{ArrowRight}{Delete}');
    expect(screen.getByTestId('stored')).toHaveTextContent('@ee Smith and @[Lee Smith](user:4)');
  });

  it('does not open for email addresses and dismisses suggestions with Escape', async () => {
    const { user } = setup();
    const input = screen.getByLabelText('Comment');
    await user.type(input, 'lee@example.com');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.clear(input);
    await user.type(input, '@nobody');
    expect(await screen.findByText('No matching project members.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
