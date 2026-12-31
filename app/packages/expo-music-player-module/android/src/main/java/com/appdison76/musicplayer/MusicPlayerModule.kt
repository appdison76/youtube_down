package com.appdison76.musicplayer

import android.content.ComponentName
import android.net.Uri
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.core.os.bundleOf
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class Track : Record {
  @Field val id: String = ""
  @Field val uri: String = ""
  @Field val title: String = ""
  @Field val artist: String = ""
  @Field val album: String = ""
  @Field val art: String? = null
}

@OptIn(UnstableApi::class)
class MusicPlayerModule : Module() {
  private var connection: ListenableFuture<MediaController>? = null
  private var controller: MediaController? = null
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val listener = object : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) {
      if (events.containsAny(
          Player.EVENT_TIMELINE_CHANGED,
          Player.EVENT_MEDIA_ITEM_TRANSITION,
          Player.EVENT_PLAYBACK_STATE_CHANGED,
          Player.EVENT_PLAY_WHEN_READY_CHANGED,
          Player.EVENT_POSITION_DISCONTINUITY,
          Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED,
          Player.EVENT_REPEAT_MODE_CHANGED,
        )
      ) sendEvent("state", state())
    }

    override fun onPlayerError(error: PlaybackException) = sendEvent("failed", bundleOf("message" to error.errorCodeName))
  }

  override fun definition() = ModuleDefinition {
    Name("MusicPlayerModule")
    Events("state", "failed")

    // 앱 화면만 다시 열린 경우 이미 나오고 있는 노래에 이어 붙는다
    AsyncFunction("getState") { promise: Promise ->
      if (PlaybackService.running) withPlayer(promise) { state() } else promise.resolve(state())
    }.runOnQueue(Queues.MAIN)

    // index 가 null 이면 아무 곡에서나 시작한다(섞어 듣기)
    AsyncFunction("play") { tracks: List<Track>, index: Int?, shuffle: Boolean?, promise: Promise ->
      withPlayer(promise) { p ->
        if (shuffle != null) p.shuffleModeEnabled = shuffle
        p.setMediaItems(tracks.map(::toItem), index ?: tracks.indices.random(), 0)
        p.prepare()
        p.play()
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("toggle") { promise: Promise ->
      withPlayer(promise) { p ->
        if (isOn(p)) {
          p.pause()
        } else {
          if (p.playbackState == Player.STATE_ENDED) p.seekToDefaultPosition(p.currentTimeline.getFirstWindowIndex(p.shuffleModeEnabled))
          if (p.playbackState == Player.STATE_IDLE) p.prepare()
          p.play()
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("pause") { controller?.pause() }.runOnQueue(Queues.MAIN)
    AsyncFunction("next") { controller?.seekToNext() }.runOnQueue(Queues.MAIN)
    AsyncFunction("previous") { controller?.seekToPrevious() }.runOnQueue(Queues.MAIN)
    AsyncFunction("seekTo") { ms: Double -> controller?.seekTo(ms.toLong()) }.runOnQueue(Queues.MAIN)
    AsyncFunction("getPosition") { controller?.currentPosition?.toDouble() ?: 0.0 }.runOnQueue(Queues.MAIN)

    AsyncFunction("jumpTo") { index: Int ->
      controller?.let {
        it.seekToDefaultPosition(index)
        if (it.playbackState == Player.STATE_IDLE) it.prepare()
        it.play()
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("toggleShuffle") { controller?.let { it.shuffleModeEnabled = !it.shuffleModeEnabled } }.runOnQueue(Queues.MAIN)
    AsyncFunction("nextRepeat") { controller?.let { it.repeatMode = nextRepeat(it.repeatMode) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") {
      controller?.let {
        it.stop()
        it.clearMediaItems()
      }
    }.runOnQueue(Queues.MAIN)

    // 지운 파일을 재생 목록에서도 뺀다
    AsyncFunction("remove") { id: String ->
      controller?.let { p -> (p.mediaItemCount - 1 downTo 0).filter { p.getMediaItemAt(it).mediaId == id }.forEach(p::removeMediaItem) }
    }.runOnQueue(Queues.MAIN)

    // 실제로 나올 순서대로 돌려준다(섞어 듣기면 섞인 순서)
    AsyncFunction("getQueue") {
      val p = controller
      val list = mutableListOf<Map<String, Any?>>()
      if (p != null) {
        val timeline = p.currentTimeline
        var i = if (timeline.isEmpty) C.INDEX_UNSET else timeline.getFirstWindowIndex(p.shuffleModeEnabled)
        while (i != C.INDEX_UNSET) {
          list += describe(p.getMediaItemAt(i)) + mapOf("index" to i)
          i = timeline.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, p.shuffleModeEnabled)
        }
      }
      list
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      connection?.let { MediaController.releaseFuture(it) }
      connection = null
      controller = null
    }
  }

  private fun isOn(p: Player) = p.playWhenReady && (p.playbackState == Player.STATE_READY || p.playbackState == Player.STATE_BUFFERING)

  private fun describe(item: MediaItem) = mapOf(
    "id" to item.mediaId,
    "title" to item.mediaMetadata.title?.toString(),
    "artist" to item.mediaMetadata.artist?.toString(),
    "art" to item.mediaMetadata.artworkUri?.toString(),
  )

  private fun state(): Map<String, Any?> {
    val p = controller
    val item = p?.currentMediaItem ?: return mapOf("track" to null)
    return mapOf(
      "track" to describe(item),
      "index" to p.currentMediaItemIndex,
      "count" to p.mediaItemCount,
      "isPlaying" to isOn(p),
      "position" to p.currentPosition.toDouble(),
      "duration" to if (p.duration == C.TIME_UNSET) 0.0 else p.duration.toDouble(),
      "hasNext" to p.hasNextMediaItem(),
      "shuffle" to p.shuffleModeEnabled,
      "repeat" to when (p.repeatMode) {
        Player.REPEAT_MODE_ONE -> "one"
        Player.REPEAT_MODE_ALL -> "all"
        else -> "off"
      },
    )
  }

  private fun toItem(t: Track): MediaItem {
    val uri = Uri.parse(t.uri)
    return MediaItem.Builder()
      .setMediaId(t.id)
      .setUri(uri)
      .setRequestMetadata(MediaItem.RequestMetadata.Builder().setMediaUri(uri).build())
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(t.title)
          .setArtist(t.artist.ifEmpty { null })
          .setAlbumTitle(t.album.ifEmpty { null })
          .setArtworkUri(t.art?.let(Uri::parse))
          .build()
      )
      .build()
  }

  /** 재생기에 붙은 뒤 work 를 한다. 아직 없으면 띄운다 */
  private fun withPlayer(promise: Promise, work: (MediaController) -> Any?) {
    val ready = connection ?: MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java)))
      .setListener(object : MediaController.Listener {
        override fun onDisconnected(old: MediaController) {
          if (controller !== old) return
          controller = null
          connection = null
          sendEvent("state", state())
        }
      })
      .buildAsync()
      .also { connection = it }
    ready.addListener({
      try {
        val player = ready.get()
        if (controller !== player) {
          controller = player
          player.addListener(listener)
        }
        promise.resolve(work(player).takeIf { it !is Unit })
      } catch (e: Exception) {
        if (connection === ready && controller == null) connection = null
        promise.reject("PLAYER_ERROR", e.message, e)
      }
    }, ContextCompat.getMainExecutor(context))
  }
}
