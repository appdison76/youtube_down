package com.appdison76.mediastore

import android.app.SearchManager
import android.content.ContentValues
import android.content.Intent
import android.content.ClipData
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Log
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise
import java.io.File
import java.io.FileInputStream
import java.net.URLDecoder
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class MediaStoreModule : Module() {
  // readTextFolder 가 읽어 둔 내용. 파일 → (바뀐 시각, 내용). 바뀌지 않은 파일은 다시 읽지 않는다
  private val texts = ConcurrentHashMap<String, Pair<Long, String>>()

  private fun startOutside(intent: Intent) {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val from = appContext.currentActivity ?: appContext.reactContext ?: throw IllegalStateException("React context is null")
    from.startActivity(intent)
  }

  override fun definition() = ModuleDefinition {
    Name("MediaStoreModule")

    AsyncFunction("getContentUri") { fileUri: String, name: String?, promise: Promise ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction promise.reject("CONTEXT_ERROR", "React context is null", null)
        
        Log.d("MediaStoreModule", "========== getContentUri called ==========")
        Log.d("MediaStoreModule", "fileUri: $fileUri")
        
        // file:// URI에서 실제 경로 추출
        var filePath = fileUri
        if (filePath.startsWith("file://")) {
          filePath = filePath.replace("file://", "")
        }
        
        // URL 디코딩
        try {
          filePath = URLDecoder.decode(filePath, "UTF-8")
        } catch (e: Exception) {
          Log.w("MediaStoreModule", "Could not decode file path: ${e.message}")
        }
        
        val file = File(filePath)
        
        if (!file.exists()) {
          Log.e("MediaStoreModule", "❌ File does not exist: ${file.absolutePath}")
          return@AsyncFunction promise.reject("FILE_NOT_FOUND", "File does not exist: ${file.absolutePath}", null)
        }
        
        // FileProvider를 사용하여 content:// URI 생성
        // 「.fileprovider」는 웹뷰 것이라 앱 안에 저장한 파일을 내주지 못한다. expo-sharing 것은 앱 안과 공용 저장소를 모두 내준다
        val contentUri = FileProvider.getUriForFile(
          context,
          "${context.packageName}.SharingFileProvider",
          file,
          name ?: file.name // 받는 앱에 보이는 파일 이름
        )
        
        Log.d("MediaStoreModule", "✅ Content URI created: $contentUri")
        promise.resolve(contentUri.toString())
      } catch (e: Exception) {
        Log.e("MediaStoreModule", "❌ Error getting content URI", e)
        promise.reject("URI_ERROR", "Failed to get content URI: ${e.message}", e)
      }
    }

    AsyncFunction("saveToMediaStore") { fileUri: String, fileName: String, isVideo: Boolean, videoId: String?, title: String?, artist: String?, promise: Promise ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction promise.reject("CONTEXT_ERROR", "React context is null", null)
        
        Log.d("MediaStoreModule", "Saving file: $fileUri, fileName: $fileName, isVideo: $isVideo, videoId: $videoId")
        
        // DISPLAY_NAME 끝에 videoId 추가 (검색용)
        val namedFile = if (!videoId.isNullOrBlank()) {
          // 파일 확장자 앞에 videoId 추가: "파일명_videoId.mp4"
          val lastDotIndex = fileName.lastIndexOf('.')
          if (lastDotIndex > 0) {
            val nameWithoutExt = fileName.substring(0, lastDotIndex)
            val extension = fileName.substring(lastDotIndex)
            "${nameWithoutExt}_${videoId}${extension}"
          } else {
            "${fileName}_${videoId}"
          }
        } else {
          fileName
        }
        
        // 파일 URI를 실제 파일 경로로 변환
        val sourceFile = if (fileUri.startsWith("file://")) {
          File(fileUri.replace("file://", ""))
        } else {
          File(fileUri)
        }
        
        if (!sourceFile.exists()) {
          return@AsyncFunction promise.reject("FILE_NOT_FOUND", "Source file does not exist: ${sourceFile.absolutePath}", null)
        }
        
        Log.d("MediaStoreModule", "Source file exists: ${sourceFile.absolutePath}, size: ${sourceFile.length()}")
        
        // 속이 WebM 인 음악은 이름을 적을 수 있는 Ogg 로 옮겨 담는다
        val asOgg = !isVideo && !title.isNullOrBlank() && OpusTagger.supports(sourceFile)
        val displayNameWithVideoId = if (asOgg) "${namedFile.substringBeforeLast('.')}.ogg" else namedFile
        Log.d("MediaStoreModule", "Display name with videoId: $displayNameWithVideoId")
        
        // MIME 타입 결정
        val mimeType = if (asOgg) "audio/ogg" else if (isVideo) {
          when (fileName.substringAfterLast('.').lowercase()) {
            "mp4" -> "video/mp4"
            "mov" -> "video/quicktime"
            "avi" -> "video/x-msvideo"
            "mkv" -> "video/x-matroska"
            else -> "video/mp4"
          }
        } else {
          when (fileName.substringAfterLast('.').lowercase()) {
            "m4a" -> "audio/mp4"
            "mp3" -> "audio/mpeg"
            "aac" -> "audio/aac"
            "wav" -> "audio/wav"
            "ogg", "oga", "opus" -> "audio/ogg"
            "flac" -> "audio/flac"
            else -> "audio/mpeg"
          }
        }
        
        Log.d("MediaStoreModule", "MIME type: $mimeType")
        
        // MediaStore에 파일 저장
        val contentValues = ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, displayNameWithVideoId)
          put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
          put(MediaStore.MediaColumns.RELATIVE_PATH, if (isVideo) {
            "Movies/YouTube Videos"
          } else {
            "Music/YouTube Audio"
          })
        }
        
        val collection = if (isVideo) {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
          } else {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
          }
        } else {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
          } else {
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
          }
        }
        
        Log.d("MediaStoreModule", "Collection URI: $collection")
        
        val resolver = context.contentResolver
        val mediaUri = resolver.insert(collection, contentValues)
        
        if (mediaUri == null) {
          return@AsyncFunction promise.reject("INSERT_FAILED", "Failed to create media entry in MediaStore", null)
        }
        
        Log.d("MediaStoreModule", "Media URI created: $mediaUri")
        
        // 파일 내용 복사
        try {
          val open = { resolver.openOutputStream(mediaUri) ?: throw IllegalStateException("Failed to open output stream") }
          // 다른 음악 앱에서도 제목과 가수가 보이도록 파일 안에 적어 넣는다. 못 적는 파일은 그대로 복사한다
          val tagged = !isVideo && !title.isNullOrBlank() && !asOgg && Mp4Tagger.copyWithTags(sourceFile, title, artist ?: "", open)
          if (asOgg) open().buffered().use { OpusTagger.copyWithTags(sourceFile, title!!, artist ?: "", it) }
          else if (!tagged) open().use { out -> FileInputStream(sourceFile).use { it.copyTo(out) } }
          
          // MediaStore에 파일이 추가되었음을 알림
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            contentValues.clear()
            contentValues.put(MediaStore.MediaColumns.IS_PENDING, 0)
            resolver.update(mediaUri, contentValues, null, null)
          }
          
          promise.resolve(mediaUri.toString())
        } catch (e: Exception) {
          Log.e("MediaStoreModule", "Error copying file", e)
          resolver.delete(mediaUri, null, null)
          promise.reject("COPY_ERROR", "Failed to copy file: ${e.message}", e)
        }
      } catch (e: Exception) {
        Log.e("MediaStoreModule", "Error saving to MediaStore", e)
          promise.reject("SAVE_ERROR", "Failed to save file: ${e.message}", e)
      }
    }

    // 폰에 있는 모든 음악. 벨소리, 알림음, 녹음은 뺀다
    AsyncFunction("getPhoneMusic") {
      val context = appContext.reactContext ?: throw IllegalStateException("React context is null")
      val audio = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
      val hasFolder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
      val columns = listOf(
        MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.ALBUM,
        MediaStore.Audio.Media.ALBUM_ID, MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.DATE_ADDED,
        MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.MIME_TYPE,
        if (hasFolder) MediaStore.Audio.Media.RELATIVE_PATH else MediaStore.Audio.Media.DATA,
      )
      val songs = mutableListOf<Map<String, Any?>>()
      context.contentResolver.query(audio, columns.toTypedArray(), "${MediaStore.Audio.Media.IS_MUSIC} != 0", null, null)?.use { c ->
        while (c.moveToNext()) {
          val path = c.getString(10) ?: ""
          songs += mapOf(
            "uri" to Uri.withAppendedPath(audio, c.getLong(0).toString()).toString(),
            "title" to c.getString(1),
            "artist" to c.getString(2),
            "album" to c.getString(3),
            "albumId" to c.getLong(4).toString(),
            "duration" to c.getLong(5).toDouble(),
            "size" to c.getLong(6).toDouble(),
            "addedAt" to c.getLong(7) * 1000.0,
            "fileName" to c.getString(8),
            "mime" to c.getString(9),
            "folder" to if (hasFolder) path else path.substringBeforeLast('/', "") + "/",
          )
        }
      }
      songs
    }

    // 허용받은 폴더에서 이름이 pattern 에 맞는 글 파일을 모두 읽는다. 목록은 한 번에 묻고 내용은 여럿을 함께 읽는다(수백 개일 수 있다)
    AsyncFunction("readTextFolder") { folder: String, pattern: String ->
      val resolver = (appContext.reactContext ?: throw IllegalStateException("React context is null")).contentResolver
      val tree = Uri.parse(folder)
      val wanted = Regex(pattern, RegexOption.IGNORE_CASE)
      val files = mutableListOf<Triple<String, String, Long>>()
      resolver.query(
        DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)),
        arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_LAST_MODIFIED), null, null, null,
      )?.use { c ->
        while (c.moveToNext()) {
          val name = c.getString(1) ?: continue
          if (wanted.containsMatchIn(name)) files += Triple(c.getString(0), name, c.getLong(2))
        }
      }
      val pool = Executors.newFixedThreadPool(6)
      try {
        pool.invokeAll(files.map { (id, name, changedAt) ->
          Callable {
            try {
              val known = texts[id]?.takeIf { changedAt > 0 && it.first == changedAt }?.second
              val text = known ?: resolver.openInputStream(DocumentsContract.buildDocumentUriUsingTree(tree, id))?.use { it.bufferedReader().readText() } ?: ""
              texts[id] = changedAt to text
              mapOf("fileName" to name, "changedAt" to changedAt.toDouble(), "text" to text)
            } catch (e: Exception) {
              Log.w("MediaStoreModule", "readTextFolder", e)
              null
            }
          }
        }).mapNotNull { it.get() }
      } finally {
        pool.shutdown()
      }
    }

    // 다른 음악 앱이 폰에 내보낸 재생목록. songs = 담긴 노래의 주소, text = 파일 내용(못 읽으면 비어 있다)
    @Suppress("DEPRECATION")
    AsyncFunction("getPhonePlaylists") {
      val resolver = (appContext.reactContext ?: throw IllegalStateException("React context is null")).contentResolver
      val lists = MediaStore.Audio.Playlists.EXTERNAL_CONTENT_URI
      val found = mutableListOf<Map<String, Any?>>()
      resolver.query(lists, arrayOf(MediaStore.Audio.Playlists._ID, MediaStore.Audio.Playlists.NAME, MediaStore.Audio.Playlists.DATE_MODIFIED), null, null, null)?.use { c ->
        while (c.moveToNext()) {
          val id = c.getLong(0)
          val songs = mutableListOf<String>()
          try {
            resolver.query(
              MediaStore.Audio.Playlists.Members.getContentUri("external", id),
              arrayOf(MediaStore.Audio.Playlists.Members.AUDIO_ID), null, null, MediaStore.Audio.Playlists.Members.PLAY_ORDER,
            )?.use { m -> while (m.moveToNext()) songs += Uri.withAppendedPath(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, m.getLong(0).toString()).toString() }
          } catch (e: Exception) {
            Log.w("MediaStoreModule", "playlist members $id", e)
          }
          val text = try {
            resolver.openInputStream(Uri.withAppendedPath(lists, id.toString()))?.use { it.bufferedReader().readText() } ?: ""
          } catch (e: Exception) {
            ""
          }
          found += mapOf("id" to id.toString(), "name" to (c.getString(1) ?: ""), "changedAt" to c.getLong(2) * 1000.0, "songs" to songs, "text" to text)
        }
      }
      found
    }

    // 폰에 있는 영상. 안드로이드 14부터는 허용한 영상만 나올 수도 있다
    AsyncFunction("getPhoneVideos") {
      val context = appContext.reactContext ?: throw IllegalStateException("React context is null")
      val video = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
      val hasFolder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
      val columns = arrayOf(
        MediaStore.Video.Media._ID, MediaStore.Video.Media.DISPLAY_NAME, MediaStore.Video.Media.DURATION, MediaStore.Video.Media.SIZE,
        MediaStore.Video.Media.DATE_ADDED, MediaStore.Video.Media.MIME_TYPE,
        if (hasFolder) MediaStore.Video.Media.RELATIVE_PATH else MediaStore.Video.Media.DATA,
      )
      val videos = mutableListOf<Map<String, Any?>>()
      context.contentResolver.query(video, columns, null, null, null)?.use { c ->
        while (c.moveToNext()) {
          val path = c.getString(6) ?: ""
          videos += mapOf(
            "uri" to Uri.withAppendedPath(video, c.getLong(0).toString()).toString(),
            "fileName" to (c.getString(1) ?: ""),
            "duration" to c.getLong(2).toDouble(),
            "size" to c.getLong(3).toDouble(),
            "addedAt" to c.getLong(4) * 1000.0,
            "mime" to (c.getString(5) ?: "video/*"),
            "folder" to if (hasFolder) path else path.substringBeforeLast('/', "") + "/",
          )
        }
      }
      videos
    }

    // 폰에 있는 음악과 영상을 지운다. 우리 앱이 넣지 않은 파일은 안드로이드가 한 번 더 묻는다. 돌려주는 값: 묻는 창을 띄웠는지
    AsyncFunction("deletePhoneMusic") { uris: List<String> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React context is null")
      val others = uris.map(Uri::parse).filter {
        try {
          context.contentResolver.delete(it, null, null)
          false
        } catch (e: SecurityException) {
          true
        }
      }
      if (others.isNotEmpty()) {
        val activity = appContext.activityProvider?.currentActivity
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || activity == null) throw SecurityException("Not allowed to delete")
        val request = MediaStore.createDeleteRequest(context.contentResolver, others)
        activity.startIntentSenderForResult(request.intentSender, 7301, null, 0, 0, 0)
      }
      others.isNotEmpty()
    }

    AsyncFunction("getContentUriByVideoId") { videoId: String, isVideo: Boolean, promise: Promise ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction promise.reject("CONTEXT_ERROR", "React context is null", null)
        
        Log.d("MediaStoreModule", "Searching for videoId: $videoId, isVideo: $isVideo")
        
        val resolver = context.contentResolver
        val collection = if (isVideo) {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
          } else {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
          }
        } else {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
          } else {
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
          }
        }
        
        // DISPLAY_NAME 끝에 videoId가 붙은 파일 검색
        // 예: "파일명_videoId.mp4" 또는 "파일명_videoId"
        val selection = "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?"
        val selectionArgs = arrayOf("%_$videoId%")
        
        val projection = arrayOf(
          MediaStore.MediaColumns._ID,
          MediaStore.MediaColumns.DISPLAY_NAME
        )
        
        Log.d("MediaStoreModule", "Querying MediaStore: collection=$collection, selection=$selection, videoId=$videoId")
        
        val cursor = resolver.query(
          collection,
          projection,
          selection,
          selectionArgs,
          "${MediaStore.MediaColumns.DATE_ADDED} DESC" // 최신순
        )
        
        if (cursor == null) {
          Log.e("MediaStoreModule", "❌ Cursor is null")
          return@AsyncFunction promise.reject("QUERY_ERROR", "Failed to query MediaStore", null)
        }
        
        try {
          if (cursor.moveToFirst()) {
            val idColumn = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
            val displayNameColumn = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            
            val id = cursor.getLong(idColumn)
            val displayName = cursor.getString(displayNameColumn)
            
            val contentUri = Uri.withAppendedPath(collection, id.toString())
            
            Log.d("MediaStoreModule", "✅ Found file in external storage: $displayName, URI: $contentUri")
            promise.resolve(contentUri.toString())
          } else {
            Log.w("MediaStoreModule", "⚠️ No file found with videoId: $videoId")
            promise.reject("NOT_FOUND", "No file found in external storage with videoId: $videoId", null)
          }
        } finally {
          cursor.close()
        }
      } catch (e: Exception) {
        Log.e("MediaStoreModule", "Error in getContentUriByVideoId: ${e.message}", e)
        promise.reject("QUERY_ERROR", "Failed to find file by videoId: ${e.message}", e)
      }
    }

    AsyncFunction("shareContentUri") { contentUri: String, mimeType: String, fileName: String, promise: Promise ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction promise.reject("CONTEXT_ERROR", "React context is null", null)
        
        Log.d("MediaStoreModule", "Sharing content URI: $contentUri, mimeType: $mimeType, fileName: $fileName")
        
        val uri = Uri.parse(contentUri)
        
        // Intent 생성
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
          type = mimeType
          putExtra(Intent.EXTRA_STREAM, uri)
          putExtra(Intent.EXTRA_SUBJECT, fileName)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          // ClipData를 사용하여 URI 권한을 더 명확하게 부여
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
            clipData = ClipData.newUri(context.contentResolver, fileName, uri)
          }
        }
        
        // Chooser 생성 (작은 공유창 → 더보기 → 큰 공유창)
        val chooserIntent = Intent.createChooser(shareIntent, fileName)
        chooserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        chooserIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        // Chooser Intent에도 ClipData 추가
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
          chooserIntent.clipData = ClipData.newUri(context.contentResolver, fileName, uri)
        }
        
        // Activity 가져오기
        val activity = appContext.activityProvider?.currentActivity
        if (activity != null) {
          activity.startActivity(chooserIntent)
          Log.d("MediaStoreModule", "Share intent started successfully via Activity")
        } else {
          // Activity가 없으면 Context에서 시작 (FLAG_ACTIVITY_NEW_TASK 필요)
          context.startActivity(chooserIntent)
          Log.d("MediaStoreModule", "Share intent started successfully via Context")
        }
        
        promise.resolve(true)
      } catch (e: Exception) {
        Log.e("MediaStoreModule", "Error sharing content URI", e)
        promise.reject("SHARE_ERROR", "Failed to share file: ${e.message}", e)
      }
    }

    // 정한 앱으로만 연다. 그 앱이 없거나 못 열면 오류를 돌려준다
    AsyncFunction("openInApp") { packageName: String, action: String, data: String, mimeType: String? ->
      val uri = Uri.parse(data)
      val intent = Intent(action).setPackage(packageName)
      if (mimeType != null) intent.setDataAndType(uri, mimeType) else intent.setData(uri)
      if (uri.scheme == "content") {
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri("media", uri)
      }
      startOutside(intent)
    }

    // 음악 앱에 노래 이름을 넘겨 찾게 한다(안드로이드 공용 방식)
    AsyncFunction("searchInApp") { packageName: String, title: String, artist: String ->
      val intent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).setPackage(packageName)
        .putExtra(MediaStore.EXTRA_MEDIA_FOCUS, MediaStore.Audio.Media.ENTRY_CONTENT_TYPE)
        .putExtra(MediaStore.EXTRA_MEDIA_TITLE, title)
        .putExtra(MediaStore.EXTRA_MEDIA_ARTIST, artist)
        .putExtra(SearchManager.QUERY, "$title $artist".trim())
      startOutside(intent)
    }

    AsyncFunction("openContentUri") { contentUri: String, mimeType: String, promise: Promise ->
      try {
        val context = appContext.reactContext ?: return@AsyncFunction promise.reject("CONTEXT_ERROR", "React context is null", null)
        
        Log.d("MediaStoreModule", "Opening content URI: $contentUri, mimeType: $mimeType")
        
        val uri = Uri.parse(contentUri)
        
        // Intent 생성 (외부 플레이어로 열기)
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, mimeType)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          // ClipData를 사용하여 URI 권한을 더 명확하게 부여
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
            clipData = ClipData.newUri(context.contentResolver, "media", uri)
          }
        }
        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        
        // Activity 가져오기
        val activity = appContext.activityProvider?.currentActivity
        if (activity != null) {
          activity.startActivity(viewIntent)
          Log.d("MediaStoreModule", "View intent started successfully via Activity")
        } else {
          // Activity가 없으면 Context에서 시작 (FLAG_ACTIVITY_NEW_TASK 필요)
          context.startActivity(viewIntent)
          Log.d("MediaStoreModule", "View intent started successfully via Context")
        }
        
        promise.resolve(true)
      } catch (e: Exception) {
        Log.e("MediaStoreModule", "Error opening content URI", e)
        promise.reject("OPEN_ERROR", "Failed to open file: ${e.message}", e)
      }
    }
  }
}











