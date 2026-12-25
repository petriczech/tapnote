import { inject } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppUpdate } from '../update/app-update';
import { Undo, UNDO_MS } from './undo';
import { UndoBar } from './undo-bar';

describe('UndoBar', () => {
  let fixture: ComponentFixture<UndoBar>;
  let root: HTMLElement;
  let undo: Undo;
  let versions: Subject<VersionEvent>;
  let checkForUpdate: ReturnType<typeof vi.fn>;

  const READY = { type: 'VERSION_READY' } as VersionEvent;
  const bar = () => root.querySelector('.bar span')?.textContent;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    versions = new Subject();
    checkForUpdate = vi.fn(() => Promise.reject(new Error('offline')));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          ...['tasks', 'notes', 'task/:id'].map((path) => ({ path, children: [] })),
          // Přesměrování ve strážci jako u Dnešní poznámky, tedy dvě navigace za sebou
          { path: 'today', children: [], canActivate: [() => inject(Router).parseUrl('/task/a')] },
        ]),
        { provide: SwUpdate, useValue: { versionUpdates: versions, isEnabled: true, checkForUpdate } },
      ],
    });
    fixture = TestBed.createComponent(UndoBar);
    root = fixture.nativeElement;
    undo = TestBed.inject(Undo);
    document.body.append(root);
    onTestFinished(() => root.remove());
    await fixture.whenStable();
  });

  it('keeps an empty polite status region in the page', () => {
    expect(root.getAttribute('role')).toBe('status');
    expect(root.getAttribute('aria-live')).toBe('polite');
    expect(root.textContent?.trim()).toBe('');
  });

  it('shows the text with Zpět and runs the undo on click', async () => {
    const action = vi.fn(async () => undefined);
    undo.show('Úkol je hotový.', 'a', action);
    await fixture.whenStable();

    expect(root.querySelector('span')?.textContent).toBe('Úkol je hotový.');
    root.querySelector('button')?.click();
    await vi.waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await fixture.whenStable();

    expect(root.querySelector('.bar')).toBeNull();
  });

  it('shows a failed undo as text without Zpět', async () => {
    undo.show('Úkol je hotový.', 'a', () => Promise.reject(new Error('update failed')));
    await fixture.whenStable();

    root.querySelector('button')?.click();
    await vi.waitFor(() => expect(undo.message()?.text).toBe('Změnu se nepodařilo uložit.'));
    await fixture.whenStable();

    expect(root.querySelector('span')?.textContent).toBe('Změnu se nepodařilo uložit.');
    expect(root.querySelector('button')).toBeNull();
  });

  it('stays while the focus or the mouse is inside and hides after both leave', async () => {
    undo.show('Úkol je smazaný.', 'a', async () => undefined);
    await fixture.whenStable();
    const button = root.querySelector('button') as HTMLButtonElement;

    button.focus();
    vi.advanceTimersByTime(UNDO_MS * 2);
    await fixture.whenStable();
    expect(root.querySelector('.bar')).not.toBeNull();

    button.blur();
    root.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(UNDO_MS * 2);
    await fixture.whenStable();
    expect(root.querySelector('.bar')).not.toBeNull();

    root.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    vi.advanceTimersByTime(UNDO_MS);
    await fixture.whenStable();
    expect(root.querySelector('.bar')).toBeNull();
  });

  it('does not stay for a touch on the bar', async () => {
    undo.show('Úkol je hotový.', 'a', async () => undefined);
    await fixture.whenStable();

    root.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }));
    vi.advanceTimersByTime(UNDO_MS);
    await fixture.whenStable();

    expect(root.querySelector('.bar')).toBeNull();
  });

  it('hides on navigation', async () => {
    undo.show('Úkol je hotový.', 'a', async () => undefined);
    await fixture.whenStable();

    await TestBed.inject(Router).navigateByUrl('/notes');

    expect(undo.message()).toBeUndefined();
  });

  it('offers a new version on the task list and reloads the page', async () => {
    const reload = vi.spyOn(TestBed.inject(AppUpdate), 'reload').mockReturnValue();
    await TestBed.inject(Router).navigateByUrl('/tasks');
    versions.next({ type: 'VERSION_DETECTED' } as VersionEvent);
    await fixture.whenStable();
    expect(bar()).toBeUndefined();

    versions.next(READY);
    vi.advanceTimersByTime(UNDO_MS * 2);
    await fixture.whenStable();
    expect(bar()).toBe('Je připravená nová verze.');

    const button = root.querySelector('button');
    expect(button?.textContent).toBe('Načíst');
    button?.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits with the new version until the user returns to the task list, then hides it on navigation', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/task/a');
    versions.next(READY);
    await fixture.whenStable();
    expect(bar()).toBeUndefined();

    await router.navigateByUrl('/tasks');
    await fixture.whenStable();
    expect(bar()).toBe('Je připravená nová verze.');

    await router.navigateByUrl('/notes');
    await router.navigateByUrl('/tasks');
    await fixture.whenStable();
    expect(bar()).toBeUndefined();
  });

  it('stays when only the view or the category of the task list changes', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/tasks?view=all');
    versions.next(READY);
    await router.navigateByUrl('/tasks?view=all&category=home');
    await fixture.whenStable();

    expect(bar()).toBe('Je připravená nová verze.');
  });

  it('keeps the new version for later when Zpět covered it until the user left', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/tasks');
    undo.show('Úkol je smazaný.', 'a', async () => undefined);
    versions.next(READY);
    await router.navigateByUrl('/today');
    expect(router.url).toBe('/task/a');
    await router.navigateByUrl('/tasks');
    await fixture.whenStable();

    expect(bar()).toBe('Je připravená nová verze.');
  });

  it('gives way to Zpět and comes back after it', async () => {
    await TestBed.inject(Router).navigateByUrl('/tasks');
    versions.next(READY);
    undo.show('Úkol je hotový.', 'a', async () => undefined);
    await fixture.whenStable();
    expect(bar()).toBe('Úkol je hotový.');

    vi.advanceTimersByTime(UNDO_MS);
    await fixture.whenStable();
    expect(bar()).toBe('Je připravená nová verze.');
  });

  it('looks for a new version when the page becomes visible again', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdate).not.toHaveBeenCalled();

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });
});
