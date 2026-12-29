package com.fatanpurbazaar.app

import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

/**
 * The app's side of PhoneAlerts: while JavaScript runs it can ring with a player of its own, ask what the phone allows,
 * open the right settings page, and learn which notification the person tapped.
 */
class OrderAlertModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {

    init {
        current = ctx
    }

    companion object {
        private var player: MediaPlayer? = null
        private var current: ReactApplicationContext? = null

        /** Something happened on a notification while the app is alive. */
        fun emit(event: String, value: String) {
            current?.takeIf { it.hasActiveReactInstance() }?.emitDeviceEvent(event, value)
        }
    }

    override fun getName(): String = "OrderAlert"

    @ReactMethod
    fun createChannels(promise: Promise) {
        try {
            PhoneAlerts.createChannels(ctx)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CHANNEL_ERROR", e.message, e)
        }
    }

    /** Everything on this phone that can keep it from ringing (screen "सूचना और घंटी"). */
    @ReactMethod
    fun status(promise: Promise) {
        val nm = PhoneAlerts.manager(ctx)
        fun loud(id: String): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
            val c = nm.getNotificationChannel(id) ?: return false
            return c.importance >= NotificationManager.IMPORTANCE_HIGH && c.sound != null
        }
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        promise.resolve(
            Arguments.createMap().apply {
                putBoolean("allowed", NotificationManagerCompat.from(ctx).areNotificationsEnabled())
                putBoolean("calls", loud(PhoneAlerts.CHANNEL_CALLS))
                putBoolean("orders", loud(PhoneAlerts.CHANNEL_URGENT))
                putBoolean("fullScreen", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent())
                putBoolean("battery", pm.isIgnoringBatteryOptimizations(ctx.packageName))
                putBoolean("silent", am.ringerMode != AudioManager.RINGER_MODE_NORMAL || am.getStreamVolume(AudioManager.STREAM_RING) == 0)
                putString("maker", Build.MANUFACTURER)
                putInt("android", Build.VERSION.SDK_INT)
            },
        )
    }

    /** The phone's own settings page for one line of that screen; the app's page where a maker has removed it. */
    @ReactMethod
    fun openSettings(what: String, promise: Promise) {
        val app = Uri.parse("package:${ctx.packageName}")
        fun page(action: String) = Intent(action).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
        val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
        val wanted = when {
            what == "fullScreen" && Build.VERSION.SDK_INT >= 34 -> Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app)
            what == "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            what == "silent" -> Intent(Settings.ACTION_SOUND_SETTINGS)
            Build.VERSION.SDK_INT < Build.VERSION_CODES.O || what == "app" -> details
            what == "calls" -> page(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, PhoneAlerts.CHANNEL_CALLS)
            what == "orders" -> page(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, PhoneAlerts.CHANNEL_URGENT)
            else -> page(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        }
        for (i in listOf(wanted, details)) {
            try {
                ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                promise.resolve(true)
                return
            } catch (_: ActivityNotFoundException) {
            } catch (_: SecurityException) {
            }
        }
        promise.resolve(false)
    }

    /** What the person tapped to get here; null when he simply opened the app. */
    @ReactMethod
    fun takeLaunch(promise: Promise) {
        val note = PhoneAlerts.take(ctx, ctx.currentActivity?.intent)
        promise.resolve(note?.let { n -> Arguments.createMap().apply { for (k in listOf("action", "callId", "tag", "title", "body", "data")) putString(k, n.getString(k)) } })
    }

    /** The live connection told us and the app is not in front: the same ringing entry the push would have made. */
    @ReactMethod
    fun showIncoming(payload: ReadableMap, promise: Promise) {
        fun text(k: String) = if (payload.hasKey(k)) payload.getString(k).orEmpty() else ""
        PhoneAlerts.showJob(ctx, PhoneAlerts.Job(text("tag"), text("title"), text("body"), payload.getInt("ringSec"), payload.getBoolean("sound"), payload.getBoolean("takeable"), text("data")))
        promise.resolve(true)
    }

    @ReactMethod
    fun showCall(id: String, name: String, body: String, ringSec: Int, promise: Promise) {
        // the push's entry can decline without us: leave it
        if (!PhoneAlerts.callShown(ctx, id)) PhoneAlerts.showCall(ctx, PhoneAlerts.Call(id, name, body, ringSec, ""))
        promise.resolve(true)
    }

    @ReactMethod
    fun endCall(promise: Promise) {
        PhoneAlerts.endCall(ctx, null)
        promise.resolve(true)
    }

    @ReactMethod
    fun cancel(promise: Promise) {
        PhoneAlerts.stopJobs(ctx)
        promise.resolve(true)
    }

    /** Somebody else took this one. */
    @ReactMethod
    fun cancelOne(tag: String, promise: Promise) {
        PhoneAlerts.stopJob(ctx, tag)
        promise.resolve(true)
    }

    /** Rings this phone without any server, after a few seconds (time to lock it): tells a phone problem from a server problem. */
    @ReactMethod
    fun testHere(what: String, delaySec: Int, promise: Promise) {
        val id = "test-${System.currentTimeMillis()}"
        Handler(Looper.getMainLooper()).postDelayed({
            if (what == "CALL") PhoneAlerts.showCall(ctx, PhoneAlerts.Call(id, "जाँच की कॉल", "घंटी ठीक बज रही है", 20, ""))
            else PhoneAlerts.showJob(ctx, PhoneAlerts.Job(id, "जाँच: नया ऑर्डर", "घंटी ठीक बज रही है", 20, true, false, "{}"))
        }, delaySec * 1000L)
        promise.resolve(true)
    }

    /**
     * Ring and buzz until told to stop.
     *
     * ⚠️ On the RINGTONE stream and looping, because an order alert the rider sleeps through is
     * worth nothing — but `stopRinging` is called from every exit path on the JS side (accept,
     * reject, expiry, the screen unmounting, the app going to the background) so it can never be
     * left ringing. Being its own MediaPlayer rather than the channel's sound is what makes
     * stopping it possible at all: a channel sound plays for as long as it plays.
     */
    @ReactMethod
    fun startRinging(loop: Boolean, vibrate: Boolean, promise: Promise) {
        // ⚠️ Sound and buzz get a try/catch EACH, and deliberately so. They used to share one:
        // when MediaPlayer.prepare() failed — no ringtone set on the phone, a silent profile, a
        // device that refuses to open content://settings/system/ringtone (seen on the emulator) —
        // the throw jumped straight past the vibrate call, so the rider got neither sound NOR
        // buzz from a phone that was perfectly able to vibrate. The two are independent now and
        // the promise reports whether ANYTHING happened.
        var rang = false
        try {
            stopPlayer()
            player = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build(),
                )
                setDataSource(ctx, PhoneAlerts.jobSound(ctx))
                isLooping = loop
                setOnErrorListener { _, _, _ -> true }
                prepare()
                start()
            }
            rang = true
        } catch (e: Exception) {
            // A phone that will not ring is not a reason to drop the order: the card still shows,
            // and the buzz below still runs.
            stopPlayer()
        }
        var buzzed = false
        if (vibrate) {
            try {
                vibrator()?.let {
                    val pattern = longArrayOf(0, 600, 400, 600, 400)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        it.vibrate(VibrationEffect.createWaveform(pattern, if (loop) 0 else -1))
                    } else {
                        @Suppress("DEPRECATION")
                        it.vibrate(pattern, if (loop) 0 else -1)
                    }
                    buzzed = true
                }
            } catch (e: Exception) {
                // No vibrator, or a manufacturer ROM refusing the waveform. Nothing to recover.
            }
        }
        promise.resolve(rang || buzzed)
    }

    @ReactMethod
    fun stopRinging(promise: Promise) {
        stopPlayer()
        try {
            vibrator()?.cancel()
        } catch (_: Exception) {
        }
        promise.resolve(true)
    }

    private fun stopPlayer() {
        try {
            player?.let {
                if (it.isPlaying) it.stop()
                it.release()
            }
        } catch (_: Exception) {
        }
        player = null
    }

    private fun vibrator(): Vibrator? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
}
