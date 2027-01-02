package com.fatanpurbazaar.app

import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions

/**
 * v2 P11e (C170, A46) — reads a photo of a list on the phone itself (free; Hindi and English letters; the picture does not
 * leave the phone). The model comes from Google Play services, so the first photo after an install can say WAIT.
 */
class ReaderModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    override fun getName(): String = "FbReader"

    @ReactMethod
    fun read(uri: String, promise: Promise) {
        try {
            val reader = TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
            reader.process(InputImage.fromFilePath(ctx, Uri.parse(uri)))
                .addOnSuccessListener { text ->
                    val out = Arguments.createArray()
                    for (block in text.textBlocks) for (line in block.lines) {
                        val box = line.boundingBox ?: continue
                        out.pushMap(Arguments.createMap().apply {
                            putString("text", line.text)
                            putInt("x", box.left)
                            putInt("y", box.top)
                            putInt("h", box.height())
                        })
                    }
                    promise.resolve(out)
                }
                .addOnFailureListener { e ->
                    promise.reject(if (e is MlKitException && e.errorCode == MlKitException.UNAVAILABLE) "WAIT" else "FAILED", "not read")
                }
                .addOnCompleteListener { reader.close() }
        } catch (e: Exception) {
            promise.reject("FAILED", "not read")
        }
    }
}
