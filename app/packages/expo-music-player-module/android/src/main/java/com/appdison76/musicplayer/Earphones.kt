package com.appdison76.musicplayer

import android.annotation.SuppressLint
import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver

/** 이어폰과 차에서 어떻게 할지 고른 것 */
object SoundSettings {
  const val STOP_ON_UNPLUG = "stopOnUnplug"
  const val PLAY_ON_EARPHONE = "playOnEarphone"
  const val PLAY_ON_CAR = "playOnCar"
  val ALL = mapOf(STOP_ON_UNPLUG to true, PLAY_ON_EARPHONE to false, PLAY_ON_CAR to false)

  private fun prefs(context: Context) = context.getSharedPreferences("music_player", Context.MODE_PRIVATE)
  fun isOn(context: Context, key: String) = prefs(context).getBoolean(key, ALL.getValue(key))
  fun set(context: Context, key: String, on: Boolean) {
    require(key in ALL)
    prefs(context).edit().putBoolean(key, on).apply()
  }
}

/** 이어폰 버튼을 몇 번 눌렀는지 센다. 한 번 = 멈추기/다시 듣기, 두 번 = 다음 노래, 세 번 = 앞 노래 */
class PressCounter(private val done: (Int) -> Unit) {
  private val handler = Handler(Looper.getMainLooper())
  private var count = 0
  private val finish = Runnable {
    val presses = count
    count = 0
    done(presses)
  }

  fun press() {
    count++
    handler.removeCallbacks(finish)
    if (count >= 3) finish.run() else handler.postDelayed(finish, WAIT_MS)
  }

  fun stop() = handler.removeCallbacks(finish)

  companion object {
    private const val WAIT_MS = 400L

    fun isPress(event: KeyEvent?) = event != null && event.keyCode in listOf(KeyEvent.KEYCODE_HEADSETHOOK, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
  }
}

/** 앱이 꺼져 있을 때 이어폰이나 차의 재생 버튼을 누르면 마지막으로 듣던 노래를 이어 튼다 */
@OptIn(UnstableApi::class)
class EarButtonReceiver : MediaButtonReceiver() {
  // 들을 노래가 없는데 켜면 안드로이드가 앱을 강제로 끝낸다
  override fun shouldStartForegroundService(context: Context, intent: Intent) = PlaybackService.instance != null || LastQueue.load(context) != null
}

private val audio = { context: Context -> context.getSystemService(Context.AUDIO_SERVICE) as AudioManager }

/** 통화 중이거나 다른 소리가 나오고 있으면 끼어들지 않는다 */
private fun isQuiet(context: Context) = audio(context).let { it.mode == AudioManager.MODE_NORMAL && !it.isMusicActive }

private fun playLast(context: Context) {
  if (PlaybackService.instance?.isOn == true || !isQuiet(context) || LastQueue.load(context) == null) return
  try {
    PlaybackService.instance?.toggle() ?: ContextCompat.startForegroundService(context, PlaybackService.resumeIntent(context))
  } catch (e: Exception) {
    Log.w("Earphones", "play", e)
  }
}

/** 블루투스 이어폰이나 차가 연결되면 이어서 튼다. 설정에서 켠 사람만 */
class ConnectReceiver : BroadcastReceiver() {
  @SuppressLint("MissingPermission")
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED) return
    if (intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1) != BluetoothProfile.STATE_CONNECTED) return
    val device = intent.parcel<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE) ?: return
    val key = try {
      settingFor(device.bluetoothClass)
    } catch (e: SecurityException) {
      null // 근처 기기 권한을 꺼 두었다
    }
    if (key == null || !SoundSettings.isOn(context, key)) return

    // 연결됐다는 소식이 소리 길이 바뀌는 것보다 빠르다. 폰 스피커로 나오지 않게 기다린다
    val pending = goAsync()
    val handler = Handler(Looper.getMainLooper())
    var tries = 0
    lateinit var check: Runnable
    check = Runnable {
      val ready = audio(context).getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP }
      if (ready || ++tries > 20) {
        if (ready) playLast(context.applicationContext)
        pending.finish()
      } else {
        handler.postDelayed(check, 300)
      }
    }
    handler.postDelayed(check, 700)
  }

  companion object {
    fun settingFor(type: BluetoothClass?): String? = when (type?.deviceClass) {
      BluetoothClass.Device.AUDIO_VIDEO_CAR_AUDIO, BluetoothClass.Device.AUDIO_VIDEO_HANDSFREE -> SoundSettings.PLAY_ON_CAR
      BluetoothClass.Device.AUDIO_VIDEO_WEARABLE_HEADSET, BluetoothClass.Device.AUDIO_VIDEO_HEADPHONES -> SoundSettings.PLAY_ON_EARPHONE
      else -> null // 집에 있는 스피커나 티브이에서 갑자기 나오면 놀란다
    }
  }
}

/** 줄 이어폰은 재생기가 떠 있는 동안에만 알 수 있다 */
class WiredWatcher(private val context: Context) : AudioDeviceCallback() {
  private var first = true

  fun start() = audio(context).registerAudioDeviceCallback(this, Handler(Looper.getMainLooper()))
  fun stop() = audio(context).unregisterAudioDeviceCallback(this)

  override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
    if (first) { // 처음에는 이미 꽂혀 있던 것을 알려 준다
      first = false
      return
    }
    if (SoundSettings.isOn(context, SoundSettings.PLAY_ON_EARPHONE) && added.any { it.isSink && it.type in WIRED }) playLast(context)
  }

  private companion object {
    val WIRED = listOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET)
  }
}
