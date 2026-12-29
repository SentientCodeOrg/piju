package app.piju.todaywidget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * What expo-widgets 58 does not give Android's "Today" widget (see `src/ui/widget/host.ts`):
 *
 * ⚠️ `props()` READS THE WIDGET'S STORED PROPS, which expo-widgets has no JS
 * getter for on Android (no `getTimeline`). A tick merges `{ ticked }` into
 * them with the app closed, so this is how the app finds the ticks to drain.
 * The key and the preferences file are expo-widgets' own
 * (`WidgetsStorage.kt`, `WidgetObject.kt`): an upgrade that moves them makes
 * this read null and the next write drops pending ticks, so
 * `host.test.ts` pins both names against expo-widgets' Kotlin.
 *
 * ⚠️ `scheduleRedraw()` STANDS IN FOR THE iOS TIMELINE. `updateTimeline` is a
 * no-op on Android and the widget declares `updatePeriodMillis="0"`, so
 * nothing redraws it at midnight. The host stores tomorrow's entry as `next`,
 * the layout picks it once `Date.now()` passes `next.at`, and an inexact
 * non-waking alarm at `next.at` asks the provider to redraw — delivered, at
 * worst, when the phone next wakes, which is when anybody looks. A reboot drops
 * alarms; [TodayRedrawReceiver] sets it again on BOOT_COMPLETED.
 */
class TodayWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PijuTodayWidget")

    Function("props") { TodayWidget.props(context()) }

    Function("scheduleRedraw") { TodayWidget.scheduleRedraw(context()) }
  }

  private fun context(): Context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
}

object TodayWidget {
  private const val NAME = "Today"

  /** Every kind the app writes the same props to (`host.ts`); all of them switch to `next` at midnight. */
  private val KINDS = listOf(NAME, "LatestTasks", "Spaces")

  fun props(context: Context): String? =
    context.applicationContext
      .getSharedPreferences("expo.modules.widgets", Context.MODE_PRIVATE)
      .getString("__expo_widgets_${NAME}_props", null)

  fun scheduleRedraw(context: Context) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val intent = Intent(context, TodayRedrawReceiver::class.java).setAction(REDRAW)
    val pending = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val at = props(context)?.let { runCatching { JSONObject(it).optJSONObject("next")?.optLong("at") }.getOrNull() }

    if (at == null || at <= System.currentTimeMillis()) {
      alarms.cancel(pending)
    } else {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC, at, pending)
    }
  }

  /** The same APPWIDGET_UPDATE a launcher sends: Glance re-evaluates the layout for every placed instance, of every kind. */
  fun redraw(context: Context) {
    for (kind in KINDS) {
      val provider = ComponentName(context.packageName, "${context.packageName}.${kind}Provider")
      val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(provider)

      if (ids.isEmpty()) continue

      context.sendBroadcast(
        Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).setComponent(provider).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
      )
    }
  }

  internal const val REDRAW = "app.piju.todaywidget.REDRAW"
}

class TodayRedrawReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED -> TodayWidget.scheduleRedraw(context)
      TodayWidget.REDRAW -> TodayWidget.redraw(context)
    }
  }
}
