import { Task } from '../model/task';

export abstract class TasksRepository {
  abstract get(id: string): Promise<Task | undefined>;
  abstract getAll(): Promise<Task[]>;
  abstract put(task: Task): Promise<void>;
  abstract bulkPut(tasks: Task[]): Promise<void>;
  // Změní se jen uvedená pole, pole s undefined se odstraní
  abstract update(id: string, changes: Partial<Omit<Task, 'id'>>): Promise<void>;
  // Úpravy více úkolů najednou (všechny, nebo žádná)
  abstract bulkUpdate(updates: { id: string; changes: Partial<Omit<Task, 'id'>> }[]): Promise<void>;
  // Dokončení otevřeného úkolu a založení dalšího opakování (obojí, nebo nic); další úkol, který už existuje (z jiného
  // zařízení), se nepřepíše. Vrací, jestli se založil; undefined = úkol už otevřený není a nic se nezapsalo
  abstract complete(id: string, changes: Partial<Omit<Task, 'id'>>, next?: Task): Promise<boolean | undefined>;
  // Vrácení dokončení a smazání založeného úkolu (obojí, nebo nic), pokud se od založení nezměnil. Čas úpravy vrácený
  // úkol dostane až po smazání: další úkol založený znovu z něj pak bude novější než náhrobek smazaného
  abstract undoComplete(id: string, changes: Partial<Omit<Task, 'id' | 'updatedAt'>>, next?: Task): Promise<void>;
  abstract delete(id: string): Promise<void>;
  // Trvalé smazání úkolů přesunutých do koše před `before`
  abstract purgeTrash(before: string): Promise<number>;
  abstract replaceAll(tasks: Task[]): Promise<void>;
}
