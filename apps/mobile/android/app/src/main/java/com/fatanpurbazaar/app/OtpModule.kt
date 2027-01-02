package com.fatanpurbazaar.app

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status

/**
 * Fills the login code (C304). No SMS permission: Play services watches for one message with a code for five minutes
 * and asks the person, on its own sheet, whether this app may read that one message. The app never sees any other.
 */
class OtpModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    private var receiver: BroadcastReceiver? = null

    init {
        reactContext.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
                if (requestCode != ASK || resultCode != Activity.RESULT_OK) return
                data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE)?.let { reactApplicationContext.emitDeviceEvent("otp.sms", it) }
            }
        })
    }

    override fun getName(): String = "FbOtp"

    /** Resolves true once Play services listens. The code is asked for only after that, or a fast SMS would be missed. */
    @ReactMethod
    fun listen(promise: Promise) {
        stop()
        val r = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = ask(intent)
        }
        try {
            // exported, because Play services sends it; SEND_PERMISSION is held by Play services alone
            ContextCompat.registerReceiver(reactApplicationContext, r, IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION), SmsRetriever.SEND_PERMISSION, null, ContextCompat.RECEIVER_EXPORTED)
            receiver = r
            SmsRetriever.getClient(reactApplicationContext).startSmsUserConsent(null)
                .addOnSuccessListener { promise.resolve(true) }
                .addOnFailureListener { promise.resolve(false) }
        } catch (e: Exception) {
            promise.resolve(false) // a phone without Play services: the code is typed
        }
    }

    @ReactMethod
    fun stop() {
        receiver?.let { try { reactApplicationContext.unregisterReceiver(it) } catch (_: IllegalArgumentException) {} }
        receiver = null
    }

    /** What was copied after `since` (ms), or null. Older clipboard text is not even looked at. */
    @ReactMethod
    fun copiedSince(since: Double, promise: Promise) {
        try {
            val board = reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val about = board.primaryClipDescription
            val fresh = Build.VERSION.SDK_INT >= 26 && about != null && about.hasMimeType("text/*") && about.timestamp > since
            promise.resolve(if (fresh) board.primaryClip?.getItemAt(0)?.text?.toString()?.take(40) else null)
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }

    private fun ask(intent: Intent) {
        val status = IntentCompat.getParcelableExtra(intent, SmsRetriever.EXTRA_STATUS, Status::class.java)
        if (status?.statusCode != CommonStatusCodes.SUCCESS) return
        val sheet = IntentCompat.getParcelableExtra(intent, SmsRetriever.EXTRA_CONSENT_INTENT, Intent::class.java) ?: return
        val activity = reactApplicationContext.currentActivity ?: return
        // an intent handed to us is started only when it is Play services' own page
        if (sheet.resolveActivity(activity.packageManager)?.packageName != "com.google.android.gms") return
        sheet.removeFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        try { activity.startActivityForResult(sheet, ASK) } catch (_: Exception) {}
    }

    private companion object {
        const val ASK = 7304
    }
}
