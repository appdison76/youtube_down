package com.appdison76.musicplayer

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.AudioProcessor.UnhandledAudioFormatException
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer

/** 고른 음색. 폰마다 다른 폰의 이퀄라이저 대신 앱이 직접 소리를 바꾼다 */
object Tone {
  const val OWN = "own"
  val PRESETS = mapOf(
    "normal" to floatArrayOf(0f, 0f, 0f, 0f, 0f),
    "bass" to floatArrayOf(7f, 4f, 0f, 0f, 0f),
    "voice" to floatArrayOf(-4f, -1f, 4f, 4f, 0f),
    "bright" to floatArrayOf(0f, -1f, 0f, 3f, 6f),
    "soft" to floatArrayOf(1f, 1f, 0f, -3f, -6f),
  )
  const val MAX = 10

  @Volatile
  var gains = PRESETS.getValue("normal")
    private set

  private fun prefs(context: Context) = context.getSharedPreferences("music_player", Context.MODE_PRIVATE)
  fun name(context: Context) = prefs(context).getString("tone", null).takeIf { it == OWN || it in PRESETS } ?: "normal"

  /** 직접 맞춰 둔 값. 다른 음색을 골라도 남아 있다 */
  fun own(context: Context): List<Int> = prefs(context).getString("toneOwn", null)?.split(",")?.mapNotNull(String::toIntOrNull)
    ?.takeIf { it.size == ToneFilter.BANDS } ?: List(ToneFilter.BANDS) { 0 }

  fun load(context: Context) {
    gains = PRESETS[name(context)] ?: own(context).map(Int::toFloat).toFloatArray()
  }

  fun set(context: Context, name: String, own: List<Int>?) {
    val edit = prefs(context).edit().putString("tone", name)
    if (own != null && own.size == ToneFilter.BANDS) edit.putString("toneOwn", own.joinToString(",") { it.coerceIn(-MAX, MAX).toString() })
    edit.apply()
    load(context)
  }
}

/** 재생되는 소리가 지나가는 길에서 음색을 입힌다 */
@OptIn(UnstableApi::class)
class ToneProcessor : BaseAudioProcessor() {
  private var filter: ToneFilter? = null
  private var samples = ShortArray(0)

  override fun onConfigure(format: AudioFormat): AudioFormat {
    if (format.encoding != C.ENCODING_PCM_16BIT) throw UnhandledAudioFormatException(format)
    return format
  }

  override fun onFlush() {
    filter = if (inputAudioFormat == AudioFormat.NOT_SET) null else ToneFilter(inputAudioFormat.sampleRate, inputAudioFormat.channelCount, Tone.gains)
    samples = ShortArray(ToneFilter.MAX_FRAMES * maxOf(1, inputAudioFormat.channelCount))
  }

  override fun onReset() {
    filter = null
  }

  override fun queueInput(input: ByteBuffer) {
    val size = input.remaining()
    if (size == 0) return
    val output = replaceOutputBuffer(size)
    val filter = filter
    val gains = Tone.gains
    if (filter == null || filter.isFlat(gains)) {
      output.put(input)
    } else {
      val channels = inputAudioFormat.channelCount
      while (input.hasRemaining()) {
        val count = minOf(samples.size, input.remaining() / 2)
        for (i in 0 until count) samples[i] = input.getShort()
        filter.process(samples, count / channels, gains)
        for (i in 0 until count) output.putShort(samples[i])
      }
    }
    output.flip()
  }
}
