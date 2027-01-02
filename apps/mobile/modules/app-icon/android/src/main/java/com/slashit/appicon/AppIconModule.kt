package com.slashit.appicon

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Android closes the app when its icon changes. So it waits until nobody sees the app, and what was just saved is on its way. */
private const val OUT_OF_SIGHT = 3_000L

class AppIconModule : Module() {
  private val later = Handler(Looper.getMainLooper())
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AppIcon")

    Function("show") { winter: Boolean ->
      later.removeCallbacksAndMessages(null)
      // When it goes wrong, the icon stays as it is. That is no reason to crash.
      later.postDelayed({ runCatching { if (isLeft()) change(winter) } }, OUT_OF_SIGHT)
    }

    // Whoever is back at once may be on another page the next time they leave.
    OnActivityEntersForeground { later.removeCallbacksAndMessages(null) }

    OnDestroy { later.removeCallbacksAndMessages(null) }
  }

  /** Not while it is still on the screen, and not while it waits for a picture, the camera or an answer that opened on top of it. */
  private fun isLeft(): Boolean {
    val state = RunningAppProcessInfo().also { ActivityManager.getMyMemoryState(it) }
    val tasks = (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).appTasks
    return state.importance > RunningAppProcessInfo.IMPORTANCE_VISIBLE && tasks.all { (it.taskInfo?.numActivities ?: 0) <= 1 }
  }

  private fun change(winter: Boolean) {
    val manager = context.packageManager
    fun icon(name: String) = ComponentName(context.packageName, "${context.packageName}.$name")
    val (on, off) = if (winter) "IconWinter" to "IconNormal" else "IconNormal" to "IconWinter"
    if (manager.getLaunchIntentForPackage(context.packageName)?.component == icon(on)) return
    val yes = PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    val no = PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    // Android closes the window of the app for this in any case. Without DONT_KILL_APP it ends the rest too, so that the next
    // opening is a start like any other.
    if (Build.VERSION.SDK_INT >= 33) {
      manager.setComponentEnabledSettings(listOf(PackageManager.ComponentEnabledSetting(icon(on), yes, 0), PackageManager.ComponentEnabledSetting(icon(off), no, 0)))
    } else {
      // The new one first, so that there is never none.
      manager.setComponentEnabledSetting(icon(on), yes, PackageManager.DONT_KILL_APP)
      manager.setComponentEnabledSetting(icon(off), no, 0)
    }
  }
}
