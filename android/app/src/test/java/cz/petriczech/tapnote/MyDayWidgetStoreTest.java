package cz.petriczech.tapnote;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

// Výběr úkolů widgetu se musí shodovat s pohledem Můj den v aplikaci (src/app/core/model/task-query.ts)
public class MyDayWidgetStoreTest {

    private static final String TODAY = "2026-10-26";

    @Test
    public void showsTasksForTodayAndOverdueOnes() {
        assertTrue(MyDayWidgetStore.inMyDay(TODAY, "", TODAY));
        assertTrue(MyDayWidgetStore.inMyDay("", TODAY, TODAY));
        assertTrue(MyDayWidgetStore.inMyDay("", "2026-10-25", TODAY));
        assertTrue(MyDayWidgetStore.inMyDay("", "2025-12-31", TODAY));
        // Přidaný na dnešek, termín až později
        assertTrue(MyDayWidgetStore.inMyDay(TODAY, "2026-11-02", TODAY));
    }

    @Test
    public void hidesOtherDays() {
        assertFalse(MyDayWidgetStore.inMyDay("", "", TODAY));
        assertFalse(MyDayWidgetStore.inMyDay("2026-10-25", "", TODAY));
        assertFalse(MyDayWidgetStore.inMyDay("", "2026-10-27", TODAY));
        assertFalse(MyDayWidgetStore.inMyDay("2026-10-25", "2026-10-27", TODAY));
    }
}
