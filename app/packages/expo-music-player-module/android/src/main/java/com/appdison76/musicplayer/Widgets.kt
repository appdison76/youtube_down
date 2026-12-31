package com.appdison76.musicplayer

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader

private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

private fun openApp(context: Context) = context.packageManager.getLaunchIntentForPackage(context.packageName)

/** 듣기 위젯. 재생기가 꺼져 있으면 마지막으로 듣던 노래를 보여 주고, 재생을 누르면 이어서 튼다 */
@OptIn(UnstableApi::class)
class PlayerWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val pending = goAsync()
    show(context) { pending.finish() }
  }

  override fun onReceive(context: Context, intent: Intent) {
    val player = PlaybackService.instance
    when (intent.action) {
      TOGGLE -> if (player != null) player.toggle() else resume(context)
      NEXT -> player?.next() ?: resume(context)
      PREVIOUS -> player?.previous() ?: resume(context)
      else -> super.onReceive(context, intent)
    }
  }

  private fun resume(context: Context) {
    try {
      // 들을 것이 없는데 재생기를 켜면 안드로이드가 앱을 꺼 버리므로 먼저 본다
      if (LastQueue.load(context) != null) ContextCompat.startForegroundService(context, PlaybackService.resumeIntent(context))
      else openApp(context)?.let(context::startActivity)
    } catch (e: Exception) {
      Log.w("PlayerWidget", "resume", e)
    }
  }

  companion object {
    private const val TOGGLE = "melodysnap.widget.TOGGLE"
    private const val NEXT = "melodysnap.widget.NEXT"
    private const val PREVIOUS = "melodysnap.widget.PREVIOUS"
    private const val ART_PX = 300

    private var artOf: String? = null
    private var artwork: Bitmap? = null

    /** 홈 화면의 위젯을 지금 노래로 바꾼다. 메인 스레드에서 부른다 */
    fun show(context: Context, done: () -> Unit = {}) {
      val app = context.applicationContext
      if (AppWidgetManager.getInstance(app).getAppWidgetIds(ComponentName(app, PlayerWidget::class.java)).isEmpty()) return done()
      draw(app)
      val track = current(app)
      val art = track?.art
      if (art == null || art == artOf) return done()
      val load = DataSourceBitmapLoader(app).loadBitmap(Uri.parse(art))
      load.addListener({
        try {
          artwork = rounded(load.get(), track.artZoom)
          artOf = art
          if (current(app)?.art == art) draw(app)
        } catch (e: Exception) {
          Log.d("PlayerWidget", "그림 없음: ${e.message}")
        } finally {
          done()
        }
      }, ContextCompat.getMainExecutor(app))
    }

    private fun current(context: Context) = PlaybackService.instance?.currentTrack ?: LastQueue.track(context)

    private fun draw(context: Context) {
      val track = current(context)
      val on = PlaybackService.instance?.isOn == true
      val views = RemoteViews(context.packageName, R.layout.music_player_widget)
      views.setTextViewText(R.id.title, track?.title ?: context.getString(R.string.music_player_widget_empty))
      views.setInt(R.id.title, "setMaxLines", if (track == null) 2 else 1)
      views.setTextViewText(R.id.artist, track?.artist)
      views.setViewVisibility(R.id.artist, if (track?.artist.isNullOrEmpty()) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.buttons, if (track == null) View.GONE else View.VISIBLE)
      views.setImageViewResource(R.id.toggle, if (on) R.drawable.music_player_pause else R.drawable.music_player_play)
      views.setContentDescription(R.id.toggle, context.getString(if (on) R.string.music_player_pause else R.string.music_player_play))
      if (track?.art != null && track.art == artOf) views.setImageViewBitmap(R.id.art, artwork)
      else views.setImageViewResource(R.id.art, R.drawable.music_player_no_art)

      fun button(action: String) = PendingIntent.getBroadcast(context, 0, Intent(context, PlayerWidget::class.java).setAction(action), FLAGS)
      views.setOnClickPendingIntent(R.id.toggle, button(TOGGLE))
      views.setOnClickPendingIntent(R.id.next, button(NEXT))
      views.setOnClickPendingIntent(R.id.previous, button(PREVIOUS))
      openApp(context)?.let { views.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, 0, it, FLAGS)) }
      AppWidgetManager.getInstance(context).updateAppWidget(ComponentName(context, PlayerWidget::class.java), views)
    }

    /** 가운데를 네모로 잘라 모서리를 둥글린다. zoom 은 검은 띠를 잘라 내는 배율 */
    private fun rounded(source: Bitmap, zoom: Double): Bitmap {
      val side = (minOf(source.width, source.height) / zoom).toFloat()
      val scale = ART_PX / side
      val shader = BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
      shader.setLocalMatrix(Matrix().apply {
        setTranslate(-(source.width - side) / 2, -(source.height - side) / 2)
        postScale(scale, scale)
      })
      val result = Bitmap.createBitmap(ART_PX, ART_PX, Bitmap.Config.ARGB_8888)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { this.shader = shader }
      Canvas(result).drawRoundRect(0f, 0f, ART_PX.toFloat(), ART_PX.toFloat(), ART_PX * 0.15f, ART_PX * 0.15f, paint)
      return result
    }
  }
}

/** 「이 노래 뭐지?」 위젯. 누르면 앱이 열리면서 바로 노래를 찾는다 */
class FindWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val views = RemoteViews(context.packageName, R.layout.music_player_find_widget)
    openApp(context)?.putExtra(FIND, true)?.let { views.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, 1, it, FLAGS)) }
    manager.updateAppWidget(ids, views)
  }

  companion object {
    private const val FIND = "melodysnap.find"

    /** 최근 앱 목록에서 다시 연 것은 예전에 눌렀던 것이 남은 것이라 뺀다 */
    fun isFind(intent: Intent) = intent.getBooleanExtra(FIND, false) && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0

    fun take(intent: Intent) = isFind(intent).also { if (it) intent.removeExtra(FIND) }
  }
}
