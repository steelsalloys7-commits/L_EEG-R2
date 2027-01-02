package com.steelsalloys.leeg.assistant

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/**
 * WebView JavaScript bridge exposing [TtsController] under `window.AndroidTts`.
 * Every TextToSpeech mutation is dispatched onto the main looper, and utterance
 * lifecycle transitions emit a `android-tts-status` CustomEvent on `window`.
 */
class TtsBridge(
    private val controller: TtsController,
) {
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var attachedWebView: WebView? = null

    init {
        controller.setStatusListener { snapshot ->
            dispatchStatusEvent(snapshot)
        }
    }

    @JavascriptInterface
    fun speak(text: String, rate: Double, voiceName: String) {
        val safeRate = if (rate.isFinite()) rate.toFloat() else 1.0f
        mainHandler.post {
            controller.speak(text, safeRate, voiceName.ifBlank { null })
        }
    }

    @JavascriptInterface
    fun stop() {
        mainHandler.post {
            controller.stop()
        }
    }

    @JavascriptInterface
    fun listVoices(): String {
        val array = JSONArray()
        for (voice in controller.listVoices()) {
            val obj = JSONObject()
                .put("name", voice.name)
                .put("lang", voice.lang)
                .put("localService", voice.localService)
            array.put(obj)
        }
        return array.toString()
    }

    @JavascriptInterface
    fun status(): String = snapshotToJson(controller.getStatus()).toString()

    fun detach() {
        attachedWebView = null
        controller.setStatusListener(null)
    }

    private fun dispatchStatusEvent(snapshot: TtsStatusSnapshot) {
        val detailJson = snapshotToJson(snapshot).toString()
        val js = "window.dispatchEvent(new CustomEvent('$STATUS_EVENT_NAME', { detail: $detailJson }));"
        mainHandler.post {
            val view = attachedWebView ?: return@post
            try {
                view.evaluateJavascript(js, null)
            } catch (_: Exception) {
                // Ignore if WebView is already tearing down
            }
        }
    }

    private fun snapshotToJson(snapshot: TtsStatusSnapshot): JSONObject =
        JSONObject()
            .put("state", snapshot.state.wireValue)
            .put("message", snapshot.message)
            .put("utteranceState", snapshot.utteranceState)
            .put("languageTag", snapshot.languageTag)
            .put("ready", snapshot.ready)

    companion object {
        const val JS_INTERFACE_NAME = "AndroidTts"
        const val STATUS_EVENT_NAME = "android-tts-status"

        /**
         * Registers the bridge on [webView] as `window.AndroidTts` without altering
         * MainActivity's layout. Call [detach] when destroying the WebView.
         */
        @SuppressLint("JavascriptInterface")
        fun attach(webView: WebView, controller: TtsController): TtsBridge {
            val bridge = TtsBridge(controller)
            bridge.attachedWebView = webView
            webView.addJavascriptInterface(bridge, JS_INTERFACE_NAME)
            return bridge
        }
    }
}
