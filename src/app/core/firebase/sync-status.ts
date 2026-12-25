import { Service, signal } from '@angular/core';
import type { SyncState } from './sync.service';

// Texty stavů společné pro stránku Synchronizace a ikonu v navigaci
export const STATES: Partial<Record<SyncState, string>> = {
  idle: 'Synchronizováno',
  syncing: 'Synchronizuje se…',
  offline: 'Offline. Změny se odešlou po připojení.',
  error: 'Synchronizace selhala. Zkusí se to znovu.',
};
export const DENIED = 'Tento účet nemá k synchronizaci přístup.';
export const rejectedText = (count: number) => `Server odmítl některé záznamy (${count}).`;

// Stav synchronizace mimo SyncService: navigace ho čte bez načtení sync.service a Firebase, bez přihlášení zůstává 'off'
@Service()
export class SyncStatus {
  readonly state = signal<SyncState>('off');
  /** Stav před právě běžící synchronizací; ikona ho při 'syncing' drží, aby při opakování po chybě neblikala. */
  readonly before = signal<SyncState>('off');
  /** Počet změn čekajících na odeslání. */
  readonly pending = signal(0);
  /** Počet záznamů, které server odmítl (zůstávají ve frontě, stav je 'error'). */
  readonly rejected = signal(0);
}
