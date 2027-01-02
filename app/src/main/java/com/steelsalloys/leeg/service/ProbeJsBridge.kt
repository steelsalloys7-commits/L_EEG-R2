package com.steelsalloys.leeg.service

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject

/**
 * Hardened WebView bridge exposing read-only foreground probe telemetry under
 * `window.AndroidProbe`. Starting/stopping capture stays strictly inside the resumed
 * MainActivity UI to honor Android 11+ foreground service start restrictions.
 */
class ProbeJsBridge private constructor() {
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var attachedWebView: WebView? = null

    @Volatile
    private var lastFrameDispatchMs: Long = 0L

    @Volatile
    private var lastStatusWire: String = ""

    private val bridgeListener: (ProbeBridgeSnapshot) -> Unit = { snap ->
        dispatchUpdates(snap)
    }

    @JavascriptInterface
    fun status(): String = statusToJson(ProbeFrameBridge.snapshot()).toString()

    @JavascriptInterface
    fun latestFrame(): String = ProbeFrameBridge.snapshot().lastFrameJson ?: "null"

    @JavascriptInterface
    fun isRunning(): Boolean = ProbeFrameBridge.isRunning()

    @JavascriptInterface
    fun isLoopbackMirrorEnabled(): Boolean = ProbeFrameBridge.isLoopbackMirrorEnabled()

    @JavascriptInterface
    fun setLoopbackMirrorEnabled(enabled: Boolean) {
        mainHandler.post {
            ProbeFrameBridge.setLoopbackMirrorEnabled(enabled)
        }
    }

    fun detach() {
        ProbeFrameBridge.removeListener(bridgeListener)
        attachedWebView = null
    }

    private fun dispatchUpdates(snap: ProbeBridgeSnapshot) {
        val statusObj = statusToJson(snap).toString()
        val now = System.currentTimeMillis()
        val statusChanged = statusObj != lastStatusWire
        val shouldSendFrame = snap.running &&
            snap.lastFrameJson != null &&
            (now - lastFrameDispatchMs >= FRAME_EMIT_INTERVAL_MS)

        if (!statusChanged && !shouldSendFrame) return
        if (statusChanged) lastStatusWire = statusObj
        if (shouldSendFrame) lastFrameDispatchMs = now

        mainHandler.post {
            val view = attachedWebView ?: return@post
            try {
                if (statusChanged) {
                    val statusJs =
                        "window.dispatchEvent(new CustomEvent('$STATUS_EVENT_NAME', { detail: $statusObj }));"
                    view.evaluateJavascript(statusJs, null)
                }
                if (shouldSendFrame && snap.lastFrameJson != null) {
                    val frameJs =
                        "window.dispatchEvent(new CustomEvent('$FRAME_EVENT_NAME', { detail: ${snap.lastFrameJson} }));"
                    view.evaluateJavascript(frameJs, null)
                }
            } catch (_: Exception) {
                // Ignore if WebView is already tearing down
            }
        }
    }

    private fun statusToJson(snap: ProbeBridgeSnapshot): JSONObject =
        JSONObject()
            .put("state", snap.state.wireValue)
            .put("statusMessage", snap.statusMessage)
            .put("running", snap.running)
            .put("frameCount", snap.frameCount)
            .put("loopbackMirrorEnabled", snap.loopbackMirrorEnabled)
            .put("lastError", snap.lastError ?: JSONObject.NULL)

    companion object {
        const val JS_INTERFACE_NAME = "AndroidProbe"
        const val STATUS_EVENT_NAME = "android-probe-status"
        const val FRAME_EVENT_NAME = "android-probe-frame"
        private const val FRAME_EMIT_INTERVAL_MS = 80L // ~12.5 Hz WebView updates

        @SuppressLint("JavascriptInterface")
        fun attach(webView: WebView): ProbeJsBridge {
            val bridge = ProbeJsBridge()
            bridge.attachedWebView = webView
            webView.addJavascriptInterface(bridge, JS_INTERFACE_NAME)
            ProbeFrameBridge.addListener(bridge.bridgeListener)
            return bridge
        }
    }
}
