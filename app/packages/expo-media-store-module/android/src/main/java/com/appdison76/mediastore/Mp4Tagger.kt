package com.appdison76.mediastore

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer

/**
 * m4a 파일 안에 제목과 가수를 적어 복사한다. 삼성뮤직 같은 다른 음악 앱은 여기 적힌 이름을 보여 준다.
 * 소리는 그대로 두고 이름이 들어가는 칸(moov/udta)만 바꾼다. 처음 보는 모양의 파일이면 건드리지 않고 false 를 돌려준다.
 */
object Mp4Tagger {
  private class Box(val type: String, val start: Long, val size: Long, val head: Int)

  private const val MAX_MOOV = 32L * 1024 * 1024

  fun copyWithTags(source: File, title: String, artist: String, open: () -> OutputStream): Boolean {
    RandomAccessFile(source, "r").use { file ->
      val boxes = topBoxes(file) ?: return false
      val moov = boxes.singleOrNull { it.type == "moov" } ?: return false
      if (moov.head != 8 || moov.size > MAX_MOOV) return false
      val newMoov = retag(read(file, moov), title, artist) ?: return false

      val fragments = boxes.filter { it.type == "moof" }
      // 조각난 파일은 moov 가 앞에 있어야 한다. 조각이 파일 처음부터 잰 자리를 쓰면 밀려서 깨지므로 하지 않는다
      if (fragments.any { usesFilePosition(read(file, it)) }) return false

      open().use { out ->
        for (box in boxes) {
          when {
            box !== moov -> copy(file, box, out)
            fragments.isNotEmpty() -> out.write(newMoov)
            else -> { // 소리 자리가 밀리지 않도록 옛 칸은 빈칸으로 두고 새 칸을 맨 뒤에 붙인다
              out.write(ByteBuffer.allocate(8).putInt(box.size.toInt()).put("free".toByteArray()).array())
              copyRange(file, box.start + 8, box.size - 8, out)
            }
          }
        }
        if (fragments.isEmpty()) out.write(newMoov)
      }
      return true
    }
  }

  private fun topBoxes(file: RandomAccessFile): List<Box>? {
    val end = file.length()
    val list = mutableListOf<Box>()
    var at = 0L
    while (at < end) {
      if (end - at < 8) return null
      file.seek(at)
      var size = file.readInt().toLong() and 0xffffffffL
      val type = ByteArray(4).also(file::readFully).toString(Charsets.ISO_8859_1)
      var head = 8
      if (size == 1L) {
        size = file.readLong()
        head = 16
      }
      // size 0 = 파일 끝까지. 뒤에 붙일 수 없으니 다루지 않는다
      if (size < head || at + size > end) return null
      list += Box(type, at, size, head)
      at += size
    }
    return if (list.firstOrNull()?.type == "ftyp") list else null
  }

  private fun read(file: RandomAccessFile, box: Box): ByteArray {
    file.seek(box.start)
    return ByteArray(box.size.toInt()).also(file::readFully)
  }

  private fun copy(file: RandomAccessFile, box: Box, out: OutputStream) = copyRange(file, box.start, box.size, out)

  private fun copyRange(file: RandomAccessFile, start: Long, size: Long, out: OutputStream) {
    file.seek(start)
    val buffer = ByteArray(64 * 1024)
    var left = size
    while (left > 0) {
      val n = file.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
      if (n < 0) throw java.io.EOFException()
      out.write(buffer, 0, n)
      left -= n
    }
  }

  /** 안쪽 칸들의 (이름, 시작, 크기). 모양이 어긋나면 null */
  private fun children(bytes: ByteArray, from: Int, to: Int): List<Triple<String, Int, Int>>? {
    val list = mutableListOf<Triple<String, Int, Int>>()
    var at = from
    while (at < to) {
      if (to - at < 8) return null
      val size = ByteBuffer.wrap(bytes, at, 4).int
      if (size < 8 || size > to - at) return null
      list += Triple(String(bytes, at + 4, 4, Charsets.ISO_8859_1), at, size)
      at += size
    }
    return list
  }

  private fun usesFilePosition(moof: ByteArray): Boolean {
    val parts = children(moof, 8, moof.size) ?: return true
    return parts.filter { it.first == "traf" }.any { (_, start, size) ->
      val inner = children(moof, start + 8, start + size) ?: return true
      inner.any { it.first == "tfhd" && (moof[it.second + 11].toInt() and 1) != 0 }
    }
  }

  private fun retag(moov: ByteArray, title: String, artist: String): ByteArray? {
    val parts = children(moov, 8, moov.size) ?: return null
    val body = ByteArrayOutputStream()
    parts.filter { it.first != "udta" }.forEach { (_, start, size) -> body.write(moov, start, size) }
    val names = text("\u00a9nam", title) + (if (artist.isEmpty()) ByteArray(0) else text("\u00a9ART", artist))
    val handler = ByteArray(8) + "mdirappl".toByteArray() + ByteArray(9)
    body.write(box("udta", box("meta", ByteArray(4) + box("hdlr", handler) + box("ilst", names))))
    return box("moov", body.toByteArray())
  }

  private fun text(type: String, value: String) =
    box(type, box("data", byteArrayOf(0, 0, 0, 1, 0, 0, 0, 0) + value.toByteArray()))

  private fun box(type: String, body: ByteArray): ByteArray =
    ByteBuffer.allocate(8 + body.size).putInt(8 + body.size).put(type.toByteArray(Charsets.ISO_8859_1)).put(body).array()
}
