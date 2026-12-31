package com.slashit.notices

import java.util.Calendar
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReminderTimeTest {
  private fun at(hour: Int) = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata")).apply {
    clear()
    set(2026, Calendar.DECEMBER, 31, hour, 0)
  }

  @Test fun waitsThreeDaysThenAWeekFromActualDelivery() {
    val now = at(12)
    val first = now.timeInMillis - TimeUnit.DAYS.toMillis(3)
    assertFalse(due(first + 1, 0, now))
    assertTrue(due(first, 0, now))
    val sent = now.timeInMillis
    assertFalse(due(first, sent, now))
    now.timeInMillis += TimeUnit.DAYS.toMillis(7) - 1
    assertFalse(due(first, sent, now))
    now.timeInMillis++
    assertTrue(due(first, sent, now))
  }

  @Test fun checksLocalTimeEvenWhenWorkWasDelayed() {
    for (hour in listOf(0, 8, 21, 23)) assertFalse(due(1, 0, at(hour)))
    for (hour in listOf(9, 12, 20)) assertTrue(due(1, 0, at(hour)))
  }
}
