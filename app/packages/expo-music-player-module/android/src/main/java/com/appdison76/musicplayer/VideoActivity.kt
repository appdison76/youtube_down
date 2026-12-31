package com.appdison76.musicplayer

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.widget.ImageButton
import android.widget.TextView
import android.widget.Toast
import androidx.annotation.OptIn
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView

/** 앱에 저장한 영상을 보는 화면. 다시 열면 보던 곳부터 나온다 */
@OptIn(UnstableApi::class)
class VideoActivity : Activity() {
  private lateinit var player: ExoPlayer
  private lateinit var video: Uri
  private val places by lazy { getSharedPreferences("video_places", Context.MODE_PRIVATE) }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    video = intent.data ?: return finish()
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    setContentView(R.layout.music_player_video)
    WindowCompat.getInsetsController(window, window.decorView).run {
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      hide(WindowInsetsCompat.Type.systemBars())
    }
    val top = findViewById<View>(R.id.music_player_video_top)
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.music_player_video_root)) { root, insets ->
      val hole = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
      root.setPadding(hole.left, hole.top, hole.right, hole.bottom)
      insets
    }
    findViewById<TextView>(R.id.music_player_video_title).text = intent.getStringExtra(TITLE)
    findViewById<ImageButton>(R.id.music_player_video_close).setOnClickListener { finish() }

    val movie = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build()
    player = ExoPlayer.Builder(this).setAudioAttributes(movie, true).setHandleAudioBecomingNoisy(true).build()
    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        Log.w("VideoActivity", "play", error)
        Toast.makeText(this@VideoActivity, R.string.music_player_video_error, Toast.LENGTH_LONG).show()
        finish()
      }
    })
    findViewById<PlayerView>(R.id.music_player_video).let { view ->
      view.player = player
      view.setShowPreviousButton(false)
      view.setShowNextButton(false)
      view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { top.visibility = it })
      view.setFullscreenButtonClickListener { turn() }
    }
    player.setMediaItem(MediaItem.fromUri(video), saved?.getLong(PLACE) ?: places.getLong(key(), 0))
    player.prepare()
    player.play()
  }

  /** 폰을 세워 둔 채로도 옆으로 크게 본다 */
  private fun turn() {
    val wide = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    requestedOrientation = if (wide) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
  }

  private fun key() = video.lastPathSegment ?: ""

  override fun onStop() {
    super.onStop()
    if (!::player.isInitialized) return
    player.pause()
    val at = player.currentPosition
    val watching = player.duration != C.TIME_UNSET && at > 5000 && at < player.duration - 10_000
    places.edit().run { if (watching) putLong(key(), at) else remove(key()) }.apply()
  }

  override fun onSaveInstanceState(out: Bundle) {
    super.onSaveInstanceState(out)
    if (::player.isInitialized) out.putLong(PLACE, player.currentPosition)
  }

  override fun onDestroy() {
    if (::player.isInitialized) player.release()
    super.onDestroy()
  }

  companion object {
    private const val TITLE = "title"
    private const val PLACE = "place"

    fun intent(context: Context, uri: String, title: String): Intent = Intent(context, VideoActivity::class.java).setData(Uri.parse(uri)).putExtra(TITLE, title)
  }
}
