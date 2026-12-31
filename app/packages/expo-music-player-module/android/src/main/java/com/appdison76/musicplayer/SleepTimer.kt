package com.appdison76.musicplayer

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer

/** 잠들 때 끄기. 정한 시간이 되거나 지금 노래가 끝나면 멈춘다 */
@OptIn(UnstableApi::class)
class SleepTimer(private val player: ExoPlayer, private val changed: () -> Unit) : Player.Listener {
  private val handler = Handler(Looper.getMainLooper())
  private val tick = Runnable(::check)
  private var endAt = 0L

  val atSongEnd get() = player.pauseAtEndOfMediaItems
  val isOn get() = endAt > 0 || atSongEnd
  val left get() = if (endAt > 0) (endAt - SystemClock.elapsedRealtime()).coerceAtLeast(0) else 0

  fun start(ms: Long) {
    reset()
    endAt = SystemClock.elapsedRealtime() + ms
    check()
    changed()
  }

  fun startAtSongEnd() {
    reset()
    player.pauseAtEndOfMediaItems = true
    changed()
  }

  fun clear() {
    if (!isOn) return
    reset()
    changed()
  }

  fun reset() {
    handler.removeCallbacks(tick)
    endAt = 0
    player.pauseAtEndOfMediaItems = false
    player.volume = 1f
  }

  private fun check() {
    if (left <= 0) {
      player.pause()
      clear()
      return
    }
    val fading = left <= FADE_MS
    if (fading) player.volume = left / FADE_MS.toFloat()
    handler.postDelayed(tick, if (fading) 200 else minOf(left - FADE_MS, 60_000))
  }

  override fun onPlayWhenReadyChanged(on: Boolean, reason: Int) {
    if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) clear()
  }

  override fun onPlaybackStateChanged(state: Int) {
    if (state == Player.STATE_ENDED && atSongEnd) clear()
  }

  private companion object {
    const val FADE_MS = 15_000L // 이만큼 남으면 소리를 천천히 줄인다
  }
}
