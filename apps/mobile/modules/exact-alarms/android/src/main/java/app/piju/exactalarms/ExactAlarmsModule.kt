package app.piju.exactalarms

import android.app.AlarmManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Whether expo-notifications may schedule a local reminder EXACTLY
 * (`setExactAndAllowWhileIdle`), and the system page that grants it.
 * Without the grant expo falls back to an inexact alarm, and the phone stops
 * reporting its reminders so the server pushes them too.
 * See dev-docs/2026-09-25-phone-local-reminders.md.
 */
class ExactAlarmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PijuExactAlarms")

    Function("canScheduleExactAlarms") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Function true
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      context.getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() ?: false
    }

    Function("openExactAlarmSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
        context.startActivity(
          Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
      }
    }
  }
}
