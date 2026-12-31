package com.appdison76.musicplayer

import android.content.Context
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.MimeTypeMap
import java.io.File

/**
 * 다른 앱에서 「열기」나 「공유」로 보내 온 음악.
 * 빌려 온 파일은 앱을 닫으면 못 열기 때문에 저장한 음악과 같은 폴더에 옮겨 두고 튼다.
 * 설명 파일(metadata)이 없는 동안은 「내 음악」에 나오지 않고, 다음에 다른 음악을 열 때 지워진다.
 */
object OpenedMusic {
  private const val PREFIX = "open_"
  private const val MAX = 50
  private val TYPES = listOf("mp3", "m4a", "aac", "ogg", "oga", "opus", "flac", "wav")

  private fun isAudio(type: String?) = type != null && (type.startsWith("audio/") || type == "application/ogg" || type == "application/x-ogg")

  fun isOpen(intent: Intent) = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 && when (intent.action) {
    Intent.ACTION_VIEW -> intent.scheme in listOf("content", "file")
    // 카톡은 음악을 공유할 때 형을 「application/*」로 적어 보낸다. 음악인지는 파일을 열어 보고 안다
    Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> isAudio(intent.type) || (intent.type in listOf("application/*", "*/*") && intent.hasExtra(Intent.EXTRA_STREAM))
    else -> false
  }

  /** 보내 온 파일 주소들. 한 번 답하면 지운다 */
  fun take(intent: Intent): List<Uri> {
    if (!isOpen(intent)) return emptyList()
    val uris = when (intent.action) {
      Intent.ACTION_VIEW -> listOfNotNull(intent.data)
      Intent.ACTION_SEND -> listOfNotNull(intent.parcel<Uri>(Intent.EXTRA_STREAM))
      else -> intent.parcels<Uri>(Intent.EXTRA_STREAM)
    }
    intent.action = Intent.ACTION_MAIN
    return uris.take(MAX)
  }

  /** using = 지금 재생 목록에 있는 노래들. 지우지 않는다 */
  fun copy(context: Context, uris: List<Uri>, using: Set<String>): List<Map<String, Any?>> {
    val folder = File(context.filesDir, "downloads").apply { mkdirs() }
    folder.listFiles { f -> f.name.startsWith(PREFIX) && Uri.fromFile(f).toString() !in using && !File(context.filesDir, "metadata/${f.name}.json").exists() }
      ?.forEach { f ->
        f.delete()
        File(context.filesDir, "thumbnails/${f.name}.jpg").delete()
      }
    val now = System.currentTimeMillis()
    return uris.mapIndexedNotNull { i, uri ->
      try {
        copyOne(context, uri, folder, "$PREFIX${now}_$i")
      } catch (e: Exception) {
        Log.w("OpenedMusic", "copy", e)
        null
      }
    }
  }

  private fun copyOne(context: Context, uri: Uri, folder: File, name: String): Map<String, Any?> {
    // 다른 앱이 우리 앱 안의 파일을 가리켜 보내는 것은 받지 않는다
    require(uri.authority?.startsWith(context.packageName) != true)
    if (uri.scheme == "file") require(!File(uri.path!!).canonicalPath.startsWith(File(context.applicationInfo.dataDir).canonicalPath))

    val resolver = context.contentResolver
    val label = (if (uri.scheme == "file") null else resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null })
      ?: uri.lastPathSegment?.substringAfterLast('/') ?: ""
    val given = label.substringAfterLast('.', "").lowercase()
    val type = given.takeIf { it in TYPES } ?: when (val byMime = MimeTypeMap.getSingleton().getExtensionFromMimeType(resolver.getType(uri))) {
      in TYPES -> byMime
      "mp4", "3gp", "3gpp" -> "m4a"
      else -> "mp3"
    }
    val file = File(folder, "$name.$type")
    try {
      resolver.openInputStream(uri)!!.use { from -> file.outputStream().use(from::copyTo) }
      require(file.length() > 0)
      val info = MediaMetadataRetriever()
      try {
        info.setDataSource(file.path)
        require(info.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) != null)
        val art = info.embeddedPicture?.let { File(File(context.filesDir, "thumbnails").apply { mkdirs() }, "${file.name}.jpg").apply { writeBytes(it) } }
        return mapOf(
          "uri" to Uri.fromFile(file).toString(),
          "internalName" to file.name,
          "fileName" to label,
          "title" to info.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE),
          "artist" to info.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST),
          "album" to info.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM),
          "art" to art?.let { Uri.fromFile(it).toString() },
          "size" to file.length().toDouble(),
        )
      } finally {
        info.release()
      }
    } catch (e: Exception) {
      file.delete()
      throw e
    }
  }
}
