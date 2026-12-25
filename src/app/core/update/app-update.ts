import { computed, DOCUMENT, inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { Undo } from '../undo/undo';

// Upozornění se ukazuje jen na seznamu úkolů, kde aplikace začíná; lišta bez časového limitu by jinde překrývala
// psaný text (editor, detail úkolu) nebo tlačítka „Ze šablony“ a Kategorií
const START = /^\/tasks\b/;

// Nová verze stažená service workerem; upozornění ukazuje lišta v kostře aplikace
@Service()
export class AppUpdate {
  private readonly document = inject(DOCUMENT);
  private readonly updates = inject(SwUpdate);
  private readonly undo = inject(Undo);
  private readonly ready = signal(false);
  private readonly start = signal(false);
  // Zpět má přednost
  readonly visible = computed(() => this.ready() && this.start() && !this.undo.message());

  constructor() {
    this.updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event.type === 'VERSION_READY') {
        this.ready.set(true);
      }
    });
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        // Upozornění bez reakce zmizí odchodem ze seznamu (přepnutí pohledu nebo kategorie ho nechá) a nová verze se
        // načte při dalším spuštění; zakryté lištou Zpět nikdo neviděl, zůstane na příště
        if (event instanceof NavigationStart && !START.test(event.url)) {
          if (this.visible()) {
            this.ready.set(false);
          }
          // Hned na začátku, aby se po skrytí lišty Zpět upozornění neukázalo a další přesměrování ho nezahodilo
          this.start.set(false);
        }
        if (event instanceof NavigationEnd) {
          this.start.set(START.test(event.urlAfterRedirects));
        }
      });
  }

  // Service worker hledá novou verzi sám jen při načtení stránky, nainstalovaná aplikace ale zůstává otevřená na pozadí
  check(): void {
    if (this.updates.isEnabled && this.document.visibilityState === 'visible') {
      void this.updates.checkForUpdate().catch(() => undefined);
    }
  }

  // Novou verzi dostane stránka až novým načtením; activateUpdate() bez něj by mohl rozbít líně načítané části
  reload(): void {
    this.document.location.reload();
  }
}
