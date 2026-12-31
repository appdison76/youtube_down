package com.appdison76.musicplayer

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player

private const val DAY = 24 * 3600_000L

/** 들은 노래 기록. 폰 안에만 남는다 */
class History private constructor(context: Context) : SQLiteOpenHelper(context, "music_history.db", null, 1) {
  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL("CREATE TABLE plays (song TEXT NOT NULL, at INTEGER NOT NULL)")
    db.execSQL("CREATE INDEX plays_at ON plays(at)")
  }

  override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) = Unit

  @Synchronized
  fun add(song: String) {
    val now = System.currentTimeMillis()
    writableDatabase.insert("plays", null, ContentValues().apply {
      put("song", song)
      put("at", now)
    })
    writableDatabase.delete("plays", "at < ?", arrayOf((now - 400 * DAY).toString()))
  }

  /** 노래마다 최근 한 달에 들은 횟수와 마지막으로 들은 때 */
  @Synchronized
  fun summary(): List<Map<String, Any>> {
    val month = System.currentTimeMillis() - 30 * DAY
    return readableDatabase.rawQuery("SELECT song, SUM(at >= $month), MAX(at) FROM plays GROUP BY song", null).use { c ->
      buildList { while (c.moveToNext()) add(mapOf("id" to c.getString(0), "count" to c.getInt(1), "last" to c.getLong(2).toDouble())) }
    }
  }

  companion object {
    @Volatile private var one: History? = null
    fun of(context: Context) = one ?: synchronized(this) { one ?: History(context.applicationContext).also { one = it } }
  }
}

/** 30초를 들으면(짧은 노래는 절반) 한 번 들은 것으로 센다 */
class PlayCounter(private val player: Player, private val onHeard: (String) -> Unit) : Player.Listener {
  private val handler = Handler(Looper.getMainLooper())
  private var heard = 0L
  private var since = 0L
  private var counted = false
  private val count = Runnable {
    counted = true
    player.currentMediaItem?.let { onHeard(it.mediaId) }
  }

  private fun arm() {
    handler.removeCallbacks(count)
    if (counted || !player.isPlaying) return
    since = SystemClock.elapsedRealtime()
    val need = if (player.duration == C.TIME_UNSET) NEED_MS else minOf(NEED_MS, player.duration / 2)
    handler.postDelayed(count, (need - heard).coerceAtLeast(0))
  }

  override fun onIsPlayingChanged(isPlaying: Boolean) {
    if (isPlaying) return arm()
    handler.removeCallbacks(count)
    if (since > 0) heard += SystemClock.elapsedRealtime() - since
    since = 0
  }

  override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
    heard = 0
    since = 0
    counted = false
    arm()
  }

  fun stop() = handler.removeCallbacks(count)

  private companion object {
    const val NEED_MS = 30_000L
  }
}
