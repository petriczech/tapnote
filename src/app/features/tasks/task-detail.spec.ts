import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Category } from '../../core/model/category';
import { createTask, Task } from '../../core/model/task';
import { localDate } from '../../core/model/task-query';
import { CategoriesRepository } from '../../core/storage/categories-repository';
import { TasksRepository } from '../../core/storage/tasks-repository';
import { InMemoryCategoriesRepository } from '../../core/storage/testing/in-memory-categories-repository';
import { InMemoryTasksRepository } from '../../core/storage/testing/in-memory-tasks-repository';
import { Completed, TaskActions } from '../../core/tasks/task-actions';
import { Undo } from '../../core/undo/undo';
import { TaskDetail } from './task-detail';

const home: Category = {
  id: 'home',
  name: 'Domov',
  icon: 'home',
  color: 'orange',
  order: 0,
  createdAt: '2026-10-15T10:00:00.000Z',
  updatedAt: '2026-10-15T10:00:00.000Z',
};

describe('TaskDetail', () => {
  let repository: InMemoryTasksRepository;
  let fixture: ComponentFixture<TaskDetail>;
  let root: HTMLElement;
  let navigate: ReturnType<typeof vi.spyOn>;

  const stored = () => repository.tasks.get('t') as Task;

  async function render(id = 't'): Promise<void> {
    fixture = TestBed.createComponent(TaskDetail);
    root = fixture.nativeElement;
    fixture.componentRef.setInput('id', id);
    await fixture.whenStable();
  }

  async function change(selector: string, value: string): Promise<void> {
    const field = root.querySelector<HTMLInputElement>(selector) as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    repository = new InMemoryTasksRepository();
    const categories = new InMemoryCategoriesRepository();
    await categories.put(home);
    await repository.put({ ...createTask('t', 'Zavolat instalatérovi', '2026-10-15T10:00:00.000Z'), steps: [{ id: 's', title: 'Najít číslo', done: false }] });
    TestBed.configureTestingModule({
      imports: [TaskDetail],
      providers: [
        provideRouter([]),
        { provide: TasksRepository, useValue: repository },
        { provide: CategoriesRepository, useValue: categories },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  async function typeText(selector: string, value: string): Promise<HTMLTextAreaElement> {
    const field = root.querySelector<HTMLTextAreaElement>(selector) as HTMLTextAreaElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    return field;
  }

  it('saves the title while typing and restores it when left empty', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector<HTMLTextAreaElement>('.title')?.value).toBe('Zavolat instalatérovi'));

    await typeText('.title', '  Zavolat zítra  ');
    await vi.waitFor(() => expect(stored().title).toBe('Zavolat zítra'));

    const title = await typeText('.title', '   ');
    title.dispatchEvent(new Event('blur'));
    await vi.waitFor(() => expect(title.value).toBe('Zavolat zítra'));
    expect(stored().title).toBe('Zavolat zítra');
  });

  it('shows Uloženo only when no typed text waits for saving', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.toolbar')?.textContent).toContain('Uloženo'));

    await typeText('.note textarea', 'Kohoutek kape');
    await fixture.whenStable();
    expect(root.querySelector('.toolbar')?.textContent).not.toContain('Uloženo');

    await vi.waitFor(() => expect(stored().note).toBe('Kohoutek kape'));
    await vi.waitFor(() => expect(root.querySelector('.toolbar')?.textContent).toContain('Uloženo'));
  });

  it('saves a typed note when the page is hidden or the detail closes', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.note textarea')).not.toBeNull());

    await typeText('.note textarea', 'Kohoutek kape');
    window.dispatchEvent(new Event('pagehide'));
    await vi.waitFor(() => expect(stored().note).toBe('Kohoutek kape'));

    await typeText('.note textarea', 'Kohoutek kape, vzít klíč');
    fixture.destroy();
    await vi.waitFor(() => expect(stored().note).toBe('Kohoutek kape, vzít klíč'));
  });

  it('unticks the checkbox and reports the error when saving fails', async () => {
    vi.spyOn(repository, 'update').mockRejectedValue(new Error('update failed'));
    await render();
    await vi.waitFor(() => expect(root.querySelector('.head .check')).not.toBeNull());
    const check = root.querySelector<HTMLInputElement>('.head .check') as HTMLInputElement;

    check.click();
    await vi.waitFor(() => expect(root.querySelector('.status')?.textContent?.trim()).toBe('Změnu se nepodařilo uložit.'));

    await vi.waitFor(() => expect(check.checked).toBe(false));
    expect(stored().done).toBe(false);
  });

  it('does not lose a quick second change of the steps', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[aria-label="Najít číslo"]')).not.toBeNull());

    root.querySelector<HTMLInputElement>('input[aria-label="Najít číslo"]')?.click();
    root.querySelector<HTMLButtonElement>('.star')?.click();
    root.querySelector<HTMLButtonElement>('.star')?.click();

    await vi.waitFor(() => expect(stored().steps[0].done).toBe(true));
    await vi.waitFor(() => expect(stored().important).toBe(false));
    expect(document.activeElement).toBe(root.querySelector('h1'));
  });

  it('adds, completes and removes steps', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.add-step')).not.toBeNull());

    const input = root.querySelector<HTMLInputElement>('.add-step input') as HTMLInputElement;
    input.value = 'Domluvit termín';
    root.querySelector('.add-step')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(stored().steps.map((step) => step.title)).toEqual(['Najít číslo', 'Domluvit termín']));
    expect(input.value).toBe('');

    await fixture.whenStable();
    root.querySelector<HTMLInputElement>('input[aria-label="Najít číslo"]')?.click();
    await vi.waitFor(() => expect(stored().steps[0].done).toBe(true));

    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('button[aria-label="Smazat krok: Najít číslo"]')?.click();
    await vi.waitFor(() => expect(stored().steps.map((step) => step.title)).toEqual(['Domluvit termín']));
  });

  it('sets My day, due date, category, note and importance', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.fields')).not.toBeNull());

    root.querySelector<HTMLButtonElement>('button.field')?.click();
    await vi.waitFor(() => expect(stored().myDay).toBe(localDate(new Date())));
    await fixture.whenStable();
    await change('input[type="date"]', '2026-11-02');
    await change('.field:last-child select', 'home');
    await typeText('.note textarea', 'Kohoutek v koupelně');
    root.querySelector<HTMLButtonElement>('.star')?.click();

    await vi.waitFor(() => expect(stored()).toMatchObject({ dueDate: '2026-11-02', categoryId: 'home', note: 'Kohoutek v koupelně', important: true }));
    await fixture.whenStable();
    expect(root.style.getPropertyValue('--cat')).toBe('var(--c-orange)');

    await change('input[type="date"]', '');
    await vi.waitFor(() => expect('dueDate' in stored()).toBe(false));
  });

  it('fills today as the due date of a repeat and drops the repeat with the due date', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.fields')).not.toBeNull());
    const repeat = root.querySelector('.field select') as HTMLSelectElement;
    expect([...repeat.options].map((option) => option.text)).toEqual(['Neopakovat', 'Denně', 'Každý pracovní den', 'Týdně', 'Měsíčně', 'Ročně']);

    await change('.field select', 'weekly');
    await vi.waitFor(() => expect(stored()).toMatchObject({ dueDate: localDate(new Date()), repeat: 'weekly' }));

    // Zapamatovaný den se řídí ručně zvoleným termínem
    await change('.field select', 'monthly');
    await change('input[type="date"]', '2027-01-31');
    await vi.waitFor(() => expect(stored()).toMatchObject({ dueDate: '2027-01-31', repeat: 'monthly', repeatDay: 31 }));
    await change('input[type="date"]', '2027-02-15');
    await vi.waitFor(() => expect(stored().repeatDay).toBe(15));

    await change('input[type="date"]', '');
    await vi.waitFor(() => expect('repeat' in stored()).toBe(false));
    expect('repeatDay' in stored()).toBe(false);
    await vi.waitFor(() => expect(repeat.value).toBe(''));

    await change('.field select', 'daily');
    await change('.field select', '');
    await vi.waitFor(() => expect('repeat' in stored()).toBe(false));
    expect(stored().dueDate).toBe(localDate(new Date()));
  });

  it('does not save a partly typed due date', async () => {
    await repository.update('t', { dueDate: '2027-01-31', repeat: 'monthly', repeatDay: 31 });
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[type="date"]')).not.toBeNull());

    Object.defineProperty(root.querySelector('input[type="date"]'), 'validity', { value: { badInput: true } });
    await change('input[type="date"]', '');

    expect(stored()).toMatchObject({ dueDate: '2027-01-31', repeat: 'monthly', repeatDay: 31 });
  });

  it('returns the repeat selection when saving fails', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.fields')).not.toBeNull());
    vi.spyOn(repository, 'update').mockRejectedValue(new Error('update failed'));

    await change('.field select', 'weekly');

    await vi.waitFor(() => expect(root.querySelector('.status')?.textContent?.trim()).toBe('Změnu se nepodařilo uložit.'));
    await vi.waitFor(() => expect(root.querySelector<HTMLSelectElement>('.field select')?.value).toBe(''));
  });

  it('takes today at the time of the change, not of opening the detail', async () => {
    vi.useFakeTimers({ now: new Date(2026, 9, 21, 23), toFake: ['Date'] });
    try {
      await render();
      await vi.waitFor(() => expect(root.querySelector('.fields')).not.toBeNull());
      vi.setSystemTime(new Date(2026, 9, 22, 8));

      await change('.field select', 'daily');

      await vi.waitFor(() => expect(stored().dueDate).toBe('2026-10-22'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves the typed text before completing so that the next task takes it', async () => {
    await repository.update('t', { dueDate: '2999-01-01', repeat: 'daily' });
    await render();
    await vi.waitFor(() => expect(root.querySelector('.note textarea')).not.toBeNull());

    await typeText('.note textarea', 'Kohoutek kape');
    root.querySelector<HTMLInputElement>('input[aria-label="Hotovo"]')?.click();

    await vi.waitFor(() => expect(repository.tasks.size).toBe(2));
    expect([...repository.tasks.values()].map((task) => task.note)).toEqual(['Kohoutek kape', 'Kohoutek kape']);
  });

  it('offers no Zpět when the task was completed elsewhere', async () => {
    const undo = TestBed.inject(Undo);
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[aria-label="Hotovo"]')).not.toBeNull());
    await repository.update('t', { done: true, completedAt: '2026-10-20T10:00:00.000Z' });

    root.querySelector<HTMLInputElement>('input[aria-label="Hotovo"]')?.click();
    await vi.waitFor(() => expect(root.querySelector<HTMLSelectElement>('.field select')?.disabled).toBe(true));

    expect(undo.message()).toBeUndefined();
    expect(stored().completedAt).toBe('2026-10-20T10:00:00.000Z');
  });

  it('does not reopen a repeated task by the second click of a double click', async () => {
    await repository.update('t', { dueDate: '2999-01-01', repeat: 'daily' });
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[aria-label="Hotovo"]')).not.toBeNull());
    const check = root.querySelector<HTMLInputElement>('input[aria-label="Hotovo"]') as HTMLInputElement;

    check.click();
    check.click();
    await vi.waitFor(() => expect(repository.tasks.size).toBe(2));
    await vi.waitFor(() => expect(check.checked).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(stored().done).toBe(true);
    expect(check.checked).toBe(true);
  });

  it('keeps a repeat turned on elsewhere when the due date changes', async () => {
    await repository.update('t', { dueDate: '2027-01-31' });
    await render();
    await vi.waitFor(() => expect(root.querySelector('.fields')).not.toBeNull());
    await repository.update('t', { repeat: 'weekly' });

    await change('input[type="date"]', '2027-02-15');

    await vi.waitFor(() => expect(stored()).toMatchObject({ dueDate: '2027-02-15', repeat: 'weekly' }));
  });

  it('returns to the list when Zpět removes the open next task', async () => {
    await repository.update('t', { dueDate: '2999-01-01', repeat: 'daily' });
    const actions = TestBed.inject(TaskActions);
    const completed = await actions.complete('t');
    await render(completed?.next?.id);
    await vi.waitFor(() => expect(root.querySelector('.fields')).not.toBeNull());
    const undo = TestBed.inject(Undo);
    undo.show('Úkol je hotový.', 't', () => actions.undoComplete(completed as Completed));

    await undo.undo();

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/tasks'], { queryParamsHandling: 'preserve', replaceUrl: true }));
  });

  it('completes a repeated task, shows the next due date and Zpět returns the repeat', async () => {
    const undo = TestBed.inject(Undo);
    await repository.update('t', { dueDate: '2999-01-01', repeat: 'daily' });
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[aria-label="Hotovo"]')).not.toBeNull());

    root.querySelector<HTMLInputElement>('input[aria-label="Hotovo"]')?.click();
    await vi.waitFor(() => expect(undo.message()?.text).toBe('Úkol je hotový. Další termín: st 2. 1. 2999'));
    expect(repository.tasks.size).toBe(2);
    await vi.waitFor(() => expect(root.querySelector<HTMLSelectElement>('.field select')?.disabled).toBe(true));

    await undo.undo();

    expect(repository.tasks.size).toBe(1);
    expect(stored()).toMatchObject({ done: false, dueDate: '2999-01-01', repeat: 'daily' });
    await vi.waitFor(() => expect(root.querySelector<HTMLSelectElement>('.field select')?.value).toBe('daily'));
  });

  it('completes the task', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[aria-label="Hotovo"]')).not.toBeNull());

    root.querySelector<HTMLInputElement>('input[aria-label="Hotovo"]')?.click();

    await vi.waitFor(() => expect(stored().done).toBe(true));
    expect(stored().completedAt).toBeDefined();
  });

  it('moves the task to the trash and returns to the list', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.danger')).not.toBeNull());

    (root.querySelector('.danger') as HTMLButtonElement).click();

    await vi.waitFor(() => expect(stored().deletedAt).toBeDefined());
    expect(navigate).toHaveBeenCalledWith(['/tasks'], { queryParamsHandling: 'preserve' });
  });

  it('offers Zpět after deleting and restores the task', async () => {
    const undo = TestBed.inject(Undo);
    await render();
    await vi.waitFor(() => expect(root.querySelector('.danger')).not.toBeNull());

    (root.querySelector('.danger') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(undo.message()?.text).toBe('Úkol je smazaný.'));
    expect(navigate).toHaveBeenCalled();

    await undo.undo();

    expect('deletedAt' in stored()).toBe(false);
    expect(stored().title).toBe('Zavolat instalatérovi');
  });

  it('offers Zpět after completing and shows the task open again', async () => {
    const undo = TestBed.inject(Undo);
    await render();
    await vi.waitFor(() => expect(root.querySelector('input[aria-label="Hotovo"]')).not.toBeNull());
    const check = root.querySelector<HTMLInputElement>('input[aria-label="Hotovo"]') as HTMLInputElement;

    check.click();
    await vi.waitFor(() => expect(undo.message()?.text).toBe('Úkol je hotový.'));
    expect(stored().done).toBe(true);

    await undo.undo();
    await fixture.whenStable();

    expect(stored().done).toBe(false);
    expect('completedAt' in stored()).toBe(false);
    await vi.waitFor(() => expect(check.checked).toBe(false));
    await vi.waitFor(() => expect(document.activeElement).toBe(check));

    // Odškrtnutí lištu Zpět nenabídne
    check.click();
    await vi.waitFor(() => expect(stored().done).toBe(true));
    undo.message.set(undefined);
    check.click();
    await vi.waitFor(() => expect(stored().done).toBe(false));
    expect(undo.message()).toBeUndefined();
  });

  it('returns to the list on Escape unless a modifier, open dialog, drag or a field outside the detail takes it', async () => {
    await render();
    await vi.waitFor(() => expect(root.querySelector('.title')).not.toBeNull());
    const press = (init: KeyboardEventInit = {}) =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init }));

    press({ shiftKey: true });
    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.setAttribute('open', '');
    press();
    dialog.remove();
    const row = document.body.appendChild(document.createElement('li'));
    row.className = 'reorder-dragging';
    press();
    row.remove();
    const field = document.body.appendChild(document.createElement('input'));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    field.remove();
    expect(navigate).not.toHaveBeenCalled();

    (root.querySelector('.title') as HTMLTextAreaElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(navigate).toHaveBeenCalledWith(['/tasks'], { queryParamsHandling: 'preserve', state: undefined });
  });

  it('returns to the list for an unknown or trashed task', async () => {
    await render('missing');

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/tasks'], { replaceUrl: true }));
  });
});
