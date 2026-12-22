import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NicknameEditor } from '@/components/project/NicknameEditor.tsx';
import { type ProjectNicknameDto } from '@/queries/projectNicknames.ts';
import { server } from '@/test/mswUtils.ts';

vi.mock('@/shared/auth/UserContext.tsx', () => ({
  useUser: () => ({ id: 'user-1', roles: [], viewerScope: 'first' }),
}));

afterEach(cleanup);

beforeEach(() => {
  server.use(
    http.get('/api/project/nicknames/:projectNumber/edit-info', () =>
      HttpResponse.json({ updatedAt: null, updatedBy: null })
    )
  );
});

const existing: ProjectNicknameDto = {
  nickname: 'Smith startup',
  projectNumber: 'SP001',
  taskNumber: '',
};

function renderEditor({
  client = new QueryClient(),
  current = undefined as string | undefined,
  editable = ['SP001'],
  enabled = true,
  taskNumber = undefined as string | undefined,
} = {}) {
  server.use(
    http.get('/api/system/features', () =>
      HttpResponse.json({
        burndownEnabled: true,
        expenditureProgressEnabled: true,
        nicknamesEnabled: enabled,
        projectCostsEnabled: true,
        projectionsEnabled: true,
      })
    ),
    http.get('/api/project/nicknames/editable', () =>
      HttpResponse.json(editable)
    )
  );
  return render(
    <QueryClientProvider client={client}>
      <NicknameEditor
        current={current}
        officialName="Official Project Name"
        projectNumber="SP001"
        taskNumber={taskNumber}
      />
    </QueryClientProvider>
  );
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Captures PUT bodies and answers with the given status. */
function capturePuts(status = 200) {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.put('/api/project/nicknames', async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return status === 200
        ? HttpResponse.json(existing)
        : new HttpResponse(null, { status });
    })
  );
  return bodies;
}

const openEditor = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(
    await screen.findByRole('button', {
      name: /Edit (Display Name|nickname) for Official Project Name/,
    })
  );

it('renders nothing when the flag is off', async () => {
  const { container } = renderEditor({ enabled: false });
  await settle();
  expect(container).toBeEmptyDOMElement();
});

it('renders nothing when the user is not a PI or PM on the project', async () => {
  const { container } = renderEditor({ editable: ['OTHER'] });
  await settle();
  expect(container).toBeEmptyDOMElement();
});

it('saves a nickname', async () => {
  const user = userEvent.setup();
  const bodies = capturePuts();
  renderEditor();
  await openEditor(user);
  expect(
    screen.getByRole('dialog', { name: 'Edit Display Name' })
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Display name')).toHaveValue(
    'Official Project Name'
  );
  await user.type(screen.getByLabelText('Display name'), ' Updated');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  );
  expect(bodies).toEqual([
    { nickname: 'Official Project Name Updated', projectNumber: 'SP001' },
  ]);
});

it('sends the task number for a task nickname', async () => {
  const user = userEvent.setup();
  const bodies = capturePuts();
  renderEditor({ taskNumber: 'TASK01' });
  await openEditor(user);
  await user.clear(screen.getByLabelText('Task name'));
  await user.type(screen.getByLabelText('Task name'), 'Equipment{Enter}');
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0].taskNumber).toBe('TASK01');
});

it('prefills the current nickname and clears it with Use official name', async () => {
  const user = userEvent.setup();
  const bodies = capturePuts();
  renderEditor({ current: existing.nickname });
  await openEditor(user);
  expect(screen.getByLabelText('Display name')).toHaveValue('Smith startup');
  await user.click(screen.getByRole('button', { name: 'Use official name' }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0].nickname).toBe('');
});

it('keeps the official name when saving without changes', async () => {
  const user = userEvent.setup();
  const bodies = capturePuts();
  renderEditor();
  await openEditor(user);
  expect(
    screen.queryByRole('button', { name: 'Use official name' })
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toEqual({ nickname: '', projectNumber: 'SP001' });
});

it('keeps an unsaved name across a temporary membership outage and closes on a denial', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  const view = renderEditor({ client });
  const user = userEvent.setup();
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['project-nicknames', 'editable'] });
  let status = 503;
  try {
    await openEditor(user);
    const input = screen.getByLabelText('Display name');
    await user.clear(input);
    await user.type(input, 'Unsaved nickname');
    server.use(
      http.get(
        '/api/project/nicknames/editable',
        () => new HttpResponse(null, { status })
      )
    );
    await act(refresh);
    await settle();
    expect(screen.getByLabelText('Display name')).toHaveValue(
      'Unsaved nickname'
    );
    status = 403;
    await act(refresh);
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    status = 503;
    await act(refresh);
    expect(
      screen.queryByRole('button', { name: /Edit Display Name/ })
    ).not.toBeInTheDocument();
  } finally {
    view.unmount();
    client.clear();
  }
});

it('withdraws project and task editor history when saving is forbidden', async () => {
  const client = new QueryClient();
  const view = renderEditor({ client, current: existing.nickname });
  const user = userEvent.setup();
  const url = '/api/project/nicknames/SP001/edit-info';
  capturePuts(403);
  server.use(
    http.get(url, () =>
      HttpResponse.json({
        updatedAt: '2026-02-01',
        updatedBy: 'Restricted editor',
      })
    )
  );
  try {
    await openEditor(user);
    await screen.findByText(/Restricted editor/);
    const [history] = client.getQueriesData({
      queryKey: ['project-nicknames', 'edit-info'],
    });
    const task = [...history[0]];
    task[3] = 'T1';
    client.setQueryData(task, history[1]);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(client.getQueryData(task)).toBeUndefined();
    expect(client.getQueryData(history[0])).toBeUndefined();
    expect(
      screen.queryByRole('button', { name: /Edit Display Name/ })
    ).not.toBeInTheDocument();
  } finally {
    view.unmount();
    client.clear();
  }
});

