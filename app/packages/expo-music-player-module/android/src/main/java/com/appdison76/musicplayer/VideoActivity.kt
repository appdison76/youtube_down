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
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class Video(@Field val uri: String = "", @Field val title: String = "") : Record

/** 영상을 보는 화면. 목록에서 열었으면 이전·다음 영상으로 넘긴다. 다시 열면 보던 곳부터 나온다 */
@OptIn(UnstableApi::class)
class VideoActivity : Activity() {
  private lateinit var player: ExoPlayer
  private lateinit var videos: List<Video>
  private val places by lazy { getSharedPreferences("video_places", Context.MODE_PRIVATE) }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    // 폰이 앱을 정리한 뒤에 되살아나면 목록은 없고, 보던 영상 하나만 남아 있다
    val single = intent.data?.let { Video(it.toString(), intent.getStringExtra(TITLE) ?: "") } ?: return finish()
    videos = list.takeIf { l -> l.any { it.uri == single.uri } } ?: listOf(single)
    val start = videos.indexOfFirst { it.uri == single.uri }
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
    val title = findViewById<TextView>(R.id.music_player_video_title)
    title.text = single.title
    findViewById<ImageButton>(R.id.music_player_video_close).setOnClickListener { finish() }

    val movie = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build()
    player = ExoPlayer.Builder(this).setAudioAttributes(movie, true).setHandleAudioBecomingNoisy(true)
      .setMaxSeekToPreviousPositionMs(Long.MAX_VALUE) // 이전 버튼은 언제나 앞 영상으로
      .build()
    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        Log.w("VideoActivity", "play", error)
        Toast.makeText(this@VideoActivity, R.string.music_player_video_error, Toast.LENGTH_LONG).show()
        if (videos.size == 1) finish()
      }

      override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
        if (old.mediaItemIndex == new.mediaItemIndex) return
        remember(old.mediaItemIndex, old.positionMs)
        val now = videos[new.mediaItemIndex]
        title.text = now.title
        intent.setData(Uri.parse(now.uri)).putExtra(TITLE, now.title)
        place(now).let { if (it > 0) player.seekTo(it) }
        if (player.playbackState == Player.STATE_IDLE) player.prepare() // 앞 영상을 틀지 못했던 뒤
      }
    })
    findViewById<PlayerView>(R.id.music_player_video).let { view ->
      view.player = player
      view.setShowPreviousButton(videos.size > 1)
      view.setShowNextButton(videos.size > 1)
      view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { top.visibility = it })
      view.setFullscreenButtonClickListener { turn() }
    }
    player.setMediaItems(videos.map { MediaItem.fromUri(it.uri) }, start, saved?.getLong(PLACE) ?: place(videos[start]))
    player.prepare()
    player.play()
  }

  /** 폰을 세워 둔 채로도 옆으로 크게 본다 */
  private fun turn() {
    val wide = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    requestedOrientation = if (wide) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
  }

  private fun key(video: Video) = Uri.parse(video.uri).lastPathSegment ?: ""

  private fun place(video: Video) = places.getLong(key(video), 0)

  /** 보다 만 곳을 적어 둔다. 거의 처음이거나 끝까지 봤으면 지운다 */
  private fun remember(index: Int, at: Long) {
    val duration = if (index < player.currentTimeline.windowCount) player.currentTimeline.getWindow(index, Timeline.Window()).durationMs else C.TIME_UNSET
    if (duration == C.TIME_UNSET) return
    places.edit().run { if (at > 5000 && at < duration - 10_000) putLong(key(videos[index]), at) else remove(key(videos[index])) }.apply()
  }

  override fun onStop() {
    super.onStop()
    if (!::player.isInitialized) return
    player.pause()
    remember(player.currentMediaItemIndex, player.currentPosition)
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

    /** 넘겨 볼 영상들. 많으면 Intent 에 다 담을 수 없어 여기에 둔다 */
    private var list = emptyList<Video>()

    fun intent(context: Context, videos: List<Video>, index: Int): Intent {
      list = videos
      return Intent(context, VideoActivity::class.java).setData(Uri.parse(videos[index].uri)).putExtra(TITLE, videos[index].title)
    }
  }
}
