package com.appdison76.musicplayer

import android.content.Context
import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** 마지막으로 듣던 목록. 앱이 꺼진 뒤에도 홈 화면 위젯에서 이어 들을 수 있게 남긴다 */
@OptIn(UnstableApi::class)
object LastQueue {
  private val writer = Executors.newSingleThreadExecutor()
  private fun file(context: Context) = File(context.filesDir, "last_queue.json")
  private fun prefs(context: Context) = context.getSharedPreferences("music_player", Context.MODE_PRIVATE)

  fun saveList(context: Context, player: Player) {
    if (player.mediaItemCount == 0) return
    val tracks = (0 until player.mediaItemCount).map { Track.of(player.getMediaItemAt(it)) }
    writer.execute {
      try {
        val json = JSONArray().apply { tracks.forEach { put(it.toJson()) } }.toString()
        val temp = File(context.filesDir, "last_queue.tmp")
        temp.writeText(json)
        temp.renameTo(file(context))
      } catch (e: Exception) {
        Log.w("LastQueue", "save", e)
      }
    }
    savePlace(context, player)
  }

  fun savePlace(context: Context, player: Player) {
    val item = player.currentMediaItem ?: return
    prefs(context).edit()
      .putInt("lastIndex", player.currentMediaItemIndex)
      .putLong("lastPosition", player.currentPosition)
      .putString("lastTrack", Track.of(item).toJson().toString())
      .apply()
  }

  /** 마지막으로 듣던 노래 */
  fun track(context: Context): Track? = try {
    prefs(context).getString("lastTrack", null)?.let { Track.from(JSONObject(it)) }
  } catch (e: Exception) {
    null
  }

  /** 이어 들을 목록. 그사이 지워진 노래는 건너뛰고, 들을 것이 없으면 null */
  fun load(context: Context): MediaSession.MediaItemsWithStartPosition? = try {
    val json = JSONArray(file(context).readText())
    val tracks = (0 until json.length()).map { Track.from(json.getJSONObject(it)) }
    val index = prefs(context).getInt("lastIndex", 0).coerceIn(tracks.indices)
    val start = (tracks.indices).map { (index + it) % tracks.size }.firstOrNull { canOpen(context, tracks[it].uri) }
    start?.let { MediaSession.MediaItemsWithStartPosition(tracks.map(Track::toItem), it, if (it == index) prefs(context).getLong("lastPosition", 0) else 0) }
  } catch (e: Exception) {
    null
  }

  private fun canOpen(context: Context, uri: String) = try {
    context.contentResolver.openAssetFileDescriptor(Uri.parse(uri), "r")?.use { true } ?: false
  } catch (e: Exception) {
    false
  }
}
