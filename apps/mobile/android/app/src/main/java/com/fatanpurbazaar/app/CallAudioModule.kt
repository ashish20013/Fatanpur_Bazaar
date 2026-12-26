package com.fatanpurbazaar.app

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.view.WindowManager
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/**
 * v2 P12b — the sound side of an in-app call. Without "communication mode" Android plays the other person like music:
 * no echo removal, the wrong volume keys, on some phones hardly audible. A headset, when there is one, always wins over the
 * loudspeaker. Everything is put back by stop(); every call may come twice or in any order.
 */
class CallAudioModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {

    private val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var ring: MediaPlayer? = null
    private var tone: ToneGenerator? = null
    private var focus: AudioFocusRequest? = null
    private var talking = false

    override fun getName() = "CallAudio"

    /** Somebody calls: the phone's own ringtone, which stays quiet when the phone is on silent. */
    @ReactMethod
    fun ringtone() = safely {
        quiet()
        val uri = RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        if (am.ringerMode == AudioManager.RINGER_MODE_NORMAL && uri != null) {
            ring = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build(),
                )
                setDataSource(ctx, uri)
                isLooping = true
                setOnPreparedListener { if (ring === it) it.start() }
                prepareAsync()
            }
        }
        awake(true)
    }

    /** I am calling: the usual "tring… tring" until he picks up. */
    @ReactMethod
    fun ringback() = safely {
        quiet()
        callMode()
        route(true)
        tone = ToneGenerator(AudioManager.STREAM_VOICE_CALL, 70).also { it.startTone(ToneGenerator.TONE_SUP_RINGTONE) }
        awake(true)
    }

    @ReactMethod
    fun talk(speaker: Boolean) = safely {
        quiet()
        callMode()
        route(speaker)
        awake(true)
    }

    @ReactMethod
    fun setSpeaker(on: Boolean) = safely { if (talking) route(on) }

    @ReactMethod
    fun stop() = safely { restore() }

    override fun invalidate() {
        safely { restore() }
        super.invalidate()
    }

    private fun restore() {
        quiet()
        awake(false)
        if (!talking) return
        talking = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            am.clearCommunicationDevice()
        } else {
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = false
        }
        am.mode = AudioManager.MODE_NORMAL
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { am.abandonAudioFocusRequest(it) }
        focus = null
    }

    private fun quiet() {
        ring?.let { it.setOnPreparedListener(null); it.release() }
        ring = null
        tone?.release()
        tone = null
    }

    private fun callMode() {
        if (talking) return
        talking = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // music and videos pause while they talk
            focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .build()
                .also { am.requestAudioFocus(it) }
        }
        am.mode = AudioManager.MODE_IN_COMMUNICATION
    }

    private fun route(speaker: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val all = am.availableCommunicationDevices
            fun of(vararg t: Int) = all.firstOrNull { it.type in t }
            val headset = of(
                AudioDeviceInfo.TYPE_WIRED_HEADSET,
                AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                AudioDeviceInfo.TYPE_USB_HEADSET,
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                AudioDeviceInfo.TYPE_BLE_HEADSET,
            )
            val to = headset ?: if (speaker) of(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) else of(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)
            if (to != null) am.setCommunicationDevice(to) else am.clearCommunicationDevice()
        } else {
            val headset = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
            }
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = speaker && !headset
        }
    }

    /** A screen that switches itself off in the middle of a call lets Android put the app to sleep. */
    private fun awake(on: Boolean) {
        val w = ctx.currentActivity?.window ?: return
        if (on) w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** Sound that cannot be arranged must never end the call (or the app). */
    private fun safely(work: () -> Unit) {
        UiThreadUtil.runOnUiThread {
            try {
                work()
            } catch (e: RuntimeException) {
                android.util.Log.w("CallAudio", e)
            } catch (e: java.io.IOException) {
                android.util.Log.w("CallAudio", e)
            }
        }
    }
}
