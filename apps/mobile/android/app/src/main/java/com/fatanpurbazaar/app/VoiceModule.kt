package com.fatanpurbazaar.app

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale

/**
 * v2 P11c (C168) — the phone's own voice (free, no library, no server). say() settles exactly once: DONE when the text
 * was spoken to the end, STOPPED when it was cut short, NONE when this phone has no voice for the language. Everything runs on the
 * main thread; it falls silent when the app goes to the background.
 */
class VoiceModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx), LifecycleEventListener {
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var next: Triple<String, String, Promise>? = null
    private var current: Promise? = null
    private var id = 0

    init {
        ctx.addLifecycleEventListener(this)
    }

    override fun getName(): String = "FbVoice"

    @ReactMethod
    fun say(text: String, language: String, promise: Promise) {
        main.post {
            quiet()
            if (ready) speak(text, language, promise)
            else {
                next = Triple(text, language, promise)
                if (tts == null) open()
            }
        }
    }

    @ReactMethod
    fun stop() {
        main.post { quiet() }
    }

    private fun open() {
        try {
            tts = TextToSpeech(ctx) { status ->
                main.post {
                    val n = next
                    next = null
                    if (status == TextToSpeech.SUCCESS && tts != null) {
                        ready = true
                        n?.let { speak(it.first, it.second, it.third) }
                    } else {
                        tts = null
                        n?.third?.resolve("NONE")
                    }
                }
            }
        } catch (e: Exception) {
            tts = null
            next?.third?.resolve("NONE")
            next = null
        }
    }

    private fun speak(text: String, language: String, promise: Promise) {
        val t = tts
        if (t == null || t.setLanguage(Locale.forLanguageTag(language)) < TextToSpeech.LANG_AVAILABLE) {
            promise.resolve("NONE")
            return
        }
        current = promise
        val mine = "fb${++id}"
        t.setSpeechRate(0.95f)
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = settle(utteranceId, "DONE")

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = settle(utteranceId, "NONE")
        })
        if (t.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), mine) != TextToSpeech.SUCCESS) settle(mine, "NONE")
    }

    private fun settle(utteranceId: String?, result: String) {
        main.post {
            if (utteranceId == "fb$id") {
                current?.resolve(result)
                current = null
            }
        }
    }

    private fun quiet() {
        next?.third?.resolve("STOPPED")
        next = null
        current?.resolve("STOPPED")
        current = null
        id++
        tts?.stop()
    }

    override fun onHostResume() {}
    override fun onHostPause() {
        main.post { quiet() }
    }
    override fun onHostDestroy() {}

    override fun invalidate() {
        ctx.removeLifecycleEventListener(this)
        main.post {
            quiet()
            tts?.shutdown()
            tts = null
            ready = false
        }
        super.invalidate()
    }
}
