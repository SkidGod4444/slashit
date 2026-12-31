package com.slashit.notices

import java.util.Calendar
import java.util.concurrent.TimeUnit

/** Recheck the actual time when Android wakes us. A delayed check never sends a backlog. */
internal fun due(splitAt: Long, last: Long, now: Calendar): Boolean {
  val time = now.timeInMillis
  return now.get(Calendar.HOUR_OF_DAY) in 9..20 &&
    time >= splitAt + TimeUnit.DAYS.toMillis(3) &&
    time >= last + TimeUnit.DAYS.toMillis(7)
}
