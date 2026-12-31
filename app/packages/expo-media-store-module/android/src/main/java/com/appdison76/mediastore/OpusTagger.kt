package com.appdison76.mediastore

import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * 이름은 .m4a 여도 속은 WebM(Opus)인 음악이 많다. WebM 에 적은 제목과 가수는 다른 음악 앱이 읽지 못하므로
 * 소리는 그대로 두고 Ogg 라는 그릇에 옮겨 담으면서 이름을 적는다.
 */
object OpusTagger {
  private const val SERIAL = 1
  private const val PACKETS_PER_PAGE = 50 // 약 1초

  /** WebM 안에 Opus 소리가 있는 파일인지 */
  fun supports(source: File): Boolean = try {
    val head = ByteArray(4)
    source.inputStream().use { it.read(head) }
    head.contentEquals(byteArrayOf(0x1A, 0x45, 0xDF.toByte(), 0xA3.toByte())) && withTrack(source) { _, header -> header.isNotEmpty() } == true
  } catch (e: Exception) {
    false
  }

  fun copyWithTags(source: File, title: String, artist: String, out: OutputStream) {
    withTrack(source) { extractor, header ->
      var sequence = 0
      fun page(packets: List<ByteArray>, granule: Long, flags: Int) = out.write(oggPage(packets, granule, flags, sequence++))
      page(listOf(header), 0, 2)
      page(listOf(tags(title, artist)), 0, 0)

      var buffer = ByteBuffer.allocate(64 * 1024)
      var packets = mutableListOf<ByteArray>()
      var segments = 0
      var samples = 0L
      while (true) {
        val expected = if (android.os.Build.VERSION.SDK_INT >= 28) extractor.sampleSize else 0
        if (expected > buffer.capacity()) buffer = ByteBuffer.allocate(expected.toInt())
        buffer.clear()
        val size = extractor.readSampleData(buffer, 0)
        if (size < 0) break
        val packet = ByteArray(size).also { buffer.position(0); buffer.get(it) }
        val needed = size / 255 + 1
        if (packets.size == PACKETS_PER_PAGE || segments + needed > 255) {
          page(packets, samples, 0)
          packets = mutableListOf()
          segments = 0
        }
        packets += packet
        segments += needed
        samples += duration(packet)
        extractor.advance()
      }
      page(packets, samples, 4)
    } ?: throw IllegalStateException("No Opus track")
  }

  private fun <T> withTrack(source: File, work: (MediaExtractor, ByteArray) -> T): T? {
    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(source.path)
      for (i in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(i)
        if (format.getString(MediaFormat.KEY_MIME) != MediaFormat.MIMETYPE_AUDIO_OPUS) continue
        val csd = format.getByteBuffer("csd-0") ?: return null
        val header = ByteArray(csd.remaining()).also { csd.duplicate().get(it) }
        if (!String(header, Charsets.ISO_8859_1).startsWith("OpusHead")) return null
        extractor.selectTrack(i)
        return work(extractor, header)
      }
      return null
    } finally {
      extractor.release()
    }
  }

  /** 소리 조각 하나의 길이(48kHz 기준). 첫 바이트에 적혀 있다(RFC 6716 3.1) */
  private fun duration(packet: ByteArray): Int {
    if (packet.isEmpty()) return 0
    val toc = packet[0].toInt() and 0xff
    val config = toc shr 3
    val frame = when {
      config < 12 -> intArrayOf(480, 960, 1920, 2880)[config and 3]
      config < 16 -> intArrayOf(480, 960)[config and 1]
      else -> intArrayOf(120, 240, 480, 960)[config and 3]
    }
    val count = when (toc and 3) {
      0 -> 1
      3 -> if (packet.size > 1) packet[1].toInt() and 0x3f else 0
      else -> 2
    }
    return frame * count
  }

  private fun tags(title: String, artist: String): ByteArray {
    val out = ByteArrayOutputStream()
    fun number(n: Int) = out.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(n).array())
    fun text(s: String) = s.toByteArray().let { number(it.size); out.write(it) }
    out.write("OpusTags".toByteArray())
    text("MelodySnap")
    val list = listOfNotNull("TITLE=$title", artist.ifEmpty { null }?.let { "ARTIST=$it" })
    number(list.size)
    list.forEach(::text)
    return out.toByteArray()
  }

  private fun oggPage(packets: List<ByteArray>, granule: Long, flags: Int, sequence: Int): ByteArray {
    val lacing = packets.flatMap { p -> List(p.size / 255) { 255 } + p.size % 255 }
    val page = ByteBuffer.allocate(27 + lacing.size + packets.sumOf { it.size }).order(ByteOrder.LITTLE_ENDIAN)
    page.put("OggS".toByteArray()).put(0).put(flags.toByte()).putLong(granule).putInt(SERIAL).putInt(sequence).putInt(0).put(lacing.size.toByte())
    lacing.forEach { page.put(it.toByte()) }
    packets.forEach { page.put(it) }
    page.putInt(22, crc(page.array()))
    return page.array()
  }

  private val table = IntArray(256) { i ->
    var r = i shl 24
    repeat(8) { r = if (r < 0) (r shl 1) xor 0x04c11db7 else r shl 1 }
    r
  }

  private fun crc(bytes: ByteArray): Int {
    var r = 0
    for (b in bytes) r = (r shl 8) xor table[((r ushr 24) xor b.toInt()) and 0xff]
    return r
  }
}
