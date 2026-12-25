import { inject, Service } from '@angular/core';
import { createTask, Task } from '../model/task';
import { dueLabel, localDate } from '../model/task-query';
import { nextDue } from '../model/task-repeat';
import { TRASH_RETENTION_MS } from '../notes/note-actions';
import { TasksRepository } from '../storage/tasks-repository';

export type NewTaskFields = Partial<Pick<Task, 'dueDate' | 'myDay' | 'important' | 'categoryId'>>;

// Úkol před dokončením a založené další opakování
export interface Completed {
  before: Task;
  next?: Task;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Stejné id na všech zařízeních, takže dokončení téhož úkolu na dvou zařízeních založí jen jeden další, i když ho každé
// dokončí jiný den; neplatí, když se jim termín úkolu předtím rozešel. Hash dává vždy stejně dlouhé id ve tvaru UUID
async function nextId(task: Task): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${task.id} ${task.dueDate}`));
  const hex = [...new Uint8Array(hash, 0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

// Text lišty Zpět po dokončení; u opakovaného úkolu i s dalším termínem
export function doneMessage({ next }: Completed): string {
  return next?.dueDate ? `Úkol je hotový. Další termín: ${dueLabel(next.dueDate, localDate(new Date())).toLowerCase()}` : 'Úkol je hotový.';
}

@Service()
export class TaskActions {
  private readonly repository = inject(TasksRepository);

  // Nový úkol nahoru (R6): pořadí před všemi úkoly
  async add(title: string, fields: NewTaskFields): Promise<Task> {
    const orders = (await this.repository.getAll()).map((task) => task.order ?? 0);
    const order = orders.length > 0 ? Math.min(...orders) - 1 : 0;
    const task = { ...createTask(crypto.randomUUID(), title.trim(), new Date().toISOString(), order), ...fields };
    await this.repository.put(task);
    return task;
  }

  // Dokončení vrací co complete(), znovuotevření nic
  async toggleDone(task: Task): Promise<Completed | undefined> {
    if (!task.done) {
      return this.complete(task.id);
    }
    await this.change(task, { done: false, completedAt: undefined });
    return undefined;
  }

  // Dokončený úkol zůstane v hotových bez opakování, to převezme nový otevřený úkol s dalším termínem. Vychází se
  // z uloženého úkolu, ne ze seznamu, který může být zastaralý; undefined = úkol už otevřený není a nic se nestalo
  async complete(id: string, completedAt = new Date().toISOString()): Promise<Completed | undefined> {
    const before = await this.repository.get(id);
    if (!before || before.done || before.deletedAt) {
      return undefined;
    }
    const changes = { done: true, completedAt, updatedAt: new Date().toISOString() };
    const dueDate = nextDue(before, localDate(new Date(completedAt)));
    if (!before.dueDate || !dueDate) {
      return (await this.repository.complete(id, changes)) === undefined ? undefined : { before };
    }
    const { title, important, repeat, repeatDay, steps, note, categoryId, order } = before;
    // Při synchronizaci vyhrává novější updatedAt. S časem dokončení by pozdější dokončení na zařízení bez připojení
    // přepsalo další úkol, který už se jinde upravil nebo dokončil, proto se vychází z času původního úkolu. Milisekunda
    // za každý den posunu termínu rozhodne mezi zařízeními, která ho dokončila jiný den: všude vyhraje pozdější termín
    const days = (Date.parse(dueDate) - Date.parse(before.dueDate)) / DAY_MS;
    const next: Task = {
      ...createTask(await nextId(before), title, changes.updatedAt, order),
      updatedAt: new Date(Date.parse(before.updatedAt) + days).toISOString(),
      important,
      dueDate,
      repeat,
      ...(repeatDay === undefined ? {} : { repeatDay }),
      steps: steps.map((step) => ({ ...step, done: false })),
      note,
      ...(categoryId === undefined ? {} : { categoryId }),
    };
    const created = await this.repository.complete(id, { ...changes, repeat: undefined, repeatDay: undefined }, next);
    return created === undefined ? undefined : { before, ...(created ? { next } : {}) };
  }

  // Vrácení dokončení; založený další úkol se smaže, pokud se od založení nezměnil
  undoComplete({ before: { id, done, completedAt, repeat, repeatDay }, next }: Completed): Promise<void> {
    return this.repository.undoComplete(id, { done, completedAt, repeat, repeatDay }, next);
  }

  toggleImportant(task: Task): Promise<void> {
    return this.change(task, { important: !task.important });
  }

  // Úprava v detailu; undefined pole odstraní
  update(task: Task, changes: Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt'>>): Promise<void> {
    return this.change(task, changes);
  }

  trash(task: Task): Promise<void> {
    return this.change(task, { deletedAt: new Date().toISOString() });
  }

  restore(task: Task): Promise<void> {
    return this.change(task, { deletedAt: undefined });
  }

  deletePermanently(task: Task): Promise<void> {
    return this.repository.delete(task.id);
  }

  purgeTrash(): Promise<number> {
    return this.repository.purgeTrash(new Date(Date.now() - TRASH_RETENTION_MS).toISOString());
  }

  private change(task: Task, changes: Partial<Omit<Task, 'id'>>): Promise<void> {
    return this.repository.update(task.id, { ...changes, updatedAt: new Date().toISOString() });
  }
}
