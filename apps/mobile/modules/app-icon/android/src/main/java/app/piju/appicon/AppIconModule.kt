package app.piju.appicon

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The launcher icon on Android, switched between `.MainActivity<Name>` aliases
 * (`plugins/with-app-icons.js`: the primary icon is `.MainActivityDefault`).
 * `.MainActivity` itself is never disabled — expo-alternate-app-icons disabled
 * it, and AppCompat then recreated the activity forever under a forced theme.
 */
class AppIconModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PijuAppIcon")

    // ⚠️ ONE-TIME MIGRATION: an icon chosen by the old library left `.MainActivity`
    // disabled and its alias enabled. Re-enable the activity (no longer a launcher
    // entry) and drop the primary alias, so the chosen icon stays the only one.
    OnCreate {
      val context = appContext.reactContext ?: return@OnCreate
      val main = component(context, "")
      if (context.packageManager.getComponentEnabledSetting(main) == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
        set(context, component(context, "Default"), false)
        set(context, main, true)
      }
    }

    /** The first of `names` whose alias is enabled, or null. */
    Function("current") { names: List<String> ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      names.firstOrNull { enabled(context, component(context, it)) }
    }

    /** Enables `.MainActivity<name>`, then disables every other alias in `names`. */
    Function("set") { name: String, names: List<String> ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      set(context, component(context, name), true)
      names.filter { it != name }.forEach { set(context, component(context, it), false) }
    }
  }

  private fun component(context: Context, suffix: String) = ComponentName(context.packageName, "${context.packageName}.MainActivity$suffix")

  private fun enabled(context: Context, component: ComponentName): Boolean =
    when (context.packageManager.getComponentEnabledSetting(component)) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> try {
        context.packageManager.getActivityInfo(component, PackageManager.MATCH_DISABLED_COMPONENTS).enabled
      } catch (_: PackageManager.NameNotFoundException) {
        false
      }
      else -> false
    }

  private fun set(context: Context, component: ComponentName, on: Boolean) =
    context.packageManager.setComponentEnabledSetting(
      component,
      if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
      PackageManager.DONT_KILL_APP
    )
}
