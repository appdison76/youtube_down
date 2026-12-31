package com.appdison76.musicplayer

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.util.Log
import android.util.Size
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** 차 화면에서 고르는 노래 목록. 앱을 열지 않아도 나오게, 앱이 「내 음악」을 읽을 때마다 남겨 둔다 */
@OptIn(UnstableApi::class)
object Catalog {
  const val ROOT = "root"
  private const val SONGS = "songs"
  private const val LISTS = "lists"
  private const val ARTISTS = "artists"
  private const val ALBUMS = "albums"
  private const val BREAK = "\n" // 목록 이름과 노래 번호 사이

  private class Group(val id: String, val name: String, val songs: List<Track>)
  private class Data(val songs: List<Track>, val lists: List<Group>) {
    val artists = groups(ARTISTS) { it.artist }
    val albums = groups(ALBUMS) { it.album }
    private fun groups(kind: String, of: (Track) -> String) = songs.filter { of(it).isNotBlank() }.groupBy(of)
      .map { (name, songs) -> Group("$kind/$name", name, songs) }.sortedBy { it.name.lowercase() }
  }

  private var data: Data? = null
  private fun file(context: Context) = File(context.filesDir, "car_catalog.json")

  @Synchronized
  fun save(context: Context, json: String) {
    val temp = File(context.filesDir, "car_catalog.tmp")
    temp.writeText(json)
    temp.renameTo(file(context))
    data = null
  }

  @Synchronized
  private fun read(context: Context): Data = data ?: try {
    val json = JSONObject(file(context).readText())
    val songs = json.getJSONArray("songs").let { a -> (0 until a.length()).map { Track.from(a.getJSONObject(it)) } }
    val lists = json.getJSONArray("lists").let { a ->
      (0 until a.length()).map(a::getJSONObject).map { list ->
        val id = list.getString("id")
        val inside = list.getJSONArray("songs")
        Group("$LISTS/$id", AUTO[id]?.let(context::getString) ?: list.optString("name"), (0 until inside.length()).map { songs[inside.getInt(it)] })
      }
    }
    Data(songs, lists)
  } catch (e: Exception) {
    if (file(context).exists()) Log.w("Catalog", "read", e)
    Data(emptyList(), emptyList())
  }.also { data = it }

  private val AUTO = mapOf(
    "autoMost" to R.string.music_player_most,
    "autoRecent" to R.string.music_player_recent,
    "autoAdded" to R.string.music_player_added,
    "autoForgotten" to R.string.music_player_forgotten,
  )

  fun root(context: Context) = folder(ROOT, context.applicationInfo.loadLabel(context.packageManager).toString(), null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)

  /** parent 안에 들어 있는 것. 없는 목록이면 null */
  fun children(context: Context, parent: String): List<MediaItem>? {
    val all = read(context)
    fun open(groups: List<Group>, type: Int) = groups.filter { it.songs.isNotEmpty() }.map { g ->
      folder(g.id, g.name, context.getString(R.string.music_player_count, g.songs.size), g.songs.firstOrNull { it.art != null }?.let { art(context, it) }, type)
    }
    return when (parent) {
      ROOT -> listOf(
        folder(LISTS, context.getString(R.string.music_player_lists), null, null, MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS),
        folder(SONGS, context.getString(R.string.music_player_songs), null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED),
        folder(ARTISTS, context.getString(R.string.music_player_artists), null, null, MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS),
        folder(ALBUMS, context.getString(R.string.music_player_albums), null, null, MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS),
      )
      LISTS -> open(all.lists, MediaMetadata.MEDIA_TYPE_PLAYLIST)
      ARTISTS -> open(all.artists, MediaMetadata.MEDIA_TYPE_ARTIST)
      ALBUMS -> open(all.albums, MediaMetadata.MEDIA_TYPE_ALBUM)
      else -> songsIn(all, parent)?.map { song(context, it, parent) }
    }
  }

  fun item(context: Context, id: String): MediaItem? {
    if (id == ROOT) return root(context)
    if (BREAK in id) {
      val (parent, song) = id.split(BREAK, limit = 2)
      return songsIn(read(context), parent)?.find { it.id == song }?.let { song(context, it, parent) }
    }
    return listOf(ROOT, LISTS, ARTISTS, ALBUMS).firstNotNullOfOrNull { parent -> children(context, parent)?.find { it.mediaId == id } }
  }

