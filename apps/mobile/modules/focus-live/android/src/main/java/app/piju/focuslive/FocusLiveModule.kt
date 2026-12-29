package app.piju.focuslive

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android's counterpart of the iOS Focus Live Activity: one ongoing
 * notification whose countdown the SYSTEM draws (`setUsesChronometer` +
 * `setChronometerCountDown` + `setWhen`), so nothing ticks in JS.
 *
 * ⚠️ ANDROID 16+ (API 36) PROMOTES IT TO A LIVE UPDATE — the status-bar chip
 * and the lock-screen slot — through `setRequestPromotedOngoing`, which is an
 * extra older releases ignore. Promotion also needs `ongoing`, a title, no
 * custom view and no `colorized`; `setColor` alone is only the accent.
 *
 * ⚠️ THE BREAK FLIP HAS NO JS. At show time in the focus phase an inexact
 * `setAndAllowWhileIdle` alarm is set for the focus end; [FocusBreakReceiver]
 * gets the same six values back and calls [FocusLive.show] again, which now
 * finds the break phase. Inexact is D19's accepted trade: in Doze the flip can
 * land minutes late, and until then the chronometer reads past zero. The
 * break variant times itself out at the break's end (the banner carries the
 * news); a phone rebooted mid-run loses both, as it loses every notification.
 *
 * ⚠️ NO WRITES. Stop and the tap only OPEN the app (`piju://focus?stop=<runToken>`,
 * `piju://focus`): the run is settled by the JS store, never from here. The
 * token is the run's own `client_token` — `piju://focus` is a public scheme
 * any app or page can fire, so the JS side (`Shell.tsx`'s `stopRun`) settles
 * only when the token matches what is actually stored.
 */
class FocusLiveModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PijuFocusLive")

    Function("show") { title: String, focusWord: String, breakWord: String, focusEnds: Double, breakEnds: Double, stopLabel: String, runToken: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      FocusLive.show(context, FocusLive.Run(title, focusWord, breakWord, focusEnds.toLong(), breakEnds.toLong(), stopLabel, runToken))
    }

    Function("end") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      FocusLive.end(context)
    }
  }
}

object FocusLive {
  private const val TAG = "piju.focus.live"
  private const val ID = 1
  /** The channel `focus-notify.ts` creates through expo-notifications; made here with the same id only when it does not exist yet. */
  private const val CHANNEL = "focus"
  private const val FOCUS_URL = "piju://focus"

  /** The Stop action's deep link, gated by the run's own token (see the class docblock). */
  private fun stopUrl(runToken: String) = "piju://focus?stop=$runToken"

  data class Run(
    val title: String, val focusWord: String, val breakWord: String,
    val focusEnds: Long, val breakEnds: Long, val stopLabel: String, val runToken: String,
  ) {
    fun toBundle() = Bundle().apply {
      putString("title", title); putString("focusWord", focusWord); putString("breakWord", breakWord)
      putLong("focusEnds", focusEnds); putLong("breakEnds", breakEnds); putString("stopLabel", stopLabel)
      putString("runToken", runToken)
    }

    companion object {
      fun from(b: Bundle) = Run(
        b.getString("title", ""), b.getString("focusWord", ""), b.getString("breakWord", ""),
        b.getLong("focusEnds"), b.getLong("breakEnds"), b.getString("stopLabel", ""), b.getString("runToken", ""),
      )
    }
  }

  /** Posts the phase `run` is in now (replacing whatever is up), or ends it once the run is over. */
  fun show(context: Context, run: Run) {
    val now = System.currentTimeMillis()
    val manager = NotificationManagerCompat.from(context)

    cancelFlip(context)

    if (now >= run.breakEnds && now >= run.focusEnds) return end(context)
    // Notifications switched off (or POST_NOTIFICATIONS not granted): nothing to post, and `notify` would throw.
    if (!manager.areNotificationsEnabled()) return

    if (manager.getNotificationChannelCompat(CHANNEL) == null) {
      manager.createNotificationChannel(
        NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH).setName("Focus").build()
      )
    }

    val inFocus = now < run.focusEnds
    val endsAt = if (inFocus) run.focusEnds else run.breakEnds
    val word = if (inFocus) run.focusWord else run.breakWord
    val hasBreak = run.breakEnds > run.focusEnds

    val builder = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(smallIcon(context))
      .setColor(0xFF667EEA.toInt())
      .setContentTitle(run.title.ifEmpty { word })
      .setContentText(if (run.title.isEmpty()) null else word)
      .setWhen(endsAt)
      .setShowWhen(true)
      .setUsesChronometer(true)
      .setChronometerCountDown(true)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      // Started from the app, which is on screen: no heads-up, no sound.
      .setSilent(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setContentIntent(open(context, FOCUS_URL, 0))
      .addAction(0, run.stopLabel, open(context, stopUrl(run.runToken), 1))

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) builder.setRequestPromotedOngoing(true)
    // The last phase leaves on its own; the focus phase stays up until the flip replaces it.
    if (!inFocus || !hasBreak) builder.setTimeoutAfter(endsAt - now)

    @Suppress("MissingPermission") // areNotificationsEnabled() above is the runtime check.
    manager.notify(TAG, ID, builder.build())

    if (inFocus && hasBreak) scheduleFlip(context, run)
  }

  fun end(context: Context) {
    cancelFlip(context)
    NotificationManagerCompat.from(context).cancel(TAG, ID)
  }

  private fun smallIcon(context: Context): Int =
    // expo-notifications' plugin writes `notification_icon` from app.json; the launcher icon if a build lacks it.
    context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: context.applicationInfo.icon

  private fun open(context: Context, url: String, code: Int): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun flip(context: Context, run: Run?, flags: Int): PendingIntent? {
    val intent = Intent(context, FocusBreakReceiver::class.java)
    run?.let { intent.putExtras(it.toBundle()) }

    return PendingIntent.getBroadcast(context, 0, intent, flags or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun scheduleFlip(context: Context, run: Run) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    // Inexact on purpose: no SCHEDULE_EXACT_ALARM, and D19 accepts a late flip.
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, run.focusEnds, flip(context, run, PendingIntent.FLAG_UPDATE_CURRENT)!!)
  }

  private fun cancelFlip(context: Context) {
    val pending = flip(context, null, PendingIntent.FLAG_NO_CREATE) ?: return
    context.getSystemService(AlarmManager::class.java)?.cancel(pending)
    pending.cancel()
  }
}

/** The focus end's alarm: repost for the break. A run ended since then cancelled this alarm with the notification. */
class FocusBreakReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val extras = intent.extras ?: return
    FocusLive.show(context, FocusLive.Run.from(extras))
  }
}
