package com.appdison76.musicplayer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Process
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ShuffleOrder
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/** 앱 화면이 꺼져 있어도 이어지는 음악 재생. 알림과 잠금 화면의 버튼도 여기서 나온다 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
  companion object {
    /** 재생기가 떠 있는지. 떠 있지 않으면 상태를 보려고 일부러 띄우지 않는다 */
    @Volatile
    var running = false
      private set

    private const val SHUFFLE = "melodysnap.shuffle"
    private const val REPEAT = "melodysnap.repeat"
  }

  private var session: MediaSession? = null
  private var newList = false
  private val prefs by lazy { getSharedPreferences("music_player", Context.MODE_PRIVATE) }

  override fun onCreate() {
    super.onCreate()
    running = true
    val music = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build()
    val player = ExoPlayer.Builder(this)
      .setAudioAttributes(music, true) // 전화나 다른 앱 소리가 나면 멈춘다
      .setHandleAudioBecomingNoisy(true) // 이어폰을 빼면 멈춘다
      .setWakeMode(C.WAKE_MODE_LOCAL)
      .build()
    player.shuffleModeEnabled = prefs.getBoolean("shuffle", false)
    player.repeatMode = prefs.getInt("repeat", Player.REPEAT_MODE_OFF)
    player.addListener(object : Player.Listener {
      override fun onShuffleModeEnabledChanged(on: Boolean) {
        prefs.edit().putBoolean("shuffle", on).apply()
        if (on) shuffleFromCurrent(player)
        session?.setMediaButtonPreferences(buttons(player))
      }

      override fun onTimelineChanged(timeline: Timeline, reason: Int) {
        if (!newList || timeline.isEmpty) return
        newList = false
        shuffleFromCurrent(player)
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

    val builder = MediaSession.Builder(this, player).setCallback(Callback()).setMediaButtonPreferences(buttons(player))
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
      builder.setSessionActivity(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    session = builder.build()
    setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.music_player_note) })
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

  override fun onDestroy() {
    running = false
    session?.run {
      player.release()
      release()
    }
    session = null
    super.onDestroy()
  }

  /** 지금 곡이 섞인 순서의 맨 앞에 오게 한다. 그러지 않으면 앞쪽에 섞인 곡들은 나오지 않고 끝난다 */
  private fun shuffleFromCurrent(player: ExoPlayer) {
    if (player.mediaItemCount == 0) return
    val current = player.currentMediaItemIndex
    val order = listOf(current) + (0 until player.mediaItemCount).filter { it != current }.shuffled()
    player.setShuffleOrder(ShuffleOrder.DefaultShuffleOrder(order.toIntArray(), System.nanoTime()))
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

  private inner class Callback : MediaSession.Callback {
    override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult {
      val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
        .add(SessionCommand(SHUFFLE, Bundle.EMPTY))
        .add(SessionCommand(REPEAT, Bundle.EMPTY))
        .build()
      val player = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
      if (controller.uid != Process.myUid()) player.removeAll(Player.COMMAND_SET_MEDIA_ITEM, Player.COMMAND_CHANGE_MEDIA_ITEMS)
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
      return super.onSetMediaItems(mediaSession, controller, mediaItems, startIndex, startPositionMs)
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
