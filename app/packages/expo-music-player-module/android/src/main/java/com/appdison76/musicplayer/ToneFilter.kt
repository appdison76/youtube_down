package com.appdison76.musicplayer

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** 다섯 군데의 소리 크기를 바꾼다. gains = 아주 낮은 소리부터 아주 높은 소리까지의 데시벨 */
class ToneFilter(private val rate: Int, private val channels: Int, start: FloatArray) {
  private val now = start.copyOf()
  private val a = Array(BANDS) { DoubleArray(5) }
  private val z1 = Array(BANDS) { DoubleArray(channels) }
  private val z2 = Array(BANDS) { DoubleArray(channels) }
  private val frame = DoubleArray(channels)
  private var guard = 1.0
  private val release = 1.0 / (rate * 0.4)

  init {
    repeat(BANDS, ::design)
  }

  /** 바꿀 것이 없으면 원래 소리를 건드리지 않는다 */
  fun isFlat(target: FloatArray) = guard > 0.9999 && now.all { it == 0f } && target.all { it == 0f }

  /** 뚝 끊기는 소리가 나지 않게 조금씩 다가간다. 한 번에 짧은 토막(MAX_FRAMES)만 넣는다 */
  fun process(samples: ShortArray, frames: Int, target: FloatArray) {
    for (b in 0 until BANDS) {
      if (now[b] == target[b]) continue
      now[b] += (target[b] - now[b]).coerceIn(-STEP, STEP)
      design(b)
    }
    var i = 0
    repeat(frames) {
      var peak = 0.0
      for (c in 0 until channels) {
        var x = samples[i + c].toDouble()
        for (b in 0 until BANDS) {
          if (now[b] == 0f) {
            z1[b][c] = 0.0
            z2[b][c] = 0.0
            continue
          }
          val k = a[b]
          val y = k[0] * x + z1[b][c]
          z1[b][c] = k[1] * x - k[3] * y + z2[b][c]
          z2[b][c] = k[2] * x - k[4] * y
          x = y
        }
        frame[c] = x
        peak = maxOf(peak, abs(x))
      }
      // 키운 소리가 넘쳐서 깨지지 않게 그만큼 전체를 줄였다가 천천히 되돌린다
      guard = minOf(guard + (1 - guard) * release, if (peak > LIMIT) LIMIT / peak else 1.0)
      for (c in 0 until channels) samples[i + c] = Math.round(frame[c] * guard).toInt().toShort()
      i += channels
    }
  }

  private fun design(b: Int) {
    val f = minOf(FREQUENCIES[b], rate * 0.42)
    val gain = 10.0.pow(now[b] / 40.0)
    val w = 2 * PI * f / rate
    val cos = cos(w)
    val k = a[b]
    val a0: Double
    if (b == 0 || b == BANDS - 1) {
      val s = if (b == 0) 1.0 else -1.0
      val root = 2 * sqrt(gain) * sin(w) / 2 * sqrt(2.0)
      a0 = (gain + 1) + s * (gain - 1) * cos + root
      k[0] = gain * ((gain + 1) - s * (gain - 1) * cos + root)
      k[1] = s * 2 * gain * ((gain - 1) - s * (gain + 1) * cos)
      k[2] = gain * ((gain + 1) - s * (gain - 1) * cos - root)
      k[3] = -s * 2 * ((gain - 1) + s * (gain + 1) * cos)
      k[4] = (gain + 1) + s * (gain - 1) * cos - root
    } else {
      val alpha = sin(w) / (2 * WIDTH)
      a0 = 1 + alpha / gain
      k[0] = 1 + alpha * gain
      k[1] = -2 * cos
      k[2] = 1 - alpha * gain
      k[3] = -2 * cos
      k[4] = 1 - alpha / gain
    }
    for (n in k.indices) k[n] /= a0
  }

  companion object {
    const val BANDS = 5
    const val MAX_FRAMES = 256
    private val FREQUENCIES = doubleArrayOf(120.0, 300.0, 1200.0, 3600.0, 8500.0)
    private const val WIDTH = 0.8
    private const val STEP = 0.5f
    private const val LIMIT = 32000.0
  }
}
