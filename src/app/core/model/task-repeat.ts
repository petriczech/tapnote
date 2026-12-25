import { Task, TaskRepeat } from './task';
import { addDays, localDate } from './task-query';

export const TASK_REPEATS: readonly { repeat: TaskRepeat; label: string }[] = [
  { repeat: 'daily', label: 'Denně' },
  { repeat: 'weekdays', label: 'Každý pracovní den' },
  { repeat: 'weekly', label: 'Týdně' },
  { repeat: 'monthly', label: 'Měsíčně' },
  { repeat: 'yearly', label: 'Ročně' },
];

// Pole opakování pro termín; měsíční a roční si drží den z termínu (31. se po únoru vrátí na 31.)
export function repeatFields(repeat: TaskRepeat | undefined, dueDate: string): Pick<Task, 'repeat' | 'repeatDay'> {
  return { repeat, repeatDay: repeat === 'monthly' || repeat === 'yearly' ? Number(dueDate.slice(8)) : undefined };
}

function isWeekend(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number);
  return [0, 6].includes(new Date(year, month - 1, day).getDay());
}

// Další termín po dni dokončení i po dosavadním termínu, zmeškané termíny se přeskočí; undefined = úkol se neopakuje
// (i neznámé opakování z novější verze aplikace)
export function nextDue({ dueDate, repeat, repeatDay }: Pick<Task, 'dueDate' | 'repeat' | 'repeatDay'>, completedOn: string): string | undefined {
  if (dueDate === undefined) {
    return undefined;
  }
  const after = dueDate > completedOn ? dueDate : completedOn;
  switch (repeat) {
    case 'daily':
      return addDays(after, 1);
    case 'weekdays': {
      let next = addDays(after, 1);
      while (isWeekend(next)) {
        next = addDays(next, 1);
      }
      return next;
    }
    case 'weekly': {
      let next = addDays(dueDate, 7);
      while (next <= after) {
        next = addDays(next, 7);
      }
      return next;
    }
    case 'monthly':
    case 'yearly': {
      const [year, month, day] = dueDate.split('-').map(Number);
      const step = repeat === 'monthly' ? 1 : 12;
      const lastDay = (months: number) => new Date(year, month + months, 0).getDate();
      // Zapamatovaný den platí jen pro termín zkrácený na konec měsíce (termín mohla změnit starší verze aplikace)
      const anchor = day === lastDay(0) ? Math.max(day, repeatDay ?? day) : day;
      const due = (months: number) => localDate(new Date(year, month - 1 + months, Math.min(anchor, lastDay(months))));
      let months = step;
      while (due(months) <= after) {
        months += step;
      }
      return due(months);
    }
    default:
      return undefined;
  }
}
