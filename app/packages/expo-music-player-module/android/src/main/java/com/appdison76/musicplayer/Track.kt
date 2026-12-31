package com.appdison76.musicplayer

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import org.json.JSONObject

data class Track(
  @Field val id: String = "",
  @Field val uri: String = "",
  @Field val title: String = "",
  @Field val artist: String = "",
  @Field val album: String = "",
  @Field val art: String? = null,
  /** 그림의 위아래 검은 띠를 잘라 내려고 키우는 배율 */
  @Field val artZoom: Double = 1.0,
) : Record {
  fun toItem(): MediaItem {
    val address = Uri.parse(uri)
    return MediaItem.Builder()
      .setMediaId(id)
      .setUri(address)
      .setRequestMetadata(MediaItem.RequestMetadata.Builder().setMediaUri(address).build())
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setArtist(artist.ifEmpty { null })
          .setAlbumTitle(album.ifEmpty { null })
          .setArtworkUri(art?.let(Uri::parse))
          .setExtras(Bundle().apply { putDouble(ZOOM, artZoom) })
          .build()
      )
      .build()
  }

  fun toJson(): JSONObject = JSONObject()
    .put("id", id).put("uri", uri).put("title", title).put("artist", artist).put("album", album).put("art", art).put("artZoom", artZoom)

  companion object {
    private const val ZOOM = "artZoom"

    fun of(item: MediaItem) = Track(
      id = item.mediaId,
      uri = item.requestMetadata.mediaUri?.toString() ?: "",
      title = item.mediaMetadata.title?.toString() ?: "",
      artist = item.mediaMetadata.artist?.toString() ?: "",
      album = item.mediaMetadata.albumTitle?.toString() ?: "",
      art = item.mediaMetadata.artworkUri?.toString(),
      artZoom = item.mediaMetadata.extras?.getDouble(ZOOM, 1.0) ?: 1.0,
    )

    fun from(json: JSONObject) = Track(
      id = json.getString("id"),
      uri = json.getString("uri"),
      title = json.optString("title"),
      artist = json.optString("artist"),
      album = json.optString("album"),
      art = json.optString("art").ifEmpty { null },
      artZoom = json.optDouble("artZoom", 1.0),
    )
  }
}
