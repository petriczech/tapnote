import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { AUTH_API_LOADER, AUTH_SESSION_KEY } from '../firebase/auth.service';
import { SYNC_MARKER_PREFIX, SYNC_REMOTE_LOADER, SyncService } from '../firebase/sync.service';
import { FakeAuthApi } from '../firebase/testing/fake-auth-api';
import { FakeSyncRemote } from '../firebase/testing/fake-sync-remote';
import { createTask, Task } from '../model/task';
import { CategoriesRepository } from '../storage/categories-repository';
import { NotesRepository } from '../storage/notes-repository';
import { OutboxRepository } from '../storage/outbox-repository';
import { TasksRepository } from '../storage/tasks-repository';
import { InMemoryCategoriesRepository } from '../storage/testing/in-memory-categories-repository';
import { InMemoryNotesRepository } from '../storage/testing/in-memory-notes-repository';
import { InMemoryOutboxRepository } from '../storage/testing/in-memory-outbox-repository';
import { InMemoryTasksRepository } from '../storage/testing/in-memory-tasks-repository';
import { CATCH_UP_LIMIT_MS, WidgetBridge, WidgetSync, WidgetToggle } from './widget-sync';

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn() } }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: vi.fn(() => true) },
  registerPlugin: () => ({ sync: vi.fn(), takeToggles: vi.fn(), hasToggles: vi.fn() }),
}));

const UID = 'uid-1';
const OLD = '2026-10-20T10:00:00.000Z';
const NEWER = '2026-10-22T10:00:00.000Z';
const TICK = '2026-10-23T08:00:00.000Z';

// Odškrtnutí ve widgetu nad místními daty, která zaostávají za úpravou z jiného zařízení (skutečná SyncService)
describe('WidgetSync with changes from another device', () => {
  let remote: FakeSyncRemote;
  let tasks: InMemoryTasksRepository;
  let queue: WidgetToggle[];

  const local: Task = { ...createTask('a', 'Starý název', OLD), dueDate: '2026-10-20' };

  function create(user: { uid: string; email: string } | null = { uid: UID, email: 'petr@example.com' }): WidgetSync {
    TestBed.configureTestingModule({
      providers: [
        { provide: AUTH_API_LOADER, useValue: () => Promise.resolve(new FakeAuthApi(user)) },
        { provide: SYNC_REMOTE_LOADER, useValue: () => Promise.resolve(() => remote) },
        { provide: NotesRepository, useValue: new InMemoryNotesRepository() },
        { provide: TasksRepository, useValue: tasks },
        { provide: CategoriesRepository, useValue: new InMemoryCategoriesRepository() },
        { provide: OutboxRepository, useValue: new InMemoryOutboxRepository() },
      ],
    });
    return TestBed.inject(WidgetSync);
  }

  beforeEach(async () => {
    localStorage.setItem(AUTH_SESSION_KEY, '1');
    localStorage.setItem(SYNC_MARKER_PREFIX + UID, JSON.stringify({ initialized: true, cursors: {} }));
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    remote = new FakeSyncRemote();
    tasks = new InMemoryTasksRepository();
    await tasks.put(local);
    // Fronta odškrtnutí v nativním úložišti: takeToggles ji vyprázdní
    queue = [{ id: 'a', done: true, at: TICK }];
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(WidgetBridge.sync).mockResolvedValue();
    vi.mocked(WidgetBridge.hasToggles).mockImplementation(async () => ({ value: queue.length > 0 }));
    vi.mocked(WidgetBridge.takeToggles).mockImplementation(async () => ({ toggles: queue.splice(0) }));
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('completes the newer version of the task instead of overwriting it after a cold start', async () => {
    remote.serverWrite('tasks', { ...local, title: 'Nový název', dueDate: '2026-11-05', updatedAt: NEWER } as Task);
    const widget = create();

    await widget.refresh();

    expect(await tasks.get('a')).toMatchObject({ title: 'Nový název', dueDate: '2026-11-05', done: true, completedAt: TICK });
  });

  it('keeps a task trashed on another device in the trash', async () => {
    remote.serverWrite('tasks', { ...local, deletedAt: NEWER, updatedAt: NEWER } as Task);

    await create().refresh();

    expect((await tasks.get('a'))?.deletedAt).toBe(NEWER);
  });

  it('does not bring back a task deleted permanently on another device', async () => {
    remote.serverWrite('tasks', { id: 'a', deleted: true, updatedAt: NEWER });

    await create().refresh();

    expect(await tasks.get('a')).toBeUndefined();
  });

  it('catches up after a return when the listeners missed a change in the background', async () => {
    const widget = create();
    queue = [];
    const sync = TestBed.inject(SyncService);
    TestBed.tick();
    await vi.waitFor(() => expect(sync.state()).toBe('idle'));
    // Spojení na pozadí vypadlo: posluchač změnu ze serveru nedostal
    remote.offline = true;
    remote.serverWrite('tasks', { ...local, title: 'Nový název', updatedAt: NEWER } as Task);
    remote.offline = false;
    queue = [{ id: 'a', done: true, at: TICK }];

    await widget.refresh();

    expect(await tasks.get('a')).toMatchObject({ title: 'Nový název', done: true });
  });

  it('catches up after a return when the synchronization failed and waits for a retry', async () => {
    const widget = create();
    queue = [];
    const sync = TestBed.inject(SyncService);
    TestBed.tick();
    await vi.waitFor(() => expect(sync.state()).toBe('idle'));
    remote.failListener('tasks', { code: 'unavailable' });
    expect(sync.state()).toBe('offline');
    remote.serverWrite('tasks', { ...local, title: 'Nový název', updatedAt: NEWER } as Task);
    queue = [{ id: 'a', done: true, at: TICK }];

    await widget.refresh();

    expect(await tasks.get('a')).toMatchObject({ title: 'Nový název', done: true });
  });

  it('keeps the tick in the native queue while waiting and applies it when the server does not answer', async () => {
    vi.useFakeTimers();
    remote.holdSnapshots = true;
    const widget = create();
    let applied = 0;
    widget.applied.subscribe(() => applied++);

    const refreshed = widget.refresh();
    await vi.advanceTimersByTimeAsync(CATCH_UP_LIMIT_MS - 1);
    expect(queue).toHaveLength(1);
    expect(applied).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    await refreshed;
    expect(await tasks.get('a')).toMatchObject({ done: true, completedAt: TICK });
    expect(applied).toBe(1);
  });

  it('leaves the queue to the latest return when an older one runs out of time', async () => {
    vi.useFakeTimers();
    remote.holdSnapshots = true;
    const widget = create();

    const first = widget.refresh();
    await vi.advanceTimersByTimeAsync(CATCH_UP_LIMIT_MS / 2);
    const second = widget.refresh();
    await vi.advanceTimersByTimeAsync(CATCH_UP_LIMIT_MS / 2);
    await first;
    expect(queue).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(CATCH_UP_LIMIT_MS / 2);
    await second;
    expect(queue).toHaveLength(0);
    expect((await tasks.get('a'))?.done).toBe(true);
  });
});
