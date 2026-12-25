import { Note } from './note';
import { addDays, localDate } from './task-query';

export type NotesView = 'notes' | 'archive' | 'trash';

export const NOTES_VIEWS: readonly NotesView[] = ['notes', 'archive', 'trash'];

export function isNotesView(value: unknown): value is NotesView {
  return NOTES_VIEWS.includes(value as NotesView);
}

export function inView(note: Note, view: NotesView): boolean {
  if (note.isTemplate) {
    return false;
  }
  if (view === 'trash') {
    return note.deletedAt !== undefined;
  }
  return note.deletedAt === undefined && note.archived === (view === 'archive');
}

// Koš podle smazání, jinak připnuté a pak nejnovější
export function queryNotes(notes: Note[], view: NotesView, tag?: string): Note[] {
  return notes
    .filter((note) => inView(note, view) && (!tag || note.tags.includes(tag)))
    .sort((a, b) =>
      view === 'trash'
        ? (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')
        : Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
    );
}

export const TIME_GROUPS = ['Dnes', 'Tento týden', 'Starší'] as const;

// Skupina podle dne poslední úpravy, týden začíná pondělím
export function timeGroup(updatedAt: string, today: string): (typeof TIME_GROUPS)[number] {
  const date = localDate(new Date(updatedAt));
  if (date >= today) {
    return 'Dnes';
  }
  const sinceMonday = (new Date(`${today}T12:00:00`).getDay() + 6) % 7;
  return date >= addDays(today, -sinceMonday) ? 'Tento týden' : 'Starší';
}

// Šablony mimo koš podle názvu
export function templatesOf(notes: Note[]): Note[] {
  return notes
    .filter((note) => note.isTemplate && note.deletedAt === undefined)
    .sort((a, b) => a.title.localeCompare(b.title, 'cs'));
}

export function collectTags(notes: Note[], view: NotesView): string[] {
  const tags = notes.filter((note) => inView(note, view)).flatMap((note) => note.tags);
  return [...new Set(tags)].sort((a, b) => a.localeCompare(b, 'cs'));
}

// Text pod titulkem pro náhled; řádky jen s tagy se vynechají, tagy má karta v patičce
export function snippet(content: string): string {
  const lines = content.split('\n');
  const titleLine = lines.findIndex((line) => line.trim() !== '');
  return lines
    .slice(titleLine + 1)
    .filter((line) => !/^\s*#[\p{L}\p{N}_-]+(\s+#[\p{L}\p{N}_-]+)*\s*$/u.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}
