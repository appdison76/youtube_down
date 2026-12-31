package com.appdison76.musicplayer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Process
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.ShuffleOrder
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/** 앱 화면이 꺼져 있어도 이어지는 음악 재생. 알림과 잠금 화면의 버튼도 여기서 나온다 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaLibraryService() {
  companion object {
    /** 떠 있는 재생기. 떠 있지 않으면 상태를 보려고 일부러 띄우지 않는다 */
    @Volatile
    var instance: PlaybackService? = null
      private set

    /** 잠들 때 끄기를 켜거나 끄면 불린다 */
    var onSleepChange: (() -> Unit)? = null

    /** 꺼져 있던 재생기를 마지막으로 듣던 목록으로 켠다 */
    fun resumeIntent(context: Context): Intent = Intent(Intent.ACTION_MEDIA_BUTTON)
      .setClass(context, PlaybackService::class.java)
      .putExtra(Intent.EXTRA_KEY_EVENT, KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY))

    private const val SHUFFLE = "melodysnap.shuffle"
    private const val REPEAT = "melodysnap.repeat"
  }

  private var session: MediaLibrarySession? = null
  private var newList = false
  private lateinit var player: ExoPlayer
  lateinit var sleep: SleepTimer
    private set
  private lateinit var counter: PlayCounter
  private val wired by lazy { WiredWatcher(this) }
  private val presses = PressCounter(::pressed)
  private val background = Executors.newSingleThreadExecutor()
  private val prefs by lazy { getSharedPreferences("music_player", Context.MODE_PRIVATE) }

  override fun onCreate() {
    super.onCreate()
    val music = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build()
    Tone.load(this)
    val sound = object : DefaultRenderersFactory(this) {
      override fun buildAudioSink(context: Context, floatOutput: Boolean, speedInOutput: Boolean): AudioSink =
        DefaultAudioSink.Builder(context).setAudioProcessors(arrayOf(ToneProcessor())).build()
    }
    player = ExoPlayer.Builder(this, sound)
      .setAudioAttributes(music, true) // 전화나 다른 앱 소리가 나면 멈춘다
      .setWakeMode(C.WAKE_MODE_LOCAL)
      .build()
    applySettings()
    player.shuffleModeEnabled = prefs.getBoolean("shuffle", false)
    player.repeatMode = prefs.getInt("repeat", Player.REPEAT_MODE_OFF)
    player.addListener(object : Player.Listener {
      override fun onShuffleModeEnabledChanged(on: Boolean) {
        prefs.edit().putBoolean("shuffle", on).apply()
        if (on) shuffleFromCurrent(player)
        session?.setMediaButtonPreferences(buttons(player))
      }

      override fun onTimelineChanged(timeline: Timeline, reason: Int) {
        if (newList && !timeline.isEmpty) {
          newList = false
          shuffleFromCurrent(player)
        }
        if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) LastQueue.saveList(this@PlaybackService, player)
      }

      override fun onEvents(p: Player, events: Player.Events) {
        if (events.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_IS_PLAYING_CHANGED)) LastQueue.savePlace(this@PlaybackService, p)
        if (events.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_MEDIA_METADATA_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED)) {
          PlayerWidget.show(this@PlaybackService)
        }
      }

      override fun onRepeatModeChanged(mode: Int) {
        prefs.edit().putInt("repeat", mode).apply()
        session?.setMediaButtonPreferences(buttons(player))
      }

      // 지워졌거나 망가진 파일은 목록에서 빼고 다음 곡으로 넘어간다
      override fun onPlayerError(error: PlaybackException) {
        if (player.mediaItemCount > 1) {
          player.removeMediaItem(player.currentMediaItemIndex)
          player.prepare()
        } else {
          player.clearMediaItems()
        }
      }
    })

    sleep = SleepTimer(player) { onSleepChange?.invoke() }
    counter = PlayCounter(player) { id -> background.execute { History.of(this).add(id) } }
    player.addListener(sleep)
    player.addListener(counter)
    wired.start()
    instance = this

    val builder = MediaLibrarySession.Builder(this, player, Callback()).setMediaButtonPreferences(buttons(player))
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
      builder.setSessionActivity(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    session = builder.build()
    setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.music_player_note) })
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

  override fun onDestroy() {
    instance = null
    sleep.reset()
    counter.stop()
    presses.stop()
    wired.stop()
    session?.run {
      player.release()
      release()
    }
    session = null
    background.shutdown()
    onSleepChange?.invoke()
    PlayerWidget.show(this)
    super.onDestroy()
  }

  val isOn get() = player.playWhenReady && (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING)
  val currentTrack get() = player.currentMediaItem?.let(Track::of)

  fun toggle() {
    if (isOn) return player.pause()
    if (player.mediaItemCount == 0) {
      val last = LastQueue.load(this) ?: return
      newList = true
      player.setMediaItems(last.mediaItems, last.startIndex, last.startPositionMs)
    }
    if (player.playbackState == Player.STATE_ENDED) player.seekToDefaultPosition(player.currentTimeline.getFirstWindowIndex(player.shuffleModeEnabled))
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    player.play()
  }

  /** 이어폰을 빼면 멈출지 */
  fun applySettings() = player.setHandleAudioBecomingNoisy(SoundSettings.isOn(this, SoundSettings.STOP_ON_UNPLUG))

  private fun pressed(times: Int) {
    when (times) {
      1 -> return toggle()
      2 -> player.seekToNext()
      else -> if (player.hasPreviousMediaItem()) player.seekToPreviousMediaItem() else player.seekTo(0)
    }
    if (!isOn) toggle()
  }

  fun next() = player.seekToNext()
  fun previous() = player.seekToPrevious()

  /** 실제로 나올 순서(섞어 듣기면 섞인 순서)대로 본 곡 번호 */
  private fun order(): List<Int> = buildList {
    val timeline = player.currentTimeline
    var i = if (timeline.isEmpty) C.INDEX_UNSET else timeline.getFirstWindowIndex(player.shuffleModeEnabled)
    while (i != C.INDEX_UNSET) {
      add(i)
      i = timeline.getNextWindowIndex(i, Player.REPEAT_MODE_OFF, player.shuffleModeEnabled)
    }
  }

  private fun setOrder(order: List<Int>) = player.setShuffleOrder(ShuffleOrder.DefaultShuffleOrder(order.toIntArray(), System.nanoTime()))

  fun queue(): List<Pair<Int, Track>> = order().map { it to Track.of(player.getMediaItemAt(it)) }

  /** 나올 순서에서 from 번째 노래를 to 번째로 옮긴다 */
  fun move(from: Int, to: Int) {
    val order = order().toMutableList()
    if (from !in order.indices || to !in order.indices) return
    if (player.shuffleModeEnabled) {
      order.add(to, order.removeAt(from))
      setOrder(order)
    } else {
      player.moveMediaItem(from, to)
    }
  }

  /** 지금 노래 바로 다음이나 맨 뒤에 넣는다. 이미 목록에 있던 노래면 자리만 옮긴다 */
  fun insert(track: Track, next: Boolean) {
    val playing = player.currentMediaItemIndex
    (player.mediaItemCount - 1 downTo 0).filter { it != playing && player.getMediaItemAt(it).mediaId == track.id }.forEach(player::removeMediaItem)
    val current = player.currentMediaItemIndex
    val order = order()
    val at = if (next) current + 1 else player.mediaItemCount
    player.addMediaItem(at, track.toItem())
    if (!player.shuffleModeEnabled) return
    val shifted = order.map { if (it >= at) it + 1 else it }.toMutableList()
    shifted.add(if (next) shifted.indexOf(current) + 1 else shifted.size, at)
    setOrder(shifted)
  }

  fun removeAt(index: Int) {
    if (index in 0 until player.mediaItemCount) player.removeMediaItem(index)
  }

  /** 이름을 고친 노래가 목록에 있으면 알림과 화면에도 새 이름이 나오게 한다 */
  fun rename(id: String, title: String, artist: String) {
    for (i in 0 until player.mediaItemCount) {
      val item = player.getMediaItemAt(i)
      if (item.mediaId == id) player.replaceMediaItem(i, Track.of(item).copy(title = title, artist = artist).toItem())
    }
  }

  /** 지금 곡이 섞인 순서의 맨 앞에 오게 한다. 그러지 않으면 앞쪽에 섞인 곡들은 나오지 않고 끝난다 */
  private fun shuffleFromCurrent(player: ExoPlayer) {
    if (player.mediaItemCount == 0) return
    val current = player.currentMediaItemIndex
    setOrder(listOf(current) + (0 until player.mediaItemCount).filter { it != current }.shuffled())
  }

  private fun buttons(player: Player): List<CommandButton> {
    val repeatIcon = when (player.repeatMode) {
      Player.REPEAT_MODE_ONE -> CommandButton.ICON_REPEAT_ONE
      Player.REPEAT_MODE_ALL -> CommandButton.ICON_REPEAT_ALL
      else -> CommandButton.ICON_REPEAT_OFF
    }
    return listOf(
      CommandButton.Builder(if (player.shuffleModeEnabled) CommandButton.ICON_SHUFFLE_ON else CommandButton.ICON_SHUFFLE_OFF)
        .setDisplayName(getString(R.string.music_player_shuffle))
        .setSessionCommand(SessionCommand(SHUFFLE, Bundle.EMPTY))
        .setSlots(CommandButton.SLOT_BACK_SECONDARY, CommandButton.SLOT_OVERFLOW)
        .build(),
      CommandButton.Builder(repeatIcon)
        .setDisplayName(getString(R.string.music_player_repeat))
        .setSessionCommand(SessionCommand(REPEAT, Bundle.EMPTY))
        .setSlots(CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW)
        .build(),
    )
  }

  /** 우리 앱, 시스템, 차 화면. 이들에게만 노래 목록을 보여 주고 고르게 한다 */
  private fun isFriend(session: MediaSession, who: MediaSession.ControllerInfo) =
    who.uid == Process.myUid() || who.isTrusted || session.isAutoCompanionController(who) || session.isAutomotiveController(who)

  private inner class Callback : MediaLibrarySession.Callback {
    override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
      val friend = isFriend(session, controller)
      val commands = (if (friend) MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS else MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS).buildUpon()
        .add(SessionCommand(SHUFFLE, Bundle.EMPTY))
        .add(SessionCommand(REPEAT, Bundle.EMPTY))
        .build()
      val player = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
      if (controller.uid != Process.myUid()) player.remove(Player.COMMAND_CHANGE_MEDIA_ITEMS)
      if (!friend) player.remove(Player.COMMAND_SET_MEDIA_ITEM)
      return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
        .setAvailableSessionCommands(commands)
        .setAvailablePlayerCommands(player.build())
        .build()
    }

    override fun onCustomCommand(session: MediaSession, controller: MediaSession.ControllerInfo, command: SessionCommand, args: Bundle): ListenableFuture<SessionResult> {
      val player = session.player
      when (command.customAction) {
        SHUFFLE -> player.shuffleModeEnabled = !player.shuffleModeEnabled
        REPEAT -> player.repeatMode = nextRepeat(player.repeatMode)
      }
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }

    override fun onSetMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
      newList = true
      if (controller.uid != Process.myUid()) return choose(mediaItems)
      return super.onSetMediaItems(mediaSession, controller, mediaItems, startIndex, startPositionMs)
    }

    /** 차 화면에서 고르거나 말로 찾은 노래. 밖에서 준 파일 주소는 쓰지 않고 우리 목록에 있는 것만 튼다 */
    private fun choose(items: List<MediaItem>): ListenableFuture<MediaSession.MediaItemsWithStartPosition> = later {
      val item = items.first()
      val words = item.requestMetadata.searchQuery
      val (songs, start) = if (words == null) {
        Catalog.open(this@PlaybackService, item.mediaId)
      } else {
        Catalog.search(this@PlaybackService, words).takeIf { it.isNotEmpty() }?.let { it to if (words.isBlank()) it.indices.random() else 0 }
      } ?: throw IllegalStateException("없는 노래")
      MediaSession.MediaItemsWithStartPosition(songs.map(Track::toItem), start, 0)
    }

    private fun <T : Any> later(work: () -> T): ListenableFuture<T> = Futures.submit(Callable { work() }, background)

    override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> =
      Futures.immediateFuture(LibraryResult.ofItem(Catalog.root(this@PlaybackService), params))

    override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> = later {
      Catalog.item(this@PlaybackService, mediaId)?.let { LibraryResult.ofItem(it, null) } ?: LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
    }

    override fun onGetChildren(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = later {
      Catalog.children(this@PlaybackService, parentId)?.let { LibraryResult.ofItemList(part(it, page, pageSize), params) } ?: LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
    }

    override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
      background.execute { session.notifySearchResultChanged(browser, query, Catalog.search(this@PlaybackService, query).size, params) }
      return Futures.immediateFuture(LibraryResult.ofVoid())
    }

    override fun onGetSearchResult(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = later {
      LibraryResult.ofItemList(part(Catalog.found(this@PlaybackService, query), page, pageSize), params)
    }

    private fun part(items: List<MediaItem>, page: Int, size: Int) = items.drop((page.toLong() * size).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()).take(size)

    // 이어폰 버튼. 알림에 있는 버튼은 기다리지 않고 바로 듣는다. 앱이 꺼져 있다가 이어폰 버튼으로 켜졌을 때도 알림이 누른 것처럼 오는데, 그때는 목록이 비어 있다
    override fun onMediaButtonEvent(session: MediaSession, controllerInfo: MediaSession.ControllerInfo, intent: Intent): Boolean {
      val key = intent.parcel<KeyEvent>(Intent.EXTRA_KEY_EVENT)
      if (!PressCounter.isPress(key) || (player.mediaItemCount > 0 && session.isMediaNotificationController(controllerInfo))) return false
      if (key!!.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) presses.press()
      return true
    }

    // 꺼져 있던 재생기를 위젯이나 이어폰의 재생 버튼으로 켰을 때
    override fun onPlaybackResumption(mediaSession: MediaSession, controller: MediaSession.ControllerInfo): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
      val last = LastQueue.load(this@PlaybackService) ?: return Futures.immediateFailedFuture(IllegalStateException("이어 들을 노래가 없음"))
      newList = true
      return Futures.immediateFuture(last)
    }

    // 화면 쪽에서 넘어온 곡에는 파일 주소가 빠져 있어 다시 채운다
    override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>): ListenableFuture<MutableList<MediaItem>> =
      Futures.immediateFuture(mediaItems.map { it.buildUpon().setUri(it.requestMetadata.mediaUri).build() }.toMutableList())
  }
}

/** 끄기 → 전체 → 한 곡 → 끄기 */
fun nextRepeat(mode: Int) = when (mode) {
  Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
  Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
  else -> Player.REPEAT_MODE_OFF
}
