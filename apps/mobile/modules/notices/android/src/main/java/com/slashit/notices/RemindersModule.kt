package com.slashit.notices

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.model.NotificationContent
import expo.modules.notifications.notifications.model.NotificationRequest
import expo.modules.notifications.notifications.triggers.ChannelAwareTrigger
import expo.modules.notifications.service.NotificationsService
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.TimeUnit

class RemindersModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RepaymentReminders")
    AsyncFunction("selectAccount") { owner: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      Reminders.selectAccount(context.applicationContext, owner)
    }
    AsyncFunction("replace") { owner: String, plan: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      Reminders.replace(context.applicationContext, owner, JSONObject(plan))
    }
  }
}

/** Android owns the wake-up. No running app, network, login token or push service is needed. */
class ReminderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    Reminders.check(applicationContext)
    return Result.success()
  }
}

private object Reminders {
  private const val CHANNEL = "repayments"
  private const val WORK = "check-repayments"
  private fun store(context: Context) = context.getSharedPreferences(WORK, Context.MODE_PRIVATE)
  private fun tag(key: String) = "repay-$key"

  @Synchronized fun selectAccount(context: Context, owner: String) {
    if (store(context).getString("owner", "") != owner) replace(context, owner, JSONObject())
  }

  // Replacing the snapshot and checking it must never race with a payment or sign-out.
  @Synchronized fun replace(context: Context, owner: String, plan: JSONObject) {
    val prefs = store(context)
    val sameUser = owner == prefs.getString("owner", "")
    val before = JSONObject(prefs.getString("plan", "{}")!!)
    val removed = before.keys().asSequence().filter {
      !sameUser || before.get(it).toString() != plan.opt(it)?.toString()
    }.map(::tag).toList()
    if (removed.isNotEmpty()) NotificationsService.dismiss(context, removed.toTypedArray())

    val edit = prefs.edit()
    if (owner.isEmpty()) edit.remove("owner").remove("plan")
    else edit.putString("owner", owner).putString("plan", plan.toString())
    // Keep only the cooldown after a debt disappears. Reopening it must not send twice.
    val cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(7)
    for ((key, value) in prefs.all) if (key.startsWith("sent:") && value is Long && value <= cutoff) edit.remove(key)
    edit.commit()

    val work = WorkManager.getInstance(context)
    if (plan.length() == 0) {
      work.cancelUniqueWork(WORK)
      return
    }
    if (Build.VERSION.SDK_INT >= 26) {
      context.getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL, "Repayment reminders", NotificationManager.IMPORTANCE_DEFAULT)
      )
    }
    val request = PeriodicWorkRequest.Builder(ReminderWorker::class.java, 1, TimeUnit.HOURS).build()
    work.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
  }

  @Synchronized fun check(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE) return
    val prefs = store(context)
    val owner = prefs.getString("owner", null) ?: return
    val plan = JSONObject(prefs.getString("plan", "{}")!!)
    val now = Calendar.getInstance()
    for (key in plan.keys()) {
      val row = plan.getJSONObject(key)
      val sent = "sent:$owner:$key"
      if (!due(row.getLong("splitAt"), prefs.getLong(sent, 0), now)) continue
      val content = NotificationContent.Builder()
        .setTitle("A gentle reminder")
        .setText(row.getString("text"))
        .setAutoDismiss(true)
        .setBody(JSONObject().put("repayFriend", key).put("repayOwner", owner))
        .build()
      val request = NotificationRequest(tag(key), content, ChannelAwareTrigger(CHANNEL))
      if (prefs.edit().putLong(sent, now.timeInMillis).commit()) {
        NotificationsService.present(context, Notification(request))
      }
    }
  }
}
