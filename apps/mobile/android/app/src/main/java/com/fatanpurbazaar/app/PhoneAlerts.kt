package com.fatanpurbazaar.app

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * v2 P15 (C258) — what the phone does when nobody is looking at the app: a new job or a call rings on the lock screen, over
 * another app, and with our app closed. No JavaScript is needed for any of it.
 *
 * The ring belongs to the notification (FLAG_INSISTENT repeats the channel's sound), not to a player of ours: Android stops
 * it by itself when the person pulls down the bar, presses the volume key, or when the time is up (setTimeoutAfter).
 */
object PhoneAlerts {
    const val CHANNEL_CALLS = "calls"
    const val CHANNEL_URGENT = "urgent_orders"
    const val CHANNEL_NORMAL = "orders"

    /** One entry per call / per order: the tag is its number. */
    private const val ID_CALL = 7302
    private const val ID_ORDER = 7301
    private const val ID_LATER = 7303

    private const val X_NOTE = "fb_note"
    private const val X_KEY = "fb_key"
    const val ANSWER = "ANSWER"
    const val ACCEPT = "ACCEPT"
    const val OPEN = "OPEN"

    /** Android opened the app by itself over the lock screen: he has not touched anything yet, so it goes on ringing. */
    const val SHOW = "SHOW"
    private const val DECLINE = "com.fatanpurbazaar.app.DECLINE"
    private const val DISMISS = "com.fatanpurbazaar.app.DISMISS"
    private const val TIMED_OUT = "com.fatanpurbazaar.app.TIMED_OUT"

    /** @param data everything the server sent, as JSON: the app builds its card from it */
    class Job(val tag: String, val title: String, val body: String, val ringSec: Int, val sound: Boolean, val takeable: Boolean, val data: String)
    class Call(val id: String, val name: String, val body: String, val ringSec: Int, val declineKey: String)

    // ───────────── channels ─────────────

    /**
     * Channels must exist before the first notification lands, and a channel's importance and sound are frozen at creation:
     * changing them later needs a new id. Called from MainApplication.onCreate, so a push that wakes a dead app finds them.
     */
    fun createChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = manager(context)
        val ring = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        fun loud(id: String, name: String, about: String, sound: Uri?, pattern: LongArray) {
            if (nm.getNotificationChannel(id) != null) return
            nm.createNotificationChannel(
                NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
                    description = about
                    enableVibration(true)
                    vibrationPattern = pattern
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                    setSound(sound, ring)
                },
            )
        }
        loud(CHANNEL_CALLS, "कॉल", "ऐप पर कॉल आने की घंटी", RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), longArrayOf(0, 800, 600, 800, 600))
        loud(CHANNEL_URGENT, "नए ऑर्डर", "नया ऑर्डर या काम आने पर बजने वाली सूचना", jobSound(context), longArrayOf(0, 500, 300, 500, 300, 500))
        if (nm.getNotificationChannel(CHANNEL_NORMAL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_NORMAL, "ऑर्डर की जानकारी", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "ऑर्डर से जुड़ी सामान्य सूचनाएं"
                },
            )
        }
    }

    /** res/raw/order_alert if the owner has dropped one in, otherwise the phone's own ringtone. */
    fun jobSound(context: Context): Uri {
        val id = context.resources.getIdentifier("order_alert", "raw", context.packageName)
        return if (id != 0) Uri.parse("android.resource://${context.packageName}/$id")
        else RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    }

    // ───────────── a job ─────────────

    fun showJob(context: Context, j: Job) {
        // told twice (two pushes for one order, or push + live connection): the first one stays
        if (shown(context, ID_ORDER).contains(j.tag)) return
        NotificationManagerCompat.from(context).cancel(j.tag, ID_LATER)
        val rings = j.sound && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        val note = Bundle().apply {
            putString("tag", j.tag)
            putString("title", j.title)
            putString("body", j.body)
            putString("data", j.data)
        }
        val b = base(context, if (j.sound) CHANNEL_URGENT else CHANNEL_NORMAL, j.title, j.body)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setContentIntent(open(context, j.tag, OPEN, note))
        if (rings) {
            b.setFullScreenIntent(open(context, j.tag, SHOW, note), true)
                .setTimeoutAfter(j.ringSec * 1000L)
                // the ringing entry goes away by itself; the job must stay readable
                .setDeleteIntent(tell(context, TIMED_OUT, j.tag, Bundle(note).apply { putLong("until", System.currentTimeMillis() + j.ringSec * 1000L) }))
            if (j.takeable) b.addAction(0, "मैं ले रहा हूँ", open(context, j.tag, ACCEPT, note))
            else b.addAction(0, "देखें", open(context, j.tag, OPEN, note))
            b.addAction(0, "अभी नहीं", tell(context, DISMISS, j.tag, note))
        }
        post(context, j.tag, ID_ORDER, b.build().apply { if (rings) flags = flags or Notification.FLAG_INSISTENT })
    }

    /** Nobody answered in time: silent, stays in the list. */
    private fun showLater(context: Context, note: Bundle) {
        val tag = note.getString("tag") ?: return
        val b = base(context, CHANNEL_NORMAL, note.getString("title") ?: "", note.getString("body") ?: "")
            .setSilent(true)
            .setAutoCancel(true)
            .setContentIntent(open(context, tag, OPEN, note))
        post(context, tag, ID_LATER, b.build())
    }

    // ───────────── a call ─────────────

    fun showCall(context: Context, c: Call) {
        val note = Bundle().apply {
            putString("callId", c.id)
            putString("declineKey", c.declineKey)
        }
        val look = open(context, c.id, OPEN, note)
        val answer = open(context, c.id, ANSWER, note)
        val decline = tell(context, DECLINE, c.id, note)
        fun plain() = base(context, CHANNEL_CALLS, c.name, c.body)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setOngoing(true)
            .setTimeoutAfter(c.ringSec * 1000L)
            .setContentIntent(look)
            .setFullScreenIntent(open(context, c.id, SHOW, note), true)
        val insist = { n: Notification -> n.apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) flags = flags or Notification.FLAG_INSISTENT } }
        val person = Person.Builder().setName(c.name.ifBlank { "फतनपुर बाज़ार" }).setImportant(true).build()
        val styled = plain().setStyle(NotificationCompat.CallStyle.forIncomingCall(person, decline, answer)).build()
        if (!post(context, c.id, ID_CALL, insist(styled))) {
            // some makers' Android refuses the call style: the same thing with two ordinary buttons
            post(context, c.id, ID_CALL, insist(plain().addAction(0, "काटें", decline).addAction(0, "उठाएँ", answer).build()))
        }
    }

    fun callShown(context: Context, id: String): Boolean = shown(context, ID_CALL).contains(id)

    /** @param id null = whatever call is ringing */
    fun endCall(context: Context, id: String?) {
        if (id != null) NotificationManagerCompat.from(context).cancel(id, ID_CALL)
        else shown(context, ID_CALL).forEach { NotificationManagerCompat.from(context).cancel(it, ID_CALL) }
    }

    fun stopJob(context: Context, tag: String) = NotificationManagerCompat.from(context).cancel(tag, ID_ORDER)

    fun stopJobs(context: Context) = shown(context, ID_ORDER).forEach { NotificationManagerCompat.from(context).cancel(it, ID_ORDER) }

    // ───────────── opened from a notification ─────────────

    /**
     * What the person tapped, once. MainActivity is exported (it is the launcher), so any app on the phone can start it with
     * extras of its own: only a note that carries this installation's secret counts, or a stranger's app could answer a call.
     */
    fun take(context: Context, intent: Intent?): Bundle? {
        val note = intent?.getBundleExtra(X_NOTE) ?: return null
        val mine = intent.getStringExtra(X_KEY) == secret(context)
        intent.removeExtra(X_NOTE)
        intent.removeExtra(X_KEY)
        return if (mine) note else null
    }

    private fun secret(context: Context): String {
        val p = context.getSharedPreferences("fb_alerts", Context.MODE_PRIVATE)
        return p.getString("key", null) ?: UUID.randomUUID().toString().also { p.edit().putString("key", it).apply() }
    }

    // ───────────── small parts ─────────────

    /** Is our app what he is looking at right now? */
    fun inFront(): Boolean {
        val me = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(me)
        return me.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }

    fun manager(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun shown(context: Context, id: Int): List<String> = manager(context).activeNotifications.filter { it.id == id }.mapNotNull { it.tag }

    private fun base(context: Context, channel: String, title: String, body: String): NotificationCompat.Builder {
        createChannels(context)
        return NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.primary))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(if (channel == CHANNEL_NORMAL) NotificationCompat.PRIORITY_DEFAULT else NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            // the same job told twice (two pushes, or push + live connection) rings once
            .setOnlyAlertOnce(true)
    }

    private fun open(context: Context, tag: String, action: String, note: Bundle): PendingIntent = PendingIntent.getActivity(
        context,
        "$tag/$action".hashCode(),
        Intent(context, MainActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(X_NOTE, Bundle(note).apply { putString("action", action) })
            .putExtra(X_KEY, secret(context)),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun tell(context: Context, what: String, tag: String, note: Bundle): PendingIntent = PendingIntent.getBroadcast(
        context,
        "$tag/$what".hashCode(),
        Intent(context, AlertButtons::class.java).setAction(what).putExtra(X_NOTE, note),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** false = this phone would not take it */
    private fun post(context: Context, tag: String, id: Int, n: Notification): Boolean = try {
        NotificationManagerCompat.from(context).notify(tag, id, n)
        true
    } catch (_: SecurityException) {
        // notifications are not allowed: the "सूचना और घंटी" screen says so
        true
    } catch (e: IllegalArgumentException) {
        android.util.Log.w("PhoneAlerts", e)
        false
    }

    /** The buttons that need no screen. Not exported: only our own notifications reach it. */
    class AlertButtons : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val note = intent.getBundleExtra(X_NOTE) ?: return
            when (intent.action) {
                DISMISS -> NotificationManagerCompat.from(context).cancel(note.getString("tag"), ID_ORDER)
                // also sent when he swipes it away himself: then he has seen it
                TIMED_OUT -> if (System.currentTimeMillis() >= note.getLong("until") - 1500) showLater(context, note)
                DECLINE -> {
                    val id = note.getString("callId") ?: return
                    endCall(context, id)
                    val key = note.getString("declineKey").orEmpty()
                    if (key.isEmpty()) OrderAlertModule.emit("fbCallDeclined", id) else decline(key, goAsync())
                }
            }
        }

        private fun decline(key: String, pending: PendingResult) = thread {
            try {
                val c = URL("${BuildConfig.FB_API}/v1/calls/decline").openConnection() as HttpURLConnection
                c.requestMethod = "POST"
                c.connectTimeout = 4000
                c.readTimeout = 4000
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(JSONObject().put("key", key).toString().toByteArray()) }
                c.responseCode
                c.disconnect()
            } catch (e: IOException) {
                // no network: the caller hears it ring out
                android.util.Log.w("PhoneAlerts", e)
            } finally {
                pending.finish()
            }
        }
    }
}
