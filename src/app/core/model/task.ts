import { isOptionalString, isRecord } from './note';

export interface TaskStep {
  id: string;
  title: string;
  done: boolean;
}

export type TaskRepeat = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface Task {
  id: string;
  title: string;
  done: boolean;
  important: boolean;
  // Datum bez času (RRRR-MM-DD)
  dueDate?: string;
  // Opakování; po dokončení ho převezme nově založený úkol s dalším termínem. Bez termínu se nepoužije
  repeat?: TaskRepeat;
  // Původní den v měsíci (1–31) u měsíčního a ročního opakování, když ho kratší měsíc zkrátí
  repeatDay?: number;
  // Datum, kdy byl úkol přidán do Můj den (RRRR-MM-DD)
  myDay?: string;
  steps: TaskStep[];
  // Markdown
  note: string;
  categoryId?: string;
  // Ruční pořadí v Můj den, Důležité a Vše (vzestupně, nový úkol nahoře); chybí jen u úkolu, který uložila
  // starší verze aplikace otevřená v jiné záložce, a pak se bere jako 0
  order?: number;
  // ISO 8601
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  // Koš
  deletedAt?: string;
}

export function createTask(id: string, title: string, now: string, order = 0): Task {
  return { id, title, done: false, important: false, steps: [], note: '', order, createdAt: now, updatedAt: now };
}

function isTaskStep(value: unknown): value is TaskStep {
  return (
    isRecord(value) && typeof value['id'] === 'string' && typeof value['title'] === 'string' && typeof value['done'] === 'boolean'
  );
}

// Opakování se kontroluje jen jako text: záznam s hodnotou z novější verze aplikace by se jinak při synchronizaci
// tiše zahodil a záloha by se odmítla celá; neznámá hodnota se chová jako úkol bez opakování
export function isTask(value: unknown): value is Task {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['title'] === 'string' &&
    typeof value['done'] === 'boolean' &&
    typeof value['important'] === 'boolean' &&
    isOptionalString(value['dueDate']) &&
    isOptionalString(value['repeat']) &&
    (value['repeatDay'] === undefined || Number.isInteger(value['repeatDay'])) &&
    isOptionalString(value['myDay']) &&
    Array.isArray(value['steps']) &&
    value['steps'].every(isTaskStep) &&
    typeof value['note'] === 'string' &&
    isOptionalString(value['categoryId']) &&
    (value['order'] === undefined || Number.isFinite(value['order'])) &&
    typeof value['createdAt'] === 'string' &&
    typeof value['updatedAt'] === 'string' &&
    isOptionalString(value['completedAt']) &&
    isOptionalString(value['deletedAt'])
  );
}
