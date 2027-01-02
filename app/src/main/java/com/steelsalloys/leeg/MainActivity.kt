package com.steelsalloys.leeg

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import com.steelsalloys.leeg.assistant.TtsBridge
import com.steelsalloys.leeg.assistant.TtsController
import com.steelsalloys.leeg.service.ProbeBridgeSnapshot
import com.steelsalloys.leeg.service.ProbeCaptureService
import com.steelsalloys.leeg.service.ProbeDspEngine
import com.steelsalloys.leeg.service.ProbeFrameBridge
import com.steelsalloys.leeg.service.ProbeJsBridge
import com.steelsalloys.leeg.service.ProbeServiceState
import java.io.ByteArrayInputStream
import java.util.Locale

/**
 * Primary launcher hosting the Vite web bundle inside a hardened WebView paired with a
 * compact native foreground-probe control bar (`Start`/`Stop`, live status/dBFS, and
 * opt-in loopback mirroring toggle). Attaches both `AndroidTts` and `AndroidProbe` JS bridges.
 */
class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var statusDot: View
    private lateinit var statusText: TextView
    private lateinit var loopbackButton: Button
    private lateinit var probeToggleButton: Button

    private lateinit var ttsController: TtsController
    private var ttsBridge: TtsBridge? = null
    private var probeJsBridge: ProbeJsBridge? = null

    private var isActivityResumed = false
    private var pendingStartAfterPermission = false

    private val probeListener: (ProbeBridgeSnapshot) -> Unit = { snap ->
        runOnUiThread {
            if (!isDestroyed) renderProbeBar(snap)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ProbeDspEngine.warmUp()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#050711"))
        }

        val header = buildNativeProbeBar()
        val divider = View(this).apply {
            setBackgroundColor(Color.parseColor("#1E293B"))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
        }

        webView = createHardenedWebView()
        webView.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f,
        )

        root.addView(header)
        root.addView(divider)
        root.addView(webView)

        root.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val safe = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
                )
                header.setPadding(
                    dp(12) + safe.left,
                    dp(8) + safe.top,
                    dp(12) + safe.right,
                    dp(8),
                )
                view.setPadding(0, 0, 0, safe.bottom)
            } else {
                @Suppress("DEPRECATION")
                header.setPadding(
                    dp(12) + insets.systemWindowInsetLeft,
                    dp(8) + insets.systemWindowInsetTop,
                    dp(12) + insets.systemWindowInsetRight,
                    dp(8),
                )
                @Suppress("DEPRECATION")
                view.setPadding(0, 0, 0, insets.systemWindowInsetBottom)
            }
            insets
        }

        setContentView(root)
        root.requestApplyInsets()

        // Initialize and attach offline native TTS bridge and read-only Probe bridge.
        ttsController = TtsController(applicationContext)
        ttsBridge = TtsBridge.attach(webView, ttsController)
        probeJsBridge = ProbeJsBridge.attach(webView)
        ProbeFrameBridge.addListener(probeListener)

        loadBundledViteApp()

        if (intent?.action == ACTION_OPEN_AND_READY_PROBE) {
            pendingStartAfterPermission = false
            renderProbeBar(ProbeFrameBridge.snapshot())
        }
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        renderProbeBar(ProbeFrameBridge.snapshot())

        if (pendingStartAfterPermission && hasRecordAudioPermission()) {
            pendingStartAfterPermission = false
            startProbeServiceFromForeground()
        }
    }

    override fun onPause() {
        isActivityResumed = false
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    override fun onDestroy() {
        ProbeFrameBridge.removeListener(probeListener)
        probeJsBridge?.detach()
        probeJsBridge = null
        ttsBridge?.detach()
        ttsBridge = null
        ttsController.shutdown()

        if (::webView.isInitialized) {
            webView.removeJavascriptInterface(TtsBridge.JS_INTERFACE_NAME)
            webView.removeJavascriptInterface(ProbeJsBridge.JS_INTERFACE_NAME)
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_PROBE_PERMISSIONS) return

        val micIndex = permissions.indexOf(Manifest.permission.RECORD_AUDIO)
        val micGranted = if (micIndex >= 0) {
            grantResults.getOrNull(micIndex) == PackageManager.PERMISSION_GRANTED
        } else {
            hasRecordAudioPermission()
        }

        if (micGranted) {
            if (isActivityResumed) {
                pendingStartAfterPermission = false
                startProbeServiceFromForeground()
            } else {
                // Defer until onResume so startForegroundService always runs while resumed
                pendingStartAfterPermission = true
            }
        } else {
            pendingStartAfterPermission = false
            ProbeFrameBridge.updateState(
                ProbeServiceState.ERROR,
                "Microphone permission denied — tap Start to retry",
                "RECORD_AUDIO_DENIED",
            )
        }
    }

    private fun buildNativeProbeBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#050711"))
            setPadding(dp(12), dp(8), dp(12), dp(8))
        }

        val topRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }

        statusDot = View(this).apply {
            background = circleDrawable("#64748B")
            layoutParams = LinearLayout.LayoutParams(dp(8), dp(8)).apply {
                marginEnd = dp(8)
            }
        }

        val titleView = TextView(this).apply {
            text = "L_EEG-R2 · ${BuildConfig.NET_PROFILE}"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(Color.parseColor("#E2E8F0"))
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        loopbackButton = Button(this).apply {
            isAllCaps = false
            text = "Loopback: Off"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            typeface = Typeface.MONOSPACE
            setPadding(dp(10), dp(4), dp(10), dp(4))
            minHeight = dp(30)
            minimumHeight = dp(30)
            setOnClickListener {
                val next = !ProbeFrameBridge.isLoopbackMirrorEnabled()
                ProbeFrameBridge.setLoopbackMirrorEnabled(next)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(32),
            ).apply {
                marginEnd = dp(6)
            }
        }

        probeToggleButton = Button(this).apply {
            isAllCaps = false
            text = "Start Probe"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            setPadding(dp(12), dp(4), dp(12), dp(4))
            minHeight = dp(30)
            minimumHeight = dp(30)
            setOnClickListener { onProbeToggleClicked() }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(32),
            )
        }

        topRow.addView(statusDot)
        topRow.addView(titleView)
        topRow.addView(loopbackButton)
        topRow.addView(probeToggleButton)

        statusText = TextView(this).apply {
            text = "Probe idle"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            setTextColor(Color.parseColor("#94A3B8"))
            typeface = Typeface.MONOSPACE
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                topMargin = dp(4)
            }
        }

        bar.addView(topRow)
        bar.addView(statusText)
        return bar
    }

    private fun onProbeToggleClicked() {
        val snap = ProbeFrameBridge.snapshot()
        if (snap.state == ProbeServiceState.CAPTURING || snap.state == ProbeServiceState.STARTING) {
            pendingStartAfterPermission = false
            ProbeCaptureService.stop(this)
            return
        }

        if (!isActivityResumed) {
            // Strictly enforce Android 11+ foreground start restriction
            ProbeFrameBridge.updateState(
                ProbeServiceState.ERROR,
                "Open the app to start microphone probing",
                "NOT_RESUMED",
            )
            return
        }

        if (!hasRecordAudioPermission()) {
            val needed = mutableListOf(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS)
            }
            requestPermissions(needed.toTypedArray(), REQ_PROBE_PERMISSIONS)
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS_ONLY)
        }
        startProbeServiceFromForeground()
    }

    private fun startProbeServiceFromForeground() {
        if (!isActivityResumed || !hasRecordAudioPermission()) {
            ProbeFrameBridge.updateState(
                ProbeServiceState.ERROR,
                "Foreground resume and microphone permission required",
                "START_BLOCKED",
            )
            return
        }
        try {
            ProbeCaptureService.startFromResumedActivity(this)
        } catch (err: Exception) {
            ProbeFrameBridge.updateState(
                ProbeServiceState.ERROR,
                "Failed to start probe service (${err.javaClass.simpleName})",
                err.message ?: "START_EXCEPTION",
            )
        }
    }

    private fun hasRecordAudioPermission(): Boolean =
        checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun renderProbeBar(snap: ProbeBridgeSnapshot) {
        val active = snap.state == ProbeServiceState.CAPTURING
        val busy = snap.state == ProbeServiceState.STARTING || snap.state == ProbeServiceState.STOPPING
        val isError = snap.state == ProbeServiceState.ERROR

        val dotHex = when {
            active -> "#00FF9D"
            busy -> "#FFAA00"
            isError -> "#FF0055"
            else -> "#64748B"
        }
        statusDot.background = circleDrawable(dotHex)

        probeToggleButton.isEnabled = !busy
        probeToggleButton.text = when {
            active -> "Stop"
            busy -> "…"
            else -> "Start Probe"
        }
        probeToggleButton.setTextColor(Color.parseColor(if (active) "#FF0055" else "#050711"))
        probeToggleButton.background = roundedRectDrawable(
            fillHex = if (active) "#1E0A14" else "#00FF9D",
            strokeHex = if (active) "#FF0055" else "#00FF9D",
        )

        val mirrorOn = snap.loopbackMirrorEnabled
        loopbackButton.text = if (mirrorOn) "Loopback: On" else "Loopback: Off"
        loopbackButton.setTextColor(Color.parseColor(if (mirrorOn) "#FDE68A" else "#94A3B8"))
        loopbackButton.background = roundedRectDrawable(
            fillHex = if (mirrorOn) "#2A1F0A" else "#0C1322",
            strokeHex = if (mirrorOn) "#FFAA00" else "#334155",
        )

        val line = if (active && snap.lastFrame != null) {
            val f = snap.lastFrame
            String.format(
                Locale.US,
                "LIVE · %.1f dBFS · peak %.0f Hz · %d frames",
                f.rmsDb,
                f.dominantHz,
                snap.frameCount,
            )
        } else {
            snap.statusMessage
        }
        statusText.text = line
        statusText.setTextColor(
            Color.parseColor(
                when {
                    active -> "#67E8F9"
                    isError -> "#FDA4AF"
                    else -> "#94A3B8"
                },
            ),
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createHardenedWebView(): WebView {
        return WebView(this).apply {
            setBackgroundColor(Color.parseColor("#050711"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = false
                allowFileAccess = false
                allowContentAccess = false
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                setSupportZoom(false)
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val uri = request.url
                    if (!APP_ASSET_HOST.equals(uri.host, ignoreCase = true)) {
                        return null
                    }
                    return serveBundledAsset(uri)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val host = request.url.host
                    // Confine WebView strictly to the bundled local Vite app origin.
                    return !APP_ASSET_HOST.equals(host, ignoreCase = true)
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    val originHost = request.origin?.host
                    val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    // Grant microphone access ONLY while the foreground probe service is actively running
                    // and the request originates from the bundled local app origin.
                    if (wantsAudio &&
                        APP_ASSET_HOST.equals(originHost, ignoreCase = true) &&
                        ProbeFrameBridge.isRunning()
                    ) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        request.deny()
                    }
                }
            }
        }
    }

    private fun serveBundledAsset(uri: Uri): WebResourceResponse? {
        val rawPath = uri.path?.trimStart('/').orEmpty().ifEmpty { "index.html" }
        // Guard against path traversal outside assets/dist
        val segments = rawPath.split('/').filter { it.isNotEmpty() }
        if (segments.any { it == "." || it == ".." }) {
            return WebResourceResponse(
                "text/plain",
                "utf-8",
                403,
                "Forbidden",
                emptyMap(),
                ByteArrayInputStream("Forbidden".toByteArray(Charsets.UTF_8)),
            )
        }
        val normalized = segments.joinToString("/")
        val assetPath = "$ASSET_DIST_DIR/$normalized"
        return try {
            val stream = assets.open(assetPath)
            WebResourceResponse(resolveMimeType(normalized), "utf-8", stream)
        } catch (_: Exception) {
            if (!normalized.contains('.')) {
                try {
                    val indexStream = assets.open("$ASSET_DIST_DIR/index.html")
                    WebResourceResponse("text/html", "utf-8", indexStream)
                } catch (_: Exception) {
                    null
                }
            } else {
                WebResourceResponse(
                    "text/plain",
                    "utf-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream("Asset not found".toByteArray(Charsets.UTF_8)),
                )
            }
        }
    }

    private fun loadBundledViteApp() {
        val hasBundle = try {
            assets.open("$ASSET_DIST_DIR/index.html").use { true }
        } catch (_: Exception) {
            false
        }

        if (hasBundle) {
            webView.loadUrl(APP_ENTRY_URL)
        } else {
            val fallbackHtml = """
                <!doctype html>
                <html>
                  <body style="margin:0;padding:24px;background:#050711;color:#E2E8F0;font-family:monospace">
                    <h2 style="color:#67E8F9;margin-top:0">L_EEG-R2 Web Bundle Missing</h2>
                    <p style="color:#94A3B8;line-height:1.5">
                      Native background sound probing is ready above.<br/>
                      Build the UI bundle with <code>VITE_BASE_PATH=./ npm run build:android-assets</code>
                      to populate <code>app/src/main/assets/dist</code>.
                    </p>
                  </body>
                </html>
            """.trimIndent()
            webView.loadDataWithBaseURL(APP_ENTRY_URL, fallbackHtml, "text/html", "utf-8", null)
        }
    }

    private fun resolveMimeType(path: String): String {
        val lower = path.lowercase(Locale.US)
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(lower.substringAfterLast('.', ""))
                ?: "application/octet-stream"
        }
    }

    private fun circleDrawable(hexColor: String): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.parseColor(hexColor))
    }

    private fun roundedRectDrawable(fillHex: String, strokeHex: String): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(8).toFloat()
            setColor(Color.parseColor(fillHex))
            setStroke(dp(1), Color.parseColor(strokeHex))
        }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    companion object {
        const val ACTION_OPEN_AND_READY_PROBE = "com.steelsalloys.leeg.action.OPEN_AND_READY_PROBE"
        private const val ASSET_DIST_DIR = "dist"
        private const val APP_ASSET_HOST = "appassets.androidplatform.net"
        private const val APP_ENTRY_URL = "https://$APP_ASSET_HOST/index.html"
        private const val REQ_PROBE_PERMISSIONS = 4201
        private const val REQ_NOTIFICATIONS_ONLY = 4202
    }
}