it('keeps editor history hidden through an outage after a denial', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  const url = '/api/project/nicknames/SP001/edit-info';
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['project-nicknames', 'edit-info'] });
  server.use(
    http.get(url, () =>
      HttpResponse.json({
        updatedAt: '2026-12-01',
        updatedBy: 'Previous editor',
      })
    )
  );
  const view = renderEditor({ client, current: existing.nickname });
  try {
    await openEditor(userEvent.setup());
    await screen.findByText(/Previous editor/);
    const outage = vi.fn(() => new HttpResponse(null, { status: 503 }));
    server.use(
      http.get(url, () => new HttpResponse(null, { status: 403 }), {
        once: true,
      }),
      http.get(url, outage)
    );
    await act(refresh);
    expect(outage).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByText(/Previous editor/)).not.toBeInTheDocument()
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(() =>
      client.invalidateQueries({ queryKey: ['project-nicknames', 'editable'] })
    );
    await openEditor(userEvent.setup());
    await waitFor(() => expect(outage.mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByText(/Previous editor/)).not.toBeInTheDocument();
    server.use(
      http.get(url, () =>
        HttpResponse.json({
          updatedAt: '2026-12-02',
          updatedBy: 'Current editor',
        })
      )
    );
    await act(refresh);
    await screen.findByText(/Current editor/);
  } finally {
    view.unmount();
    client.clear();
  }
});

it('loads the saved name change details only when the modal opens', async () => {
  const user = userEvent.setup();
  const updatedAt = '2026-12-01T19:30:00Z';
  let calls = 0;
  server.use(
    http.get('/api/project/nicknames/SP001/edit-info', () => {
      calls += 1;
      return HttpResponse.json({ updatedAt, updatedBy: 'Morgan Reed' });
    })
  );
  renderEditor({ current: existing.nickname });
  expect(calls).toBe(0);
  await openEditor(user);
  const details = await screen.findByText(/^Last updated/);
  expect(details).toHaveTextContent('by Morgan Reed');
  expect(details.querySelector('time')).toHaveAttribute('datetime', updatedAt);
  expect(calls).toBe(1);
});

it('loads task-specific name change details', async () => {
  const user = userEvent.setup();
  let requestedTask: string | null = null;
  server.use(
    http.get('/api/project/nicknames/SP001/edit-info', ({ request }) => {
      requestedTask = new URL(request.url).searchParams.get('taskNumber');
      return HttpResponse.json({
        updatedAt: '2026-12-01T19:30:00Z',
        updatedBy: 'Task Editor',
      });
    })
  );
  renderEditor({ current: 'Equipment', taskNumber: 'TASK01' });
  await openEditor(user);
  expect(await screen.findByText(/^Last updated/)).toHaveTextContent(
    'by Task Editor'
  );
  expect(requestedTask).toBe('TASK01');
});

it('does not load or display update details before a name has been saved', async () => {
  const user = userEvent.setup();
  let calls = 0;
  server.use(
    http.get('/api/project/nicknames/SP001/edit-info', () => {
      calls += 1;
      return HttpResponse.json({ updatedAt: null, updatedBy: null });
    })
  );
  renderEditor();
  await openEditor(user);
  expect(screen.queryByText(/^Last updated/)).not.toBeInTheDocument();
  expect(calls).toBe(0);
});

it('limits input to 40 characters', async () => {
  const user = userEvent.setup();
  renderEditor();
  await openEditor(user);
  expect(screen.getByLabelText('Display name')).toHaveAttribute(
    'maxlength',
    '40'
  );
});

it('cancels without saving', async () => {
  const user = userEvent.setup();
  const bodies = capturePuts();
  renderEditor();
  await openEditor(user);
  expect(screen.getByLabelText('Display name')).toHaveFocus();
  await user.type(screen.getByLabelText('Display name'), 'Draft');
  fireEvent(
    screen.getByRole('dialog', { name: 'Edit Display Name' }),
    new Event('cancel', { cancelable: true })
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', {
      name: 'Edit Display Name for Official Project Name',
    })
  ).toHaveFocus();
  expect(bodies).toHaveLength(0);
});

it('keeps the editor open and shows an error when the save fails', async () => {
  const user = userEvent.setup();
  capturePuts(503);
  renderEditor();
  await openEditor(user);
  await user.clear(screen.getByLabelText('Display name'));
  await user.type(screen.getByLabelText('Display name'), 'Smith startup');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save nickname.'
  );
  expect(screen.getByLabelText('Display name')).toHaveValue('Smith startup');
});

it('starts fresh when it is reused for a different task', async () => {
  const user = userEvent.setup();
  const client = new QueryClient();
  const editor = (taskNumber: string) => (
    <QueryClientProvider client={client}>
      <NicknameEditor
        current={undefined}
        officialName="Official Project Name"
        projectNumber="SP001"
        taskNumber={taskNumber}
      />
    </QueryClientProvider>
  );
  const { rerender } = renderEditor({ client, taskNumber: 'TASK01' });
  await openEditor(user);
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  rerender(editor('TASK02'));

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
