import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { LAST_BACKUP_KEY } from '../../core/backup/notes-backup';
import { createNote, Note } from '../../core/model/note';
import { SHORTCUTS_KEY } from '../../core/shortcuts/shortcuts';
import { NotesRepository } from '../../core/storage/notes-repository';
import { InMemoryNotesRepository } from '../../core/storage/testing/in-memory-notes-repository';
import { createTask } from '../../core/model/task';
import { TasksRepository } from '../../core/storage/tasks-repository';
import { CategoriesRepository } from '../../core/storage/categories-repository';
import { InMemoryCategoriesRepository } from '../../core/storage/testing/in-memory-categories-repository';
import { InMemoryTasksRepository } from '../../core/storage/testing/in-memory-tasks-repository';
import { LAYOUT_KEY, NotesList, URL_DEBOUNCE_MS } from './notes-list';
import { VersionsRepository } from '../../core/storage/versions-repository';
import { InMemoryVersionsRepository } from '../../core/storage/testing/in-memory-versions-repository';

function note(id: string, overrides: Partial<Note> = {}): Note {
  return { ...createNote(id, '2026-10-15T10:00:00.000Z'), title: `Poznámka ${id}`, ...overrides };
}

describe('NotesList', () => {
  let repository: InMemoryNotesRepository;
  let tasks: InMemoryTasksRepository;
  let categories: InMemoryCategoriesRepository;
  let fixture: ComponentFixture<NotesList>;
  let root: HTMLElement;

  async function render(inputs: { view?: string; tag?: string; q?: string; category?: string; pane?: boolean; openId?: string } = {}): Promise<void> {
    fixture = TestBed.createComponent(NotesList);
    root = fixture.nativeElement;
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    await fixture.whenStable();
    await vi.waitFor(() => expect(root.querySelector('.notes, .empty')).not.toBeNull());
  }

  const titles = () => [...root.querySelectorAll('.title')].map((title) => title.textContent?.replace(/\s+/g, ' ').trim());

  function menuButton(id: string, text: string): HTMLButtonElement {
    const buttons = root.querySelectorAll<HTMLButtonElement>(`li[data-id="${id}"] .menu button`);
    return [...buttons].find((button) => button.textContent?.trim() === text) as HTMLButtonElement;
  }

  const actionsOf = (id: string) => root.querySelector(`li[data-id="${id}"] .actions`);

  beforeEach(async () => {
    repository = new InMemoryNotesRepository();
    tasks = new InMemoryTasksRepository();
    categories = new InMemoryCategoriesRepository();
    await repository.bulkPut([
      note('old', { updatedAt: '2026-10-15T10:00:00.000Z', tags: ['domov'], content: 'Poznámka old\nmléko' }),
      note('new', { updatedAt: '2026-10-15T12:00:00.000Z', tags: ['práce'] }),
      note('untitled', { title: '', updatedAt: '2026-10-15T11:00:00.000Z' }),
      note('archived', { archived: true }),
      note('trashed', { deletedAt: '2026-10-14T10:00:00.000Z' }),
    ]);
    TestBed.configureTestingModule({
      imports: [NotesList],
      providers: [
        provideRouter([]),
        { provide: NotesRepository, useValue: repository }, { provide: VersionsRepository, useClass: InMemoryVersionsRepository },
        { provide: TasksRepository, useValue: tasks },
        { provide: CategoriesRepository, useValue: categories },
      ],
    });
  });

  it('lists active notes from the newest with a fallback title and snippet', async () => {
    await render();

    expect(root.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Tapnote – Poznámky');
    expect(titles()).toEqual(['Poznámka new', 'Bez názvu', 'Poznámka old']);
    expect(root.querySelector('li[data-id="old"] .snippet')?.textContent).toBe('mléko');
    expect(root.querySelector('li[data-id="new"] a.body')?.getAttribute('href')).toBe('/note/new');
  });

  it('counts the notes and previews a checklist with its progress on the card', async () => {
    await repository.update('new', { content: 'Poznámka new\n- [ ] Repelent\n- [x] Spacáky', updatedAt: '2025-03-08T10:00:00.000Z' });
    await render();

    expect(root.querySelector('header p')?.textContent?.trim()).toBe('3 poznámky');
    const card = [...root.querySelectorAll('a')].find((link) => link.textContent?.includes('Poznámka new'));
    expect(card?.textContent).toMatch(/^\s*Poznámka new\s*Repelent\s*Spacáky\s*hotovo 1\/2\s*#práce\s*8\. 3\. 2025\s*$/);
    expect(card?.querySelector('time')?.getAttribute('datetime')).toBe('2025-03-08T10:00:00.000Z');
  });

  it('marks the current view and offers tag filters', async () => {
    await render();

    const current = root.querySelector('nav[aria-label="Pohledy"] [aria-current="page"]');
    expect(current?.textContent?.trim()).toBe('Poznámky');
    const tags = [...root.querySelectorAll('nav[aria-label="Tagy"] a')].map((link) => link.textContent?.trim());
    expect(tags).toEqual(['#domov', '#práce']);
  });

  it('filters by tag', async () => {
    await render({ tag: 'domov' });

    expect(titles()).toEqual(['Poznámka old']);
    expect(root.querySelector('nav[aria-label="Tagy"] [aria-current="true"]')?.textContent?.trim()).toBe('#domov');
  });

  it.each([
    ['archive', 'Archiv', ['Poznámka archived']],
    ['trash', 'Koš', ['Poznámka trashed']],
    ['unknown', 'Tapnote – Poznámky', ['Poznámka new', 'Bez názvu', 'Poznámka old']],
  ])('shows the %s view', async (view, heading, expected) => {
    await render({ view });

    expect(root.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(heading);
    expect(titles()).toEqual(expected);
  });

  it('lists trashed tasks in the trash and restores or deletes them', async () => {
    await tasks.bulkPut([
      { ...createTask('t1', 'Zavolat', '2026-10-15T10:00:00.000Z'), deletedAt: '2026-10-16T10:00:00.000Z' },
      { ...createTask('t2', 'Nakoupit', '2026-10-15T10:00:00.000Z'), deletedAt: '2026-10-17T10:00:00.000Z' },
      createTask('t3', 'Aktivní', '2026-10-15T10:00:00.000Z'),
    ]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await render({ view: 'trash' });
    await vi.waitFor(() => expect(root.querySelectorAll('li[data-task]').length).toBe(2));

    expect([...root.querySelectorAll('li[data-task] .title')].map((title) => title.textContent?.trim())).toEqual(['Nakoupit', 'Zavolat']);
    root.querySelector<HTMLButtonElement>('button[aria-label="Obnovit: Zavolat"]')?.click();
    await vi.waitFor(() => expect(tasks.tasks.get('t1')?.deletedAt).toBeUndefined());
    root.querySelector<HTMLButtonElement>('button[aria-label="Smazat trvale: Nakoupit"]')?.click();
    await vi.waitFor(() => expect(tasks.tasks.has('t2')).toBe(false));
  });

  it.each([
    ['instalaterovi', ['Zavolat instalatérovi']],
    ['inst zav', ['Zavolat instalatérovi']],
    ['kohout', []],
    ['#domov', []],
  ])('searches trashed tasks for %s like notes', async (q, expected) => {
    await tasks.bulkPut([
      { ...createTask('t1', 'Zavolat instalatérovi', '2026-10-15T10:00:00.000Z'), deletedAt: '2026-10-16T10:00:00.000Z' },
      { ...createTask('t2', 'Nakoupit', '2026-10-15T10:00:00.000Z'), deletedAt: '2026-10-17T10:00:00.000Z' },
    ]);
    await render({ view: 'trash', q });
    await fixture.whenStable();

    expect([...root.querySelectorAll('li[data-task] .title')].map((title) => title.textContent?.trim())).toEqual(expected);
  });

  describe('categories', () => {
    beforeEach(async () => {
      await categories.put({
        id: 'home',
        name: 'Domov',
        icon: 'home',
        color: 'orange',
        order: 0,
        createdAt: '2026-10-15T10:00:00.000Z',
        updatedAt: '2026-10-15T10:00:00.000Z',
      });
      await repository.update('old', { categoryId: 'home' });
    });

    it('shows the category on the card and filters by it', async () => {
      await render({ category: 'home' });

      expect(titles()).toEqual(['Poznámka old']);
      expect(root.querySelector('li[data-id="old"] .note-cat')?.textContent?.trim()).toBe('Domov');
      expect(root.querySelector('nav[aria-label="Kategorie"] [aria-current]')?.textContent?.trim()).toBe('Domov');
    });

    it('ignores an unknown category and explains an empty one', async () => {
      await render({ category: 'missing' });
      expect(titles()).toEqual(['Poznámka new', 'Bez názvu', 'Poznámka old']);

      fixture.componentRef.setInput('category', 'home');
      fixture.componentRef.setInput('view', 'archive');
      await fixture.whenStable();
      expect(root.querySelector('.empty')?.textContent?.trim()).toBe('Žádné poznámky v kategorii Domov');
    });

    it('filters trashed tasks by the category too', async () => {
      await tasks.bulkPut([
        { ...createTask('t1', 'Zavolat', '2026-10-15T10:00:00.000Z'), categoryId: 'home', deletedAt: '2026-10-16T10:00:00.000Z' },
        { ...createTask('t2', 'Nakoupit', '2026-10-15T10:00:00.000Z'), deletedAt: '2026-10-17T10:00:00.000Z' },
      ]);
      await render({ view: 'trash', category: 'home' });
      await vi.waitFor(() => expect(root.querySelectorAll('li[data-task]').length).toBe(1));

      expect(root.querySelector('li[data-task] .title')?.textContent?.trim()).toBe('Zavolat');
    });

    it('keeps the category in tag links', async () => {
      await render({ category: 'home' });

      expect(root.querySelector('nav[aria-label="Tagy"] a')?.getAttribute('href')).toContain('category=home');
    });

    it('shows notes when categories fail to load', async () => {
      vi.spyOn(categories, 'getAll').mockRejectedValue(new Error('db'));
      await render();

      expect(titles()).toEqual(['Poznámka new', 'Bez názvu', 'Poznámka old']);
      expect(root.querySelector('[role="alert"]')).toBeNull();
    });

    it('assigns and removes a category from the menu', async () => {
      await render();
      const pick = () => root.querySelector<HTMLButtonElement>('li[data-id="new"] .menu-categories button') as HTMLButtonElement;

      expect(pick().getAttribute('aria-pressed')).toBe('false');
      pick().click();
      await vi.waitFor(() => expect(repository.notes.get('new')?.categoryId).toBe('home'));
      await fixture.whenStable();

      pick().click();
      await vi.waitFor(() => expect('categoryId' in (repository.notes.get('new') ?? {})).toBe(false));
    });
  });

  it('does not show tasks outside the trash', async () => {
    await tasks.put({ ...createTask('t1', 'Zavolat', '2026-10-15T10:00:00.000Z'), deletedAt: '2026-10-16T10:00:00.000Z' });
    await render();

    expect(root.querySelector('li[data-task]')).toBeNull();
  });

  it('does not link notes in the trash and explains the retention', async () => {
    await render({ view: 'trash' });

    expect(root.querySelector('li a.body')).toBeNull();
    expect(root.querySelector('.hint')?.textContent).toContain('30 dnech');
  });

  it('pins a note to the top and keeps focus on it', async () => {
    await render();

    menuButton('old', 'Připnout').click();

    await vi.waitFor(() => expect(titles()[0]).toBe('Připnuto: Poznámka old'));
    expect([...root.querySelectorAll('h2')].map((label) => label.textContent)).toEqual(['Připnuté', 'Starší']);
    expect(repository.notes.get('old')?.pinned).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(actionsOf('old')));
  });

  describe('groups', () => {
    const groups = () =>
      [...root.querySelectorAll('.label')].map((label) => [
        label.querySelector('h2')?.textContent,
        ...[...(label.nextElementSibling?.querySelectorAll('li') ?? [])].map((item) => item.getAttribute('data-id')),
      ]);

    beforeEach(async () => {
      // Čtvrtek 15. 10. 2026
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T14:00:00') });
      await repository.bulkPut([
        note('monday', { updatedAt: '2026-10-12T10:00:00.000Z' }),
        note('sunday', { updatedAt: '2026-10-11T10:00:00.000Z' }),
        note('pinned', { updatedAt: '2026-10-01T10:00:00.000Z', pinned: true }),
      ]);
    });

    afterEach(() => {
      vi.useRealTimers();
      localStorage.removeItem(LAYOUT_KEY);
    });

    it('splits other notes by time in the list', async () => {
      await render();

      expect(groups()).toEqual([
        ['Připnuté', 'pinned'],
        ['Dnes', 'new', 'untitled', 'old'],
        ['Tento týden', 'monday'],
        ['Starší', 'sunday'],
      ]);
    });

    it('keeps other notes together in the grid', async () => {
      localStorage.setItem(LAYOUT_KEY, 'grid');
      await render();

      expect(groups()).toEqual([
        ['Připnuté', 'pinned'],
        ['Ostatní', 'new', 'untitled', 'old', 'monday', 'sunday'],
      ]);
    });

    it('splits notes by time beside the editor even with a saved grid', async () => {
      localStorage.setItem(LAYOUT_KEY, 'grid');
      await render({ pane: true });

      expect(groups().map(([label]) => label)).toEqual(['Připnuté', 'Dnes', 'Tento týden', 'Starší']);
    });

    it.each(['a.body', '.actions'])('keeps focus on %s of a note that a new day moves to another group', async (selector) => {
      const target = () => root.querySelector<HTMLElement>(`li[data-id="new"] ${selector}`);
      await render();
      target()?.focus();
      expect(document.activeElement).toBe(target());

      vi.setSystemTime(new Date('2026-10-16T08:00:00'));
      document.dispatchEvent(new Event('visibilitychange'));

      await vi.waitFor(() => expect(groups()[1]).toEqual(['Tento týden', 'new', 'untitled', 'old', 'monday']));
      await vi.waitFor(() => expect(document.activeElement).toBe(target()));
    });

    it('keeps focus on a note that a save beside the list moves to another group', async () => {
      await render({ pane: true });
      const link = () => root.querySelector<HTMLElement>('li[data-id="sunday"] a.body');
      link()?.focus();

      await repository.put(note('sunday', { updatedAt: '2026-10-15T13:00:00.000Z' }));
      fixture.componentRef.setInput('saves', 1);

      await vi.waitFor(() => expect(groups()[1]).toEqual(['Dnes', 'sunday', 'new', 'untitled', 'old']));
      await vi.waitFor(() => expect(document.activeElement).toBe(link()));
    });

    it('keeps search results in one list', async () => {
      await render({ q: 'Poznámka' });

      expect(groups()).toEqual([]);
    });
  });

  it('moves a note to the trash and focuses the next one', async () => {
    await render();

    menuButton('new', 'Smazat').click();

    await vi.waitFor(() => expect(titles()).toEqual(['Bez názvu', 'Poznámka old']));
    expect(repository.notes.get('new')?.deletedAt).toBeDefined();
    await vi.waitFor(() => expect(document.activeElement).toBe(actionsOf('untitled')));
  });

  it('archives a note', async () => {
    await render();

    menuButton('old', 'Archivovat').click();

    await vi.waitFor(() => expect(repository.notes.get('old')?.archived).toBe(true));
  });

  it('focuses the heading when the last note leaves the view', async () => {
    await render({ view: 'archive' });

    menuButton('archived', 'Vrátit z archivu').click();

    await vi.waitFor(() => expect(root.querySelector('.empty')?.textContent).toBe('Archiv je prázdný'));
    expect(root.querySelector('.empty-action')).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('h1')));
  });

  it('restores a note from the trash', async () => {
    await render({ view: 'trash' });

    menuButton('trashed', 'Obnovit').click();

    await vi.waitFor(() => expect(repository.notes.get('trashed')?.deletedAt).toBeUndefined());
  });

  it('deletes permanently only after confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await render({ view: 'trash' });

    menuButton('trashed', 'Smazat trvale').click();
    await fixture.whenStable();
    expect(repository.notes.has('trashed')).toBe(true);

    menuButton('trashed', 'Smazat trvale').click();
    await vi.waitFor(() => expect(repository.notes.has('trashed')).toBe(false));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('shows an empty state for a tag without notes', async () => {
    await render({ tag: 'nic' });

    expect(root.querySelector('.empty')?.textContent).toBe('Žádné poznámky s tagem #nic');
    expect(root.querySelector('a.empty-action')?.getAttribute('href')).toBe('/notes');
  });

  it('reports a failed action and keeps focus on the note', async () => {
    vi.spyOn(repository, 'update').mockRejectedValue(new Error('idb'));
    await render();

    menuButton('old', 'Smazat').click();

    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('nepodařilo dokončit'));
    expect(titles()).toContain('Poznámka old');
    await vi.waitFor(() => expect(document.activeElement).toBe(actionsOf('old')));
  });

  it('announces a repeated failure with a new alert', async () => {
    vi.spyOn(repository, 'update').mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error('idb')))),
    );
    await render();

    menuButton('old', 'Smazat').click();
    await vi.waitFor(() => expect(root.querySelector('.error')).not.toBeNull());
    const first = root.querySelector('.error');

    menuButton('old', 'Archivovat').click();
    await vi.waitFor(() => {
      const alert = root.querySelector('.error');
      expect(alert).not.toBeNull();
      expect(alert).not.toBe(first);
    });
  });

  it('hides the failure after switching the view', async () => {
    vi.spyOn(repository, 'update').mockRejectedValue(new Error('idb'));
    await render();
    menuButton('old', 'Smazat').click();
    await vi.waitFor(() => expect(root.querySelector('.error')).not.toBeNull());

    fixture.componentRef.setInput('view', 'archive');
    await fixture.whenStable();

    expect(root.querySelector('.error')).toBeNull();
  });

  describe('colors and layout', () => {
    const swatch = (id: string, label: string) =>
      root.querySelector<HTMLButtonElement>(`li[data-id="${id}"] .swatches button[aria-label="${label}"]`) as HTMLButtonElement;
    const gridButton = () => [...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Mřížka') as HTMLButtonElement;

    afterEach(() => localStorage.removeItem(LAYOUT_KEY));

    it('colors a note from its menu and removes the color again', async () => {
      await render();
      expect(swatch('old', 'Bez barvy').getAttribute('aria-pressed')).toBe('true');

      swatch('old', 'Zelená').click();

      await vi.waitFor(() => expect(repository.notes.get('old')?.color).toBe('green'));
      await vi.waitFor(() => expect(root.querySelector<HTMLElement>('li[data-id="old"]')?.style.getPropertyValue('--note-bg')).toBe('var(--note-green)'));
      expect(swatch('old', 'Zelená').getAttribute('aria-pressed')).toBe('true');
      await vi.waitFor(() => expect(document.activeElement).toBe(actionsOf('old')));

      swatch('old', 'Bez barvy').click();
      await vi.waitFor(() => expect(repository.notes.get('old')?.color).toBeUndefined());
      await vi.waitFor(() => expect(root.querySelector('li[data-id="old"]')?.classList).not.toContain('colored'));
    });

    it('ignores an unknown color', async () => {
      await repository.update('old', { color: '#ff0000' });
      await render();

      expect(root.querySelector('li[data-id="old"]')?.classList).not.toContain('colored');
    });

    it('switches to the grid and remembers it', async () => {
      await render();
      expect(gridButton().getAttribute('aria-pressed')).toBe('false');

      gridButton().click();
      await fixture.whenStable();

      expect(gridButton().getAttribute('aria-pressed')).toBe('true');
      expect(root.querySelector('ul.notes')?.classList).toContain('grid');
      expect(localStorage.getItem(LAYOUT_KEY)).toBe('grid');

      fixture.destroy();
      await render();
      expect(root.querySelector('ul.notes')?.classList).toContain('grid');
    });
  });

  describe('templates', () => {
    const picker = () => [...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Ze šablony');

    it('saves a note as a template and offers it for a new note', async () => {
      await render();
      expect(picker()).toBeUndefined();

      menuButton('old', 'Uložit jako šablonu').click();

      await vi.waitFor(() => expect(titles()).toEqual(['Poznámka new', 'Bez názvu']));
      expect(repository.notes.get('old')?.isTemplate).toBe(true);
      expect(picker()).toBeDefined();
      const link = root.querySelector('#templates-menu a');
      expect(link?.textContent?.trim()).toBe('Poznámka old');
      expect(link?.getAttribute('href')).toBe('/new?template=old');
    });
  });

  describe('backup reminder', () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const reminder = () => root.querySelector('.backup')?.textContent?.replace(/\s+/g, ' ').trim();

    beforeEach(async () => {
      await repository.put(note('ancient', { createdAt: '2020-01-01T00:00:00.000Z' }));
    });

    afterEach(() => localStorage.removeItem(LAST_BACKUP_KEY));

    it('shows the days without a backup and links to the settings', async () => {
      localStorage.setItem(LAST_BACKUP_KEY, daysAgo(10));
      await render();

      expect(reminder()).toBe('Bez zálohy 10 dní Zálohovat');
      expect(root.querySelector('.backup a')?.getAttribute('href')).toBe('/settings#backup');
    });

    it('is hidden after a recent backup and outside the notes view', async () => {
      localStorage.setItem(LAST_BACKUP_KEY, daysAgo(1));
      await render();
      expect(reminder()).toBeUndefined();

      localStorage.setItem(LAST_BACKUP_KEY, daysAgo(10));
      await render({ view: 'archive' });
      expect(reminder()).toBeUndefined();
    });
  });

  it('links to the settings', async () => {
    await render();

    const link = [...root.querySelectorAll('a')].find((item) => item.textContent?.trim() === 'Nastavení');
    expect(link?.getAttribute('href')).toBe('/settings');
  });

  describe('search', () => {
    const field = () => root.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
    const status = () => root.querySelector('[aria-live="polite"]')?.textContent?.trim();

    async function type(value: string): Promise<void> {
      field().value = value;
      field().dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    it('filters while typing and announces the count', async () => {
      await render();

      await type('mleko');

      expect(titles()).toEqual(['Poznámka old']);
      expect(status()).toBe('Nalezena 1 poznámka');
      await type('poznámka');
      expect(status()).toBe('Nalezeny 2 poznámky');
    });

    it('keeps relevance order without pinned sections', async () => {
      await render();
      menuButton('old', 'Připnout').click();
      await vi.waitFor(() => expect(root.querySelectorAll('h2').length).toBe(2));

      await type('poznámka');

      expect(root.querySelectorAll('h2').length).toBe(0);
      expect(root.querySelectorAll('ul.notes').length).toBe(1);
    });

    it('starts from the q parameter', async () => {
      await render({ q: 'mléko' });

      expect(field().value).toBe('mléko');
      expect(titles()).toEqual(['Poznámka old']);
    });

    it('writes the query to the URL after a pause', async () => {
      await render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      vi.useFakeTimers();

      try {
        field().value = 'ml';
        field().dispatchEvent(new Event('input'));
        field().value = 'mléko';
        field().dispatchEvent(new Event('input'));
        vi.advanceTimersByTime(URL_DEBOUNCE_MS - 1);
        expect(navigate).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
      } finally {
        vi.useRealTimers();
      }

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate.mock.calls[0][1]).toMatchObject({
        queryParams: { q: 'mléko' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });

    it('saves a pending query to history when a note opens', async () => {
      await render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const replaceState = vi.spyOn(TestBed.inject(Location), 'replaceState');
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      vi.useFakeTimers();

      try {
        field().value = 'mléko';
        field().dispatchEvent(new Event('input'));
        root.querySelector<HTMLElement>('li[data-id="new"] a.body')?.click();
        vi.advanceTimersByTime(URL_DEBOUNCE_MS);
      } finally {
        vi.useRealTimers();
      }

      expect(replaceState).toHaveBeenCalledWith('/?q=ml%C3%A9ko');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('clears the query with Escape', async () => {
      await render();
      await type('mleko');

      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await fixture.whenStable();

      expect(field().value).toBe('');
      expect(titles()).toEqual(['Poznámka new', 'Bez názvu', 'Poznámka old']);
      expect(status()).toBe('');
    });

    it('searches only the current view and tag', async () => {
      await render({ view: 'trash' });
      await type('poznámka');
      expect(titles()).toEqual(['Poznámka trashed']);

      fixture.componentRef.setInput('view', undefined);
      fixture.componentRef.setInput('tag', 'práce');
      await fixture.whenStable();
      expect(titles()).toEqual(['Poznámka new']);
    });

    it('filters by a #tag in the query', async () => {
      await render();

      await type('#domov');

      expect(titles()).toEqual(['Poznámka old']);
    });

    it('shows an empty state for no match', async () => {
      await render();

      await type(' xyz ');

      expect(root.querySelector('.empty')?.textContent?.trim()).toBe('Nic nenalezeno pro „xyz“');
      expect(status()).toBe('Nalezeno 0 poznámek');
    });

    it('keeps the query in view and tag links', async () => {
      await render();

      await type('mléko');

      const archive = [...root.querySelectorAll('nav[aria-label="Pohledy"] a')].find((link) => link.textContent?.trim() === 'Archiv');
      expect(archive?.getAttribute('href')).toBe('/notes?view=archive&q=ml%C3%A9ko');
      expect(root.querySelector('nav[aria-label="Tagy"] a')?.getAttribute('href')).toBe('/notes?tag=domov&q=ml%C3%A9ko');
    });
  });

  it('reports a failed load', async () => {
    vi.spyOn(repository, 'getAll').mockRejectedValue(new Error('idb'));
    fixture = TestBed.createComponent(NotesList);
    root = fixture.nativeElement;
    await fixture.whenStable();

    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('nepodařilo'));
  });

  describe('beside the editor (pane)', () => {
    afterEach(() => localStorage.removeItem(LAYOUT_KEY));

    it('shows compact rows without the heading, filters, FAB and template button and keeps one panel', async () => {
      localStorage.setItem(LAYOUT_KEY, 'grid');
      await repository.put(note('tpl', { isTemplate: true }));
      await categories.put({ id: 'c1', name: 'Práce', icon: 'home', color: 'blue', order: 0, createdAt: '', updatedAt: '' });
      await render({ pane: true });

      expect(titles()).toEqual(['Poznámka new', 'Bez názvu', 'Poznámka old']);
      expect(root.classList).toContain('pane');
      expect(root.classList).not.toContain('grid');
      expect(root.classList).not.toContain('with-templates');
      expect(root.querySelector('ul.notes.grid')).toBeNull();
      expect(root.querySelector('h1, #obsah, .chips, .fab, .from-template')).toBeNull();
      expect(root.querySelector('input[type="search"]')).not.toBeNull();
      expect(root.querySelectorAll('tn-bottom-nav')).toHaveLength(1);
    });

    it('keeps the view and search in card links', async () => {
      await TestBed.inject(Router).navigateByUrl('/?view=archive&q=Pozn');
      await render({ view: 'archive', q: 'Pozn', pane: true });

      expect(root.querySelector('li[data-id="archived"] a.body')?.getAttribute('href')).toBe('/note/archived?view=archive&q=Pozn');
    });

    it('focuses the open note after the note above it is deleted', async () => {
      await render({ pane: true, openId: 'untitled' });

      menuButton('new', 'Smazat').click();

      await vi.waitFor(() => expect(titles()).toEqual(['Bez názvu', 'Poznámka old']));
      await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('li[data-id="untitled"] a.body')));
    });

    it('marks the note open in the editor and leaves its actions to the editor', async () => {
      await render({ pane: true, openId: 'old' });
      const link = root.querySelector<HTMLElement>('li[data-id="old"] a.body');

      expect(link?.getAttribute('aria-current')).toBe('page');
      expect(root.querySelector('li[data-id="old"] .actions, #menu-old')).toBeNull();
      expect(root.querySelector('li[data-id="new"] a.body')?.hasAttribute('aria-current')).toBe(false);
      link?.focus();
      link?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
      await fixture.whenStable();
      expect(repository.notes.get('old')?.deletedAt).toBeUndefined();
    });

    it('clears the search with Escape without closing the editor', async () => {
      await render({ pane: true, q: 'mléko' });
      const search = root.querySelector('input[type="search"]') as HTMLInputElement;
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      search.dispatchEvent(event);
      await fixture.whenStable();

      expect(event.defaultPrevented).toBe(true);
      expect(search.value).toBe('');
    });
  });

  it('returns focus to the card of the note closed beside the list', async () => {
    TestBed.inject(Router).resetConfig([{ path: 'notes', component: NotesList }]);
    const harness = await RouterTestingHarness.create();
    await TestBed.inject(Router).navigate(['/notes'], { state: { focus: 'old' } });
    await harness.fixture.whenStable();

    await vi.waitFor(() => expect(document.activeElement?.matches('li[data-id="old"] a.body')).toBe(true));
  });

  describe('keyboard shortcuts', () => {
    afterEach(() => localStorage.removeItem(SHORTCUTS_KEY));

    function press(key: string, target: Element = document.activeElement ?? document.body): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    }

    const focusedId = () => document.activeElement?.closest<HTMLElement>('li[data-id]')?.dataset['id'];

    it('moves between notes with the arrow keys', async () => {
      await render();
      (document.activeElement as HTMLElement | null)?.blur();

      press('ArrowDown');
      expect(focusedId()).toBe('new');
      press('ArrowDown');
      expect(focusedId()).toBe('untitled');
      press('ArrowUp');
      press('ArrowUp');
      expect(focusedId()).toBe('new');
    });

    it('focuses the search with / and leaves typing alone', async () => {
      await render();
      const search = root.querySelector('input[type="search"]') as HTMLInputElement;

      expect(press('/', document.body).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(search);
      expect(press('n', search).defaultPrevented).toBe(false);
    });

    it('focuses the search with Ctrl+F', async () => {
      await render();
      const event = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(root.querySelector('input[type="search"]'));
    });

    it('pins and archives the focused note', async () => {
      await render();
      root.querySelector<HTMLElement>('li[data-id="old"] a.body')?.focus();

      press('p');
      await vi.waitFor(() => expect(repository.notes.get('old')?.pinned).toBe(true));
      await fixture.whenStable();
      await vi.waitFor(() => expect(document.activeElement?.matches('li[data-id="old"] a.body')).toBe(true));
      press('A');
      await vi.waitFor(() => expect(repository.notes.get('old')?.archived).toBe(true));
    });

    it('moves the focused note to the trash with Delete', async () => {
      await render();
      root.querySelector<HTMLElement>('li[data-id="new"] a.body')?.focus();

      press('Delete');
      await vi.waitFor(() => expect(repository.notes.get('new')?.deletedAt).toBeTruthy());
    });

    it('opens a new note with N and the overview with ?', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await render();

      press('n', document.body);
      press('d', document.body);
      press('?', document.body);

      expect(navigate).toHaveBeenCalledWith(['/new']);
      expect(navigate).toHaveBeenCalledWith(['/today']);
      expect(navigate).toHaveBeenCalledWith(['/settings/zkratky']);
    });

    it('reacts beside the editor only with focus inside the list', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await render({ pane: true });

      expect(press('n', document.body).defaultPrevented).toBe(false);
      expect(press('/', document.body).defaultPrevented).toBe(false);
      expect(navigate).not.toHaveBeenCalled();

      root.querySelector<HTMLElement>('li[data-id="new"] a.body')?.focus();
      press('ArrowDown');
      expect(focusedId()).toBe('untitled');
      press('n');
      expect(navigate).toHaveBeenCalledWith(['/new']);
    });

    it('does nothing when turned off', async () => {
      localStorage.setItem(SHORTCUTS_KEY, 'off');
      await render();

      expect(press('/', document.body).defaultPrevented).toBe(false);
      expect(document.activeElement).not.toBe(root.querySelector('input[type="search"]'));
    });
  });
});
