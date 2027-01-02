package com.fatanpurbazaar.app

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * v2 P11b (C167) — the phone's own speech recognition (free, no library). One sentence per start(): it ends at a pause.
 * The sound goes to whatever recognition service the phone uses (normally Google's); this app never records or keeps it.
 * SpeechRecognizer may only be touched on the main thread. start() settles exactly once: the words, or DENIED / NOTHING /
 * UNSUPPORTED. The words so far go to JS as "fbSpeechPartial".
 */
class SpeechModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var waiting: Promise? = null

    override fun getName(): String = "FbSpeech"

    @ReactMethod
    fun available(promise: Promise) {
        promise.resolve(SpeechRecognizer.isRecognitionAvailable(ctx))
    }

    @ReactMethod
    fun start(language: String, promise: Promise) {
        main.post {
            if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
                promise.reject("UNSUPPORTED", "no recognition service on this phone")
                return@post
            }
            end()
            fail("NOTHING")
            waiting = promise
            try {
                val r = SpeechRecognizer.createSpeechRecognizer(ctx)
                recognizer = r
                r.setRecognitionListener(object : RecognitionListener {
                    override fun onResults(results: Bundle?) {
                        val text = first(results)
                        end()
                        if (text.isEmpty()) fail("NOTHING") else {
                            waiting?.resolve(text)
                            waiting = null
                        }
                    }

                    override fun onPartialResults(partial: Bundle?) {
                        val text = first(partial)
                        if (text.isNotEmpty() && ctx.hasActiveReactInstance()) {
                            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("fbSpeechPartial", text)
                        }
                    }

                    override fun onError(error: Int) {
                        end()
                        fail(if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) "DENIED" else "NOTHING")
                    }

                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
                r.startListening(
                    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                        .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1),
                )
            } catch (e: Exception) {
                end()
                fail("NOTHING")
            }
        }
    }

    /** "हो गया": stop listening now and give what was heard. */
    @ReactMethod
    fun stop() {
        main.post { recognizer?.stopListening() }
    }

    /** The screen was left: forget it. */
    @ReactMethod
    fun cancel() {
        main.post {
            end()
            fail("NOTHING")
        }
    }

    override fun invalidate() {
        main.post { end() }
        super.invalidate()
    }

    private fun first(b: Bundle?): String =
        b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim() ?: ""

    private fun fail(code: String) {
        waiting?.reject(code, code)
        waiting = null
    }

    private fun end() {
        try {
            recognizer?.cancel()
            recognizer?.destroy()
        } catch (_: Exception) {
        }
        recognizer = null
    }
}
