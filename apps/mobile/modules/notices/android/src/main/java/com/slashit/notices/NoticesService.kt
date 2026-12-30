package com.slashit.notices

import android.app.Notification
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import expo.modules.notifications.notifications.model.NotificationBehaviorRecord
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate
import expo.modules.notifications.service.interfaces.PresentationDelegate
import expo.modules.notifications.notifications.model.Notification as ExpoNotification

/** Shows notifications the way expo-notifications does, except that buttons are there from the start. */
class NoticesService : NotificationsService() {
  override fun getPresentationDelegate(context: Context): PresentationDelegate = NoticesPresenter(context)
}

/**
 * Android shows the buttons of a notification only once it is unfolded, and an app cannot unfold it.
 * So the folded one gets the same buttons. Unfolded, it stays as Android draws it.
 */
private class NoticesPresenter(context: Context) : ExpoPresentationDelegate(context) {
  override suspend fun createNotification(notification: ExpoNotification, notificationBehavior: NotificationBehaviorRecord?): Notification {
    val made = super.createNotification(notification, notificationBehavior)
    val actions = made.actions ?: return made

    val folded = RemoteViews(context.packageName, R.layout.notice_with_buttons)
    folded.setTextViewText(R.id.notice_title, made.extras.getCharSequence(Notification.EXTRA_TITLE))
    listOf(R.id.notice_first, R.id.notice_second).forEachIndexed { i, button ->
      val action = actions.getOrNull(i)
      folded.setViewVisibility(button, if (action == null) View.GONE else View.VISIBLE)
      if (action != null) {
        folded.setTextViewText(button, action.title)
        folded.setOnClickPendingIntent(button, action.actionIntent)
      }
    }
    return Notification.Builder.recoverBuilder(context, made).setCustomContentView(folded).build()
  }
}
