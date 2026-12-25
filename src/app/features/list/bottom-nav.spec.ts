import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SyncStatus } from '../../core/firebase/sync-status';
import type { SyncState } from '../../core/firebase/sync.service';
import { ICONS } from '../../core/icons/icons';
import { BottomNav } from './bottom-nav';

describe('BottomNav sync problem', () => {
  let fixture: ComponentFixture<BottomNav>;
  let status: SyncStatus;

  const root = () => fixture.nativeElement as HTMLElement;
  const settings = () => root().querySelector('nav a[href="/settings"]') as HTMLElement;
  const icon = () => settings().querySelector('.sync');
  const name = () => settings().textContent?.replace(/\s+/g, ' ').trim();

  async function show(state: SyncState, { pending = 0, rejected = 0, before = 'off' as SyncState } = {}): Promise<void> {
    status.state.set(state);
    status.pending.set(pending);
    status.rejected.set(rejected);
    status.before.set(before);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [BottomNav], providers: [provideRouter([])] });
    status = TestBed.inject(SyncStatus);
    fixture = TestBed.createComponent(BottomNav);
    fixture.componentRef.setInput('current', 'tasks');
    await fixture.whenStable();
  });

  const WARNING = { glyph: ICONS.cloudWarning, error: true };
  const visible = [
    { state: 'error', text: 'Synchronizace selhala. Zkusí se to znovu.', ...WARNING },
    { state: 'denied', text: 'Tento účet nemá k synchronizaci přístup.', ...WARNING },
    { state: 'error', rejected: 2, pending: 2, text: 'Server odmítl některé záznamy (2).', ...WARNING },
    // Odmítnuté záznamy zůstávají ve frontě, offline je nezakryje
    { state: 'offline', rejected: 1, pending: 1, text: 'Server odmítl některé záznamy (1).', ...WARNING },
    { state: 'offline', pending: 1, text: 'Offline. Změny se odešlou po připojení.', glyph: ICONS.cloudSlash, error: false },
  ] as const;

  for (const { state, text, glyph, error, ...counts } of visible) {
    it(`shows ${state} ${JSON.stringify(counts)} on the settings link`, async () => {
      await show(state, counts);

      expect(icon()?.querySelector('path')?.getAttribute('d')).toBe(glyph);
      expect(icon()?.classList.contains('error')).toBe(error);
      expect(settings().querySelector('.gear')?.getAttribute('title')).toBe(text);
      expect(name()).toBe(`Nastavení ${text}`);
      expect(root().querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    });
  }

  for (const [state, pending] of [['off', 0], ['idle', 0], ['syncing', 3], ['offline', 0]] as const) {
    it(`shows nothing for ${state} with ${pending} pending`, async () => {
      await show(state, { pending });

      expect(icon()).toBeNull();
      expect(settings().querySelector('.gear')?.hasAttribute('title')).toBe(false);
      expect(name()).toBe('Nastavení');
    });
  }

  it('keeps the icon in place while a failed sync retries and removes it after success', async () => {
    await show('error');
    const shown = icon();

    await show('syncing', { before: 'error' });
    expect(icon()).toBe(shown);
    expect(name()).toBe('Nastavení Synchronizace selhala. Zkusí se to znovu.');

    await show('error', { before: 'error' });
    expect(icon()).toBe(shown);

    await show('idle', { before: 'error' });
    expect(icon()).toBeNull();
  });
});
