import { inject, Injector, Service } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { liveQuery } from 'dexie';
import { Subject } from 'rxjs';
import { hasSession } from '../firebase/auth.service';
import { Task } from '../model/task';
import { localDate, queryTasks } from '../model/task-query';
import { TasksRepository } from '../storage/tasks-repository';
import { TaskActions } from '../tasks/task-actions';

// Řádek widgetu „Můj den“; podle dat widget vybírá úkoly pro aktuální den sám, i po půlnoci bez otevření aplikace
export interface WidgetTask {
  id: string;
  title: string;
  important: boolean;
  myDay?: string;
  dueDate?: string;
}

// Odškrtnutí ve widgetu čekající na přenos do aplikace
export interface WidgetToggle {
  id: string;
  done: boolean;
  at: string;
}

// Nativní plugin v android/…/WidgetBridgePlugin.java
interface WidgetBridgePlugin {
  sync(options: { tasks: WidgetTask[] }): Promise<void>;
  hasToggles(): Promise<{ value: boolean }>;
  takeToggles(): Promise<{ toggles: WidgetToggle[] }>;
}

export const WidgetBridge = registerPlugin<WidgetBridgePlugin>('WidgetBridge');

/** Nejdelší čekání na změny z jiných zařízení, než se odškrtnutí z widgetu převezmou. */
export const CATCH_UP_LIMIT_MS = 10_000;

// Otevřené úkoly, které jsou nebo někdy budou v Můj den, ve stejném pořadí jako v aplikaci; výběr pro konkrétní den
// dělá MyDayWidgetStore.inMyDay()
export function widgetTasks(tasks: Task[], today: string): WidgetTask[] {
  return queryTasks(tasks, 'all', today)
    .open.filter(({ myDay, dueDate }) => dueDate !== undefined || (myDay !== undefined && myDay >= today))
    .map(({ id, title, important, myDay, dueDate }) => ({ id, title, important, myDay, dueDate }));
}

// Widget nevidí do IndexedDB: aplikace mu zrcadlí snapshot a po spuštění a návratu převezme odškrtnutí z widgetu
@Service()
export class WidgetSync {
  private readonly repository = inject(TasksRepository);
  private readonly actions = inject(TaskActions);
  private readonly injector = inject(Injector);
  // Převzatá odškrtnutí změnila úkoly; otevřený seznam je načte znovu
  readonly applied = new Subject<void>();
  private refreshes = 0;

  async start(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    void App.addListener('resume', () => void this.refresh());
    // Každá změna úkolů v Dexie (i z jiného místa aplikace) snapshot obnoví
    liveQuery(() => this.repository.getAll()).subscribe({ next: (tasks) => void this.sync(tasks), error: () => undefined });
    await this.refresh();
  }

  // Po spuštění a návratu se převezmou odškrtnutí z widgetu a snapshot se obnoví
  async refresh(): Promise<void> {
    const current = ++this.refreshes;
    if ((await WidgetBridge.hasToggles()).value) {
      await this.catchUp();
      // Mezitím přišel další návrat do aplikace: frontu převezme až jeho běh, po vlastním stažení změn
      if (current !== this.refreshes) {
        return;
      }
      await this.applyToggles();
    }
    await this.sync(await this.repository.getAll());
  }

  // Vyhrává novější záznam celý, proto by odškrtnutí zastaralé místní verze přebilo úpravu nebo smazání úkolu
  // z jiného zařízení. Změny se nejdřív stáhnou, odškrtnutí zatím čekají v nativní frontě (neztratí se ani
  // zavřením aplikace); bez přihlášení, připojení nebo odpovědi serveru se převezmou bez toho.
  private async catchUp(): Promise<void> {
    if (!hasSession()) {
      return;
    }
    const synced = import('../firebase/sync.service').then((module) => this.injector.get(module.SyncService).catchUp());
    await Promise.race([synced, new Promise((resolve) => setTimeout(resolve, CATCH_UP_LIMIT_MS))]).catch(() => undefined);
  }

  // Dokončení přes TaskActions jako v aplikaci, completedAt ale podle času odškrtnutí ve widgetu
  // (aplikace se může otevřít až další den a úkol by se počítal mezi dnešní hotové)
  async applyToggles(): Promise<void> {
    const { toggles } = await WidgetBridge.takeToggles();
    for (const toggle of toggles) {
      const task = await this.repository.get(toggle.id);
      if (task && task.done !== toggle.done) {
        await this.actions.update(task, { done: toggle.done, completedAt: toggle.done ? toggle.at : undefined });
      }
    }
    this.applied.next();
  }

  private sync(tasks: Task[]): Promise<void> {
    return WidgetBridge.sync({ tasks: widgetTasks(tasks, localDate(new Date())) }).catch(() => undefined);
  }
}
