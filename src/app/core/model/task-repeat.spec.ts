import { TaskRepeat } from './task';
import { nextDue, repeatFields } from './task-repeat';

describe('task repeat', () => {
  it.each([
    // Včas, předem i po termínu; zmeškané termíny se přeskočí
    ['daily', '2026-10-20', '2026-10-20', '2026-10-21'],
    ['daily', '2026-10-22', '2026-10-20', '2026-10-23'],
    ['daily', '2026-10-17', '2026-10-20', '2026-10-21'],
    ['daily', '2026-12-31', '2026-12-31', '2027-01-01'],
    // Pátek a sobota → pondělí
    ['weekdays', '2026-10-22', '2026-10-22', '2026-10-23'],
    ['weekdays', '2026-10-23', '2026-10-23', '2026-10-26'],
    ['weekdays', '2026-10-23', '2026-10-24', '2026-10-26'],
    // Pondělní úkol hotový ve středu a přesně v den dalšího termínu
    ['weekly', '2026-10-19', '2026-10-21', '2026-10-26'],
    ['weekly', '2026-10-19', '2026-10-26', '2026-11-02'],
    ['weekly', '2026-10-19', '2026-10-12', '2026-10-26'],
    ['weekly', '2026-12-28', '2026-12-28', '2027-01-04'],
    ['monthly', '2026-10-15', '2026-10-15', '2026-11-15'],
    ['monthly', '2026-12-15', '2026-12-20', '2027-01-15'],
    ['monthly', '2026-01-15', '2026-04-15', '2026-05-15'],
    ['monthly', '2027-01-31', '2027-01-31', '2027-02-28'],
    ['monthly', '2028-01-31', '2028-01-31', '2028-02-29'],
    ['yearly', '2026-10-20', '2026-10-20', '2027-10-20'],
    ['yearly', '2026-10-20', '2028-10-21', '2029-10-20'],
    ['yearly', '2028-02-29', '2028-02-29', '2029-02-28'],
  ] as [TaskRepeat, string, string, string][])('moves %s from %s completed on %s to %s', (repeat, dueDate, completedOn, expected) => {
    expect(nextDue({ dueDate, repeat }, completedOn)).toBe(expected);
  });

  it('returns to the original day after a shorter month', () => {
    const series = (dueDate: string, repeat: TaskRepeat, count: number) => {
      const { repeatDay } = repeatFields(repeat, dueDate);
      const dates = [dueDate];
      for (let i = 0; i < count; i++) {
        dates.push(nextDue({ dueDate: dates[i], repeat, repeatDay }, dates[i]) as string);
      }
      return dates.slice(1);
    };

    expect(series('2027-01-31', 'monthly', 3)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
    expect(series('2028-02-29', 'yearly', 4)).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });

  it('ignores a remembered day that does not match the due date', () => {
    expect(nextDue({ dueDate: '2026-10-10', repeat: 'monthly', repeatDay: 31 }, '2026-10-10')).toBe('2026-11-10');
  });

  it('does not repeat without a due date, a repeat or with an unknown repeat', () => {
    expect(nextDue({ repeat: 'daily' }, '2026-10-20')).toBeUndefined();
    expect(nextDue({ dueDate: '2026-10-20' }, '2026-10-20')).toBeUndefined();
    expect(nextDue({ dueDate: '2026-10-20', repeat: 'hourly' as TaskRepeat }, '2026-10-20')).toBeUndefined();
  });

  it('remembers the day only for monthly and yearly repeats', () => {
    expect(repeatFields('monthly', '2026-10-31')).toEqual({ repeat: 'monthly', repeatDay: 31 });
    expect(repeatFields('weekly', '2026-10-31').repeatDay).toBeUndefined();
    expect(repeatFields(undefined, '')).toEqual({ repeat: undefined, repeatDay: undefined });
  });
});
