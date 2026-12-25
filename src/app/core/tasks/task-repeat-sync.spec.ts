import { TestBed } from '@angular/core/testing';
import { AUTH_API_LOADER, AUTH_SESSION_KEY } from '../firebase/auth.service';
import type { RemoteRecord } from '../firebase/firebase-firestore';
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
import { Completed, TaskActions } from './task-actions';

const UID = 'uid-1';
// Pondělní úkol; zařízení B je připojené, zařízení A ho dokončí offline a připojí se až potom
const WEEKLY: Task = { ...createTask('w', 'Zalít kytky', '2026-10-15T10:00:00.000Z'), dueDate: '2026-10-19', repeat: 'weekly' };
const day = (date: number) => new Date(2026, 9, date, 9).toISOString();

// Opakovaný úkol dokončený na dvou zařízeních (skutečná SyncService na zařízení A)
describe('Repeated task on two devices', () => {
  let remote: FakeSyncRemote;
  let tasks: InMemoryTasksRepository;
  let outbox: InMemoryOutboxRepository;

  const server = (id: string) => remote.docs.tasks.get(id)?.record;

  // Dokončení na daném zařízení; vrací uložené záznamy
  async function complete(repository: InMemoryTasksRepository, at: string): Promise<{ done: Task; next: Task }> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TasksRepository, useValue: repository }] });
    const { next } = (await TestBed.inject(TaskActions).complete('w', at)) as Completed;
    return { done: repository.tasks.get('w') as Task, next: next as Task };
  }

  function start(): SyncService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AUTH_API_LOADER, useValue: () => Promise.resolve(new FakeAuthApi({ uid: UID, email: 'test@example.com' })) },
        { provide: SYNC_REMOTE_LOADER, useValue: () => Promise.resolve(() => remote) },
        { provide: NotesRepository, useValue: new InMemoryNotesRepository() },
        { provide: TasksRepository, useValue: tasks },
        { provide: CategoriesRepository, useValue: new InMemoryCategoriesRepository() },
        { provide: OutboxRepository, useValue: outbox },
      ],
    });
    const sync = TestBed.inject(SyncService);
    TestBed.tick();
    return sync;
  }

  function queue(id: string, op: 'put' | 'delete' = 'put'): void {
    outbox.add({ collection: 'tasks', id, op, at: new Date().toISOString() });
  }

  // B dokončí úkol a změní další, A pak dokončí ten svůj a připojí se
  async function completeOnBoth(atB: string, changeOnB: (next: Task) => RemoteRecord, atA: string): Promise<string> {
    const other = new InMemoryTasksRepository();
    await other.put(WEEKLY);
    const onB = await complete(other, atB);
    remote.serverWrite('tasks', onB.done);
    remote.serverWrite('tasks', changeOnB(onB.next));

    const onA = await complete(tasks, atA);
    expect(onA.next.id).toBe(onB.next.id);
    queue('w');
    queue(onA.next.id);
    const sync = start();
    await vi.waitFor(() => expect(sync.state()).toBe('idle'));
    await vi.waitFor(() => expect(outbox.entries.size).toBe(0));
    return onA.next.id;
  }

  beforeEach(async () => {
    localStorage.setItem(AUTH_SESSION_KEY, '1');
    localStorage.setItem(SYNC_MARKER_PREFIX + UID, JSON.stringify({ initialized: true, cursors: {} }));
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    remote = new FakeSyncRemote();
    tasks = new InMemoryTasksRepository();
    outbox = new InMemoryOutboxRepository();
    await tasks.put(WEEKLY);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  // Změna na B je starší než dokončení na A
  it.each<[string, Partial<Task>]>([
    ['edited', { title: 'Zalít i zahradu' }],
    ['completed', { done: true, completedAt: day(20) }],
    ['trashed', { deletedAt: day(20) }],
  ])('keeps the next task already %s on the other device', async (_, changes) => {
    const id = await completeOnBoth(day(19), (next) => ({ ...next, ...changes, updatedAt: day(20) }), day(21));

    expect(tasks.tasks.get(id)).toMatchObject(changes);
    expect(server(id)).toMatchObject(changes);
  });

  it('keeps the next task deleted permanently on the other device deleted', async () => {
    const id = await completeOnBoth(day(19), ({ id }) => ({ id, deleted: true, updatedAt: day(20) }), day(21));

    expect(tasks.tasks.has(id)).toBe(false);
    expect(server(id)?.deleted).toBe(true);
  });

  it.each([
    ['later', day(19), day(28)],
    ['earlier', day(28), day(19)],
  ])('ends with the later due date everywhere when this device completed %s', async (_, atB, atA) => {
    const id = await completeOnBoth(atB, (next) => next, atA);

    expect(tasks.tasks.get(id)?.dueDate).toBe('2026-11-02');
    expect(server(id)).toMatchObject({ dueDate: '2026-11-02' });
  });

  it('keeps the next task created again after Zpět when the tombstone of the first one arrives', async () => {
    const sync = start();
    const actions = TestBed.inject(TaskActions);
    await vi.waitFor(() => expect(sync.state()).toBe('idle'));
    const completed = (await actions.complete('w', day(19))) as Completed;
    const id = completed.next?.id as string;

    remote.holdSnapshots = true;
    await actions.undoComplete(completed);
    queue(id, 'delete');
    // Náhrobek má čas smazání, vrácený úkol se zapisuje až po něm
    await tasks.update('w', { updatedAt: outbox.entries.get(`tasks/${id}`)?.at });
    sync.syncNow();
    await vi.waitFor(() => expect(server(id)?.deleted).toBe(true));

    await actions.complete('w', day(19));
    remote.releaseSnapshots();
    await new Promise((resolve) => setTimeout(resolve));
    expect(tasks.tasks.has(id)).toBe(true);

    queue(id);
    sync.syncNow();
    await vi.waitFor(() => expect(server(id)).toMatchObject({ dueDate: '2026-10-26', done: false }));
  });
});
