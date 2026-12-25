package cz.petriczech.tapnote;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Most mezi aplikací a widgetem „Můj den“ (src/app/core/native/widget-sync.ts)
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    // Aplikace zrcadlí do widgetu otevřené úkoly s datem, Můj den z nich vybere widget
    @PluginMethod
    public void sync(PluginCall call) {
        MyDayWidgetStore.saveTasks(getContext(), call.getArray("tasks", new JSArray()));
        call.resolve();
    }

    // Jen dotaz bez převzetí: aplikace před ním stáhne změny z jiných zařízení
    @PluginMethod
    public void hasToggles(PluginCall call) {
        JSObject result = new JSObject();
        result.put("value", MyDayWidgetStore.hasToggles(getContext()));
        call.resolve(result);
    }

    // Odškrtnutí z widgetu se předají aplikaci a fronta se vyprázdní
    @PluginMethod
    public void takeToggles(PluginCall call) {
        JSObject result = new JSObject();
        result.put("toggles", MyDayWidgetStore.takeToggles(getContext()));
        call.resolve(result);
    }
}