  /** 차에서 노래를 고르면 그 노래가 든 목록을 통째로 튼다. 돌려주는 값: 목록과 시작할 번호 */
  fun open(context: Context, id: String): Pair<List<Track>, Int>? {
    val all = read(context)
    if (BREAK !in id) return songsIn(all, id)?.takeIf { it.isNotEmpty() }?.let { it to 0 }
    val (parent, song) = id.split(BREAK, limit = 2)
    val songs = songsIn(all, parent) ?: return null
    return songs.indexOfFirst { it.id == song }.takeIf { it >= 0 }?.let { songs to it }
  }

  /** 말로 찾은 노래. 아무 말도 없으면 모두 */
  fun search(context: Context, words: String): List<Track> {
    val all = read(context)
    val wanted = words.lowercase().split(Regex("\\s+")).filter(String::isNotBlank)
    all.lists.find { it.name.equals(words.trim(), ignoreCase = true) }?.let { return it.songs }
    return all.songs.filter { song -> "${song.title} ${song.artist} ${song.album}".lowercase().let { text -> wanted.all(text::contains) } }
  }

  fun found(context: Context, words: String) = search(context, words).map { song(context, it, SONGS) }

  private fun songsIn(all: Data, parent: String): List<Track>? =
    if (parent == SONGS) all.songs else (all.lists + all.artists + all.albums).find { it.id == parent }?.songs

  private fun folder(id: String, name: String, about: String?, art: Uri?, type: Int) = MediaItem.Builder().setMediaId(id).setMediaMetadata(
    MediaMetadata.Builder().setTitle(name).setSubtitle(about).setArtworkUri(art).setIsBrowsable(true).setIsPlayable(false).setMediaType(type).build()
  ).build()

  private fun song(context: Context, track: Track, parent: String) = MediaItem.Builder().setMediaId("$parent$BREAK${track.id}").setMediaMetadata(
    MediaMetadata.Builder().setTitle(track.title).setArtist(track.artist.ifEmpty { null }).setAlbumTitle(track.album.ifEmpty { null })
      .setArtworkUri(track.art?.let { art(context, track) }).setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC).build()
  ).build()

  private fun art(context: Context, track: Track): Uri = Uri.parse("content://${context.packageName}.songart/${key(track)}")
  private fun key(track: Track) = MessageDigest.getInstance("SHA-1").digest("${track.art}|${track.uri}".toByteArray()).joinToString("") { "%02x".format(it) }
  fun byArtKey(context: Context, key: String) = read(context).songs.find { key(it) == key }
}

/** 차 화면에 노래 그림을 내준다. 차는 인터넷 주소나 앱 안의 파일을 직접 열지 못한다 */
class SongArtProvider : ContentProvider() {
  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val context = context ?: throw FileNotFoundException()
    val key = uri.lastPathSegment?.takeIf { mode == "r" && it.matches(Regex("[0-9a-f]{40}")) } ?: throw FileNotFoundException()
    val saved = File(File(context.cacheDir, "songart").apply { mkdirs() }, key)
    if (!saved.exists()) {
      val track = Catalog.byArtKey(context, key) ?: throw FileNotFoundException()
      val temp = File.createTempFile(key, null, saved.parentFile)
      try {
        fetch(context, track, temp)
        temp.renameTo(saved)
      } catch (e: Exception) {
        throw FileNotFoundException(e.message)
      } finally {
        temp.delete()
      }
    }
    return ParcelFileDescriptor.open(saved, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  private fun fetch(context: Context, track: Track, to: File) {
    val art = Uri.parse(track.art)
    when (art.scheme) {
      "https" -> (URL(track.art).openConnection() as HttpURLConnection).run {
        connectTimeout = 5000
        readTimeout = 5000
        try {
          inputStream.use { from -> to.outputStream().use(from::copyTo) }
        } finally {
          disconnect()
        }
      }
      "content" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val picture = context.contentResolver.loadThumbnail(Uri.parse(track.uri), Size(320, 320), null)
        to.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 90, it) }
      } else {
        context.contentResolver.openInputStream(art)!!.use { from -> to.outputStream().use(from::copyTo) }
      }
      else -> File(art.path!!).copyTo(to, overwrite = true)
    }
  }

  override fun onCreate() = true
  override fun getType(uri: Uri) = "image/jpeg"
  override fun query(uri: Uri, columns: Array<String>?, where: String?, args: Array<String>?, order: String?) = null
  override fun insert(uri: Uri, values: ContentValues?) = null
  override fun update(uri: Uri, values: ContentValues?, where: String?, args: Array<String>?) = 0
  override fun delete(uri: Uri, where: String?, args: Array<String>?) = 0
}
