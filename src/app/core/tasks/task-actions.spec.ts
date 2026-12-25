import { TestBed } from '@angular/core/testing';
import { createTask, Task } from '../model/task';
import { TRASH_RETENTION_MS } from '../notes/note-actions';
import { TasksRepository } from '../storage/tasks-repository';
import { InMemoryTasksRepository } from '../storage/testing/in-memory-tasks-repository';
import { Completed, doneMessage, TaskActions } from './task-actions';

describe('TaskActions', () => {
  let repository: InMemoryTasksRepository;
  let actions: TaskActions;

  const stored = (id: string) => repository.tasks.get(id) as Task;

  beforeEach(() => {
    repository = new InMemoryTasksRepository();
    TestBed.configureTestingModule({ providers: [{ provide: TasksRepository, useValue: repository }] });
    actions = TestBed.inject(TaskActions);
  });

  it('adds a trimmed task with the given fields', async () => {
    const task = await actions.add('  Nakoupit  ', { important: true, dueDate: '2026-10-21' });

    expect(stored(task.id)).toMatchObject({ title: 'Nakoupit', important: true, dueDate: '2026-10-21', done: false });
  });

  it('puts a new task at the top', async () => {
    await repository.put({ ...createTask('old', 'Starý', '2026-10-15T10:00:00.000Z'), order: 3 });

    const first = await actions.add('První', {});
    const second = await actions.add('Druhý', {});

    expect(stored(first.id).order).toBe(2);
    expect(stored(second.id).order).toBe(1);
  });

  it('starts the order at zero', async () => {
    expect(stored((await actions.add('Jediný', {})).id).order).toBe(0);
  });

  it('completes and reopens a task', async () => {
    const task = await actions.add('Nakoupit', {});

    await actions.toggleDone(task);
    expect(stored(task.id).completedAt).toBeDefined();

    await actions.toggleDone(stored(task.id));
    expect(stored(task.id).done).toBe(false);
    expect('completedAt' in stored(task.id)).toBe(false);
  });

  describe('repeated task', () => {
    // Pondělí 19. 10., dokončeno ve středu
    const AT = new Date(2026, 9, 21, 9).toISOString();
    const weekly: Task = {
      ...createTask('w', 'Zalít kytky', '2026-10-15T10:00:00.000Z', -2.5),
      dueDate: '2026-10-19',
      myDay: '2026-10-21',
      important: true,
      categoryId: 'home',
      note: 'I balkon',
      steps: [{ id: 's', title: 'Napustit konev', done: true }],
      repeat: 'weekly',
    };

    beforeEach(() => repository.put(weekly));

    const next = async (id: string, at: string) => (await actions.complete(id, at))?.next as Task;

    it('keeps the done task and creates the next open one', async () => {
      const completed = (await actions.complete('w', AT)) as Completed;
      const next = completed.next as Task;

      expect(completed.before).toEqual(weekly);
      expect(stored('w')).toMatchObject({ done: true, completedAt: AT, dueDate: '2026-10-19', steps: [{ done: true }] });
      expect('repeat' in stored('w')).toBe(false);
      expect(repository.tasks.size).toBe(2);
      expect(stored(next.id)).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
        title: 'Zalít kytky',
        done: false,
        important: true,
        dueDate: '2026-10-26',
        repeat: 'weekly',
        steps: [{ id: 's', title: 'Napustit konev', done: false }],
        note: 'I balkon',
        categoryId: 'home',
        order: -2.5,
        createdAt: next.createdAt,
        // Čas původního úkolu + 1 ms za každý den posunu termínu
        updatedAt: '2026-10-15T10:00:00.007Z',
      });
      vi.useFakeTimers({ now: new Date(2026, 9, 21, 9), toFake: ['Date'] });
      expect(doneMessage(completed)).toBe('Úkol je hotový. Další termín: po 26. 10.');
      vi.setSystemTime(new Date(2026, 9, 25, 9));
      expect(doneMessage(completed)).toBe('Úkol je hotový. Další termín: zítra');
      vi.useRealTimers();
    });

    it('completes the stored task, not an older copy, and does nothing for a task no longer open', async () => {
      await repository.update('w', { title: 'Zalít i zahradu', dueDate: '2026-10-20' });
      const completed = (await actions.toggleDone(weekly)) as Completed;
      expect(completed.next).toMatchObject({ title: 'Zalít i zahradu' });
      const after = [...repository.tasks.values()];

      expect(await actions.toggleDone(weekly)).toBeUndefined();
      expect([...repository.tasks.values()]).toEqual(after);

      await repository.put({ ...createTask('bin', 'V koši', AT), deletedAt: AT });
      expect(await actions.complete('bin')).toBeUndefined();
      expect(stored('bin').done).toBe(false);
      expect(await actions.complete('missing')).toBeUndefined();
    });

    it('keeps the next task changed since its creation when the completion is undone', async () => {
      const completed = (await actions.complete('w', AT)) as Completed;
      const id = completed.next?.id as string;
      await actions.update(stored(id), { note: 'Doplněno' });

      await actions.undoComplete(completed);

      expect(stored('w')).toMatchObject({ done: false, repeat: 'weekly' });
      expect(stored(id).note).toBe('Doplněno');
    });

    it('creates one next task when the same task is completed on two devices on different days', async () => {
      const { id } = await next('w', AT);
      await repository.update(id, { title: 'Upravený jinde' });

      // Druhé zařízení má úkol ještě otevřený
      await repository.put(weekly);
      expect(await actions.complete('w', new Date(2026, 9, 28, 9).toISOString())).toEqual({ before: weekly });

      expect(repository.tasks.size).toBe(2);
      expect(stored(id).title).toBe('Upravený jinde');
    });

    it('gives every next task a different id of the same length', async () => {
      const second = await next('w', AT);
      const third = await next(second.id, new Date(2026, 9, 26, 9).toISOString());

      expect(third.dueDate).toBe('2026-11-02');
      expect(new Set(['w', second.id, third.id]).size).toBe(3);
      expect(third.id).toHaveLength(second.id.length);
    });

    it('undoes the completion with the repeat, removes the next task and can be completed again', async () => {
      const monthly: Task = { ...weekly, dueDate: '2027-02-28', repeat: 'monthly', repeatDay: 31 };
      await repository.put(monthly);
      const completed = (await actions.toggleDone(monthly)) as Completed;
      expect(completed.next?.dueDate).toBe('2027-03-31');

      await actions.undoComplete(completed);

      expect([...repository.tasks.keys()]).toEqual(['w']);
      expect(stored('w')).toEqual({ ...monthly, updatedAt: stored('w').updatedAt });

      expect((await actions.toggleDone(stored('w')))?.next?.id).toBe(completed.next?.id);
      expect(repository.tasks.size).toBe(2);
    });

    it('reopens a done task as a plain one', async () => {
      await actions.complete('w', AT);
      expect(await actions.toggleDone(stored('w'))).toBeUndefined();

      expect(stored('w').done).toBe(false);
      expect((await actions.toggleDone(stored('w')))?.next).toBeUndefined();
      expect(repository.tasks.size).toBe(2);
    });
  });

  it('moves to the trash, restores and purges old trash', async () => {
    const task = await actions.add('Nakoupit', {});
    await actions.trash(task);
    expect(stored(task.id).deletedAt).toBeDefined();
    await actions.restore(task);
    expect('deletedAt' in stored(task.id)).toBe(false);

    const old = new Date(Date.now() - TRASH_RETENTION_MS - 1000).toISOString();
    await repository.put({ ...createTask('old', 'Starý', old), deletedAt: old });
    expect(await actions.purgeTrash()).toBe(1);
    expect(repository.tasks.has('old')).toBe(false);
    expect(repository.tasks.has(task.id)).toBe(true);
  });
});
