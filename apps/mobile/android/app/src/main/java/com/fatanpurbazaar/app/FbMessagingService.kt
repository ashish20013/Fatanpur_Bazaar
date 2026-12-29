package com.fatanpurbazaar.app

import com.google.firebase.messaging.RemoteMessage
import io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService
import org.json.JSONObject

/**
 * The only thing that works when the app is not running.
 *
 * ⚠️ Android asks this class only for DATA messages while the app is in the background; one with a `notification` part is
 * drawn by the system with one short sound. So the server sends everything that must ring as data only (C258, providers.ts).
 *
 * It extends the push library's own service and takes its place in the manifest: with two services for the same event Android
 * picks one, and the other (a changed push address, or the ringing) would silently stop working.
 *
 * It does the least possible: read the fields, post the notification, return.
 */
class FbMessagingService : ReactNativeFirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val d = message.data
        val kind = d["kind"] ?: ""
        val front = PhoneAlerts.inFront()
        val ringSec = (d["ringSec"]?.toIntOrNull() ?: 45).coerceIn(5, 120)
        when (kind) {
            "call" -> {
                val id = d["callId"] ?: return
                // with the app open the call screen rings by itself; a test must ring anywhere
                if (front && !id.startsWith("test-")) return
                PhoneAlerts.showCall(applicationContext, PhoneAlerts.Call(id, (d["title"] ?: "").removePrefix("📞").trim(), d["body"] ?: "", ringSec, d["declineKey"] ?: ""))
            }
            "call_end" -> PhoneAlerts.endCall(applicationContext, d["callId"])
            // seller_order: a shop's new order · worker_offer: a job for a worker · ride_offer: a ride for a rider
            "pool", "incoming_order", "seller_order", "worker_offer", "ride_offer" -> {
                val tag = d["orderNumber"] ?: d["rideNumber"] ?: d["link"] ?: kind
                // with the app open its own card rings (store/alerts.tsx)
                if (front && !tag.startsWith("test-")) return
                val loud = d["ringtone"] != "0" && (d["priority"] ?: "HIGH") == "HIGH"
                val takeable = (d["actions"] ?: "").contains("ACCEPT")
                PhoneAlerts.showJob(applicationContext, PhoneAlerts.Job(tag, d["title"] ?: "नया ऑर्डर", d["body"] ?: "", ringSec, loud, takeable, JSONObject(d as Map<*, *>).toString()))
            }
        }
    }
}
