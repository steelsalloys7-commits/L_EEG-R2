package com.steelsalloys.leeg

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import com.steelsalloys.leeg.assistant.ApprovalRequest
import com.steelsalloys.leeg.assistant.ApprovalStatus
import com.steelsalloys.leeg.assistant.AssistantSession
import com.steelsalloys.leeg.assistant.DeviceAdjustmentOverrides
import com.steelsalloys.leeg.assistant.DeviceCapabilityProfile
import com.steelsalloys.leeg.assistant.IntentSource
import com.steelsalloys.leeg.assistant.TtsController
import com.steelsalloys.leeg.service.EegBands
import com.steelsalloys.leeg.service.PressureBandChecks
import com.steelsalloys.leeg.service.PressureHintResult
import com.steelsalloys.leeg.service.ProbeBridgeSnapshot
import com.steelsalloys.leeg.service.ProbeCaptureService
import com.steelsalloys.leeg.service.ProbeFrameBridge
import com.steelsalloys.leeg.service.ProbeServiceState
import com.steelsalloys.leeg.service.ShieldDualSecurityInput
import com.steelsalloys.leeg.service.ShieldLowstackPolicy
import com.steelsalloys.leeg.service.TripartiteGateInput
import com.steelsalloys.leeg.ui.SevenBandMeterView
import com.steelsalloys.leeg.ui.SpectrumCanvasView
import com.steelsalloys.leeg.ui.WaveformCanvasView
import java.util.Locale

/**
 * Pure native Android GUI for L_EEG-R2 (zero WebView / zero WebUI dependency).
 * Hosts four native tabs backed directly by Android resources and Kotlin services:
 *  - Probe: live 128-pt waveform, 64-bin log spectrum, and DSP metrics
 *  - Bands: live 7-band FFT meter + deterministic EEG PressureBandChecks
 *  - Shield: Tripartite Authority Gate (Ω > Δ > ◈) & ShieldLowstackPolicy evaluator
 *  - Assist: offline AssistantSession router + native TtsController + Approval Gate
 */
class MainActivity : Activity() {
    private lateinit var rootContainer: LinearLayout
    private lateinit var headerBar: LinearLayout
    private lateinit var statusDot: View
    private lateinit var titleView: TextView
    private lateinit var statusText: TextView
    private lateinit var loopbackButton: Button
    private lateinit var probeToggleButton: Button

    // Tab panels
    private lateinit var panelProbe: LinearLayout
    private lateinit var panelBands: LinearLayout
    private lateinit var panelShield: LinearLayout
    private lateinit var panelAssist: LinearLayout
    private lateinit var tabProbeBtn: Button
    private lateinit var tabBandsBtn: Button
    private lateinit var tabShieldBtn: Button
    private lateinit var tabAssistBtn: Button

    // Probe telemetry views
    private lateinit var waveformView: WaveformCanvasView
    private lateinit var spectrumView: SpectrumCanvasView
    private lateinit var sevenBandView: SevenBandMeterView
    private lateinit var metricRmsValue: TextView
    private lateinit var metricPeakValue: TextView
    private lateinit var metricDominantValue: TextView
    private lateinit var metricCentroidValue: TextView
    private lateinit var metricFooterText: TextView

    // Bands / Pressure views
    private lateinit var pressureHintInput: EditText
    private lateinit var pressureOutputText: TextView

    // Shield views
    private lateinit var shieldProfileSummary: TextView
    private lateinit var chkOmega: CheckBox
    private lateinit var chkDelta: CheckBox
    private lateinit var chkDiamond: CheckBox
    private lateinit var chkHuman: CheckBox
    private lateinit var chkStaticVeto: CheckBox
    private lateinit var shieldOutputText: TextView

    // Assist views
    private lateinit var assistTtsToggleBtn: Button
    private lateinit var assistTtsStatusText: TextView
    private lateinit var assistInput: EditText
    private lateinit var assistApprovalBox: LinearLayout
    private lateinit var assistApprovalText: TextView
    private lateinit var assistLogText: TextView

    private lateinit var ttsController: TtsController
    private lateinit var assistantSession: AssistantSession
    private var pendingApproval: ApprovalRequest? = null
    private var ttsSpeakEnabled: Boolean = true

    private var isActivityResumed = false
    private var pendingStartAfterPermission = false

    private val probeListener: (ProbeBridgeSnapshot) -> Unit = { snap ->
        runOnUiThread {
            if (!isDestroyed) renderProbeSnapshot(snap)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        bindViews()
        applyWindowInsets()
        initNativeServices()
        bindControls()

        ProbeFrameBridge.addListener(probeListener)

        if (intent?.action == Intent.ACTION_ASSIST) {
            selectTab(TAB_ASSIST)
        } else {
            selectTab(TAB_PROBE)
        }

        if (intent?.action == ACTION_OPEN_AND_READY_PROBE) {
            pendingStartAfterPermission = false
            renderProbeSnapshot(ProbeFrameBridge.snapshot())
        }
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        renderProbeSnapshot(ProbeFrameBridge.snapshot())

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
        if (intent.action == Intent.ACTION_ASSIST) {
            selectTab(TAB_ASSIST)
        }
    }

    override fun onDestroy() {
        ProbeFrameBridge.removeListener(probeListener)
        if (::ttsController.isInitialized) {
            ttsController.setStatusListener(null)
            ttsController.shutdown()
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

    private fun bindViews() {
        rootContainer = findViewById(R.id.rootContainer)
        headerBar = findViewById(R.id.headerBar)
        statusDot = findViewById(R.id.statusDot)
        titleView = findViewById(R.id.titleView)
        statusText = findViewById(R.id.statusText)
        loopbackButton = findViewById(R.id.loopbackButton)
        probeToggleButton = findViewById(R.id.probeToggleButton)

        panelProbe = findViewById(R.id.panelProbe)
        panelBands = findViewById(R.id.panelBands)
        panelShield = findViewById(R.id.panelShield)
        panelAssist = findViewById(R.id.panelAssist)
        tabProbeBtn = findViewById(R.id.tabProbeBtn)
        tabBandsBtn = findViewById(R.id.tabBandsBtn)
        tabShieldBtn = findViewById(R.id.tabShieldBtn)
        tabAssistBtn = findViewById(R.id.tabAssistBtn)

        waveformView = findViewById(R.id.waveformView)
        spectrumView = findViewById(R.id.spectrumView)
        sevenBandView = findViewById(R.id.sevenBandView)
        metricRmsValue = findViewById(R.id.metricRmsValue)
        metricPeakValue = findViewById(R.id.metricPeakValue)
        metricDominantValue = findViewById(R.id.metricDominantValue)
        metricCentroidValue = findViewById(R.id.metricCentroidValue)
        metricFooterText = findViewById(R.id.metricFooterText)

        pressureHintInput = findViewById(R.id.pressureHintInput)
        pressureOutputText = findViewById(R.id.pressureOutputText)

        shieldProfileSummary = findViewById(R.id.shieldProfileSummary)
        chkOmega = findViewById(R.id.chkOmega)
        chkDelta = findViewById(R.id.chkDelta)
        chkDiamond = findViewById(R.id.chkDiamond)
        chkHuman = findViewById(R.id.chkHuman)
        chkStaticVeto = findViewById(R.id.chkStaticVeto)
        shieldOutputText = findViewById(R.id.shieldOutputText)

        assistTtsToggleBtn = findViewById(R.id.assistTtsToggleBtn)
        assistTtsStatusText = findViewById(R.id.assistTtsStatusText)
        assistInput = findViewById(R.id.assistInput)
        assistApprovalBox = findViewById(R.id.assistApprovalBox)
        assistApprovalText = findViewById(R.id.assistApprovalText)
        assistLogText = findViewById(R.id.assistLogText)

        titleView.text = "L_EEG-R2 · ${BuildConfig.NET_PROFILE}"
        shieldProfileSummary.text =
            "PROFILE=${BuildConfig.NET_PROFILE} · EGRESS=${BuildConfig.ALLOW_ONLINE_EGRESS} · ODM=${BuildConfig.ODM_BASE_URL}"
    }

    private fun applyWindowInsets() {
        rootContainer.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val safe = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
                )
                headerBar.setPadding(
                    dp(12) + safe.left,
                    dp(8) + safe.top,
                    dp(12) + safe.right,
                    dp(8),
                )
                view.setPadding(0, 0, 0, safe.bottom)
            } else {
                @Suppress("DEPRECATION")
                headerBar.setPadding(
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
        rootContainer.requestApplyInsets()
    }

    private fun initNativeServices() {
        ttsController = TtsController(applicationContext)
        ttsController.setStatusListener { snap ->
            runOnUiThread {
                if (!isDestroyed) {
                    assistTtsStatusText.text =
                        "TTS [${snap.state.wireValue}] · ${snap.languageTag} · ${snap.message}"
                }
            }
        }
        val initialTts = ttsController.getStatus()
        assistTtsStatusText.text =
            "TTS [${initialTts.state.wireValue}] · ${initialTts.languageTag} · ${initialTts.message}"

        val profile = DeviceCapabilityProfile(
            deviceSignature = "${Build.MANUFACTURER}:${Build.MODEL}:API${Build.VERSION.SDK_INT}",
            platformLabel = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
            sdkApiLevel = Build.VERSION.SDK_INT,
            speechSttAvailable = false,
            ttsAvailable = true,
            roleAssistantEligible = true,
            offlineOnly = !BuildConfig.ALLOW_ONLINE_EGRESS,
        )
        val overrides = DeviceAdjustmentOverrides(
            deviceLabel = Build.MODEL ?: "Android",
            forceTextOnly = false,
            ttsEnabled = true,
            ttsRate = 1.0f,
        )
        assistantSession = AssistantSession(profile = profile, overrides = overrides)
    }

    private fun bindControls() {
        loopbackButton.setOnClickListener {
            val next = !ProbeFrameBridge.isLoopbackMirrorEnabled()
            ProbeFrameBridge.setLoopbackMirrorEnabled(next)
        }
        probeToggleButton.setOnClickListener { onProbeToggleClicked() }

        tabProbeBtn.setOnClickListener { selectTab(TAB_PROBE) }
        tabBandsBtn.setOnClickListener { selectTab(TAB_BANDS) }
        tabShieldBtn.setOnClickListener { selectTab(TAB_SHIELD) }
        tabAssistBtn.setOnClickListener { selectTab(TAB_ASSIST) }

        findViewById<Button>(R.id.pressureCheckBtn).setOnClickListener {
            val raw = pressureHintInput.text?.toString().orEmpty().ifBlank { PressureBandChecks.DEFAULT_HINT_SYMBOL }
            val result = PressureBandChecks.lookupPressureHint(raw)
            pressureOutputText.text = when (result) {
                is PressureHintResult.Found -> "HINT [${result.symbol}]: ${result.hint}"
                is PressureHintResult.NotFound ->
                    "No symbolic hint for \"${result.symbol}\". Try \"${PressureBandChecks.DEFAULT_HINT_SYMBOL}\" or \"${PressureBandChecks.RETRO_HUNT_SYMBOL}\"."
            }
        }

        findViewById<Button>(R.id.pressureClampBtn).setOnClickListener {
            val frame = ProbeFrameBridge.snapshot().lastFrame
            val sampleBands = if (frame != null && frame.bands.size >= 5) {
                EegBands(
                    delta = frame.bands[0].value,
                    theta = frame.bands[1].value,
                    alpha = frame.bands[2].value,
                    beta = frame.bands[3].value,
                    gamma = frame.bands[4].value,
                )
            } else {
                EegBands(delta = 0.01, theta = 0.42, alpha = 0.78, beta = 1.25, gamma = 0.35)
            }
            val checked = PressureBandChecks.checkEegBands(sampleBands)
            val mag = PressureBandChecks.checkMagPressure(value = 3.4, enforceRange = true)
            val v = checked.value
            pressureOutputText.text = String.format(
                Locale.US,
                "CLAMPED EEG: δ=%.3f θ=%.3f α=%.3f β=%.3f γ=%.3f\nCORRECTIONS=%d · MAG_PRESSURE=%.2f (max %.1f)",
                v.delta,
                v.theta,
                v.alpha,
                v.beta,
                v.gamma,
                checked.corrections.size,
                mag.value,
                PressureBandChecks.MAX_MAG_PRESSURE,
            )
        }

        findViewById<Button>(R.id.shieldEvalBtn).setOnClickListener {
            val verdict = ShieldLowstackPolicy.evaluateDualSecured(
                ShieldDualSecurityInput(
                    localPath = "/data/user/0/${BuildConfig.APPLICATION_ID}/files/state.db",
                    onlineUrl = if (BuildConfig.ALLOW_ONLINE_EGRESS) "https://api.github.com" else null,
                    allowOnlineEgress = BuildConfig.ALLOW_ONLINE_EGRESS,
                    intentExtrasKeys = emptyList(),
                    gateInput = TripartiteGateInput(
                        moralStandardValid = chkOmega.isChecked,
                        semanticIntegrityValid = chkDelta.isChecked,
                        institutionalAuditValid = chkDiamond.isChecked,
                        humanCheckApproved = chkHuman.isChecked,
                        staticVetoActive = chkStaticVeto.isChecked,
                    ),
                ),
            )
            shieldOutputText.text =
                "${if (verdict.dualSecured) "PASS" else "BLOCKED"} · ${verdict.gateResult.action}\n" +
                    "${verdict.summary}\n" +
                    "Reason: ${verdict.gateResult.reason}"
            shieldOutputText.setTextColor(
                Color.parseColor(if (verdict.dualSecured) "#00FF9D" else "#FDA4AF"),
            )
        }

        assistTtsToggleBtn.setOnClickListener {
            ttsSpeakEnabled = !ttsSpeakEnabled
            assistTtsToggleBtn.text = getString(if (ttsSpeakEnabled) R.string.assist_tts_on else R.string.assist_tts_off)
            if (!ttsSpeakEnabled) ttsController.stop()
        }

        findViewById<Button>(R.id.assistSendBtn).setOnClickListener {
            val text = assistInput.text?.toString()?.trim().orEmpty()
            if (text.isNotEmpty()) {
                submitAssistantPrompt(text)
                assistInput.setText("")
            }
        }
        findViewById<Button>(R.id.assistQuickStatusBtn).setOnClickListener { submitAssistantPrompt("status") }
        findViewById<Button>(R.id.assistQuickHelpBtn).setOnClickListener { submitAssistantPrompt("help") }
        findViewById<Button>(R.id.assistQuickSettingsBtn).setOnClickListener { submitAssistantPrompt("open settings") }

        findViewById<Button>(R.id.assistApproveBtn).setOnClickListener { resolvePendingApproval(true) }
        findViewById<Button>(R.id.assistDenyBtn).setOnClickListener { resolvePendingApproval(false) }
    }

    private fun submitAssistantPrompt(prompt: String) {
        val result = assistantSession.submit(prompt, source = IntentSource.TEXT)
        val pending = result.approval
        if (pending != null && pending.status == ApprovalStatus.PENDING) {
            pendingApproval = pending
            assistApprovalText.text = "APPROVAL REQUIRED: ${pending.intent.label}\n${pending.reason}"
            assistApprovalBox.visibility = View.VISIBLE
        } else {
            pendingApproval = null
            assistApprovalBox.visibility = View.GONE
        }

        assistLogText.text =
            "> $prompt\n" +
                "[${result.node.code}:${result.intent.capabilityId}] ${result.reply}\n" +
                "Trace: ${result.trace.joinToString(" → ")}"

        if (ttsSpeakEnabled) {
            ttsController.speak(result.reply, rate = 1.0f, voiceName = null)
        }
    }

    private fun resolvePendingApproval(approved: Boolean) {
        val req = pendingApproval ?: return
        pendingApproval = null
        assistApprovalBox.visibility = View.GONE
        val result = assistantSession.decide(req, approved = approved)
        assistLogText.text =
            "[${result.node.code}:${result.intent.capabilityId}] ${result.reply}\n" +
                "Trace: ${result.trace.joinToString(" → ")}"
        if (ttsSpeakEnabled) {
            ttsController.speak(result.reply, rate = 1.0f, voiceName = null)
        }
    }

    private fun selectTab(tabIndex: Int) {
        panelProbe.visibility = if (tabIndex == TAB_PROBE) View.VISIBLE else View.GONE
        panelBands.visibility = if (tabIndex == TAB_BANDS) View.VISIBLE else View.GONE
        panelShield.visibility = if (tabIndex == TAB_SHIELD) View.VISIBLE else View.GONE
        panelAssist.visibility = if (tabIndex == TAB_ASSIST) View.VISIBLE else View.GONE

        val activeColor = Color.parseColor("#00FF9D")
        val idleColor = Color.parseColor("#94A3B8")
        tabProbeBtn.setTextColor(if (tabIndex == TAB_PROBE) activeColor else idleColor)
        tabBandsBtn.setTextColor(if (tabIndex == TAB_BANDS) activeColor else idleColor)
        tabShieldBtn.setTextColor(if (tabIndex == TAB_SHIELD) activeColor else idleColor)
        tabAssistBtn.setTextColor(if (tabIndex == TAB_ASSIST) activeColor else idleColor)
    }

    private fun onProbeToggleClicked() {
        val snap = ProbeFrameBridge.snapshot()
        if (snap.state == ProbeServiceState.CAPTURING || snap.state == ProbeServiceState.STARTING) {
            pendingStartAfterPermission = false
            ProbeCaptureService.stop(this)
            return
        }

        if (!isActivityResumed) {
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

    private fun renderProbeSnapshot(snap: ProbeBridgeSnapshot) {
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
        probeToggleButton.text = getString(
            when {
                active -> R.string.probe_stop
                busy -> R.string.probe_busy
                else -> R.string.probe_start
            },
        )
        probeToggleButton.setTextColor(Color.parseColor(if (active) "#FF0055" else "#050711"))
        probeToggleButton.setBackgroundResource(if (active) R.drawable.bg_btn_danger else R.drawable.bg_btn_primary)

        val mirrorOn = snap.loopbackMirrorEnabled
        loopbackButton.text = getString(if (mirrorOn) R.string.loopback_on else R.string.loopback_off)
        loopbackButton.setTextColor(Color.parseColor(if (mirrorOn) "#FDE68A" else "#94A3B8"))

        val frame = snap.lastFrame
        if (active && frame != null) {
            statusText.text = String.format(
                Locale.US,
                "LIVE · %.1f dBFS · peak %.0f Hz · %d frames",
                frame.rmsDb,
                frame.dominantHz,
                snap.frameCount,
            )
            waveformView.updateFrame(frame.waveform, frame.clipping)
            spectrumView.updateSpectrum(frame.spectrum)
            sevenBandView.updateBands(frame.bands)

            metricRmsValue.text = String.format(Locale.US, "%.1f dB", frame.rmsDb)
            metricPeakValue.text = String.format(Locale.US, "%.1f dB", frame.peakDb)
            metricDominantValue.text = String.format(Locale.US, "%.0f Hz", frame.dominantHz)
            metricCentroidValue.text = String.format(Locale.US, "%.0f Hz", frame.centroidHz)
            metricFooterText.text = String.format(
                Locale.US,
                "ZCR: %.1f%% · CLIP: %s · %d Hz / %d FFT",
                frame.zcrPct,
                if (frame.clipping) "ALERT" else "OK",
                frame.sampleRate,
                frame.fftSize,
            )
            metricFooterText.setTextColor(
                Color.parseColor(if (frame.clipping) "#FF0055" else "#94A3B8"),
            )
        } else {
            statusText.text = snap.statusMessage
            if (!active) {
                waveformView.clear()
                spectrumView.clear()
                sevenBandView.clear()
            }
        }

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

    private fun circleDrawable(hexColor: String): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.parseColor(hexColor))
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    companion object {
        const val ACTION_OPEN_AND_READY_PROBE = "com.steelsalloys.leeg.action.OPEN_AND_READY_PROBE"
        private const val TAB_PROBE = 0
        private const val TAB_BANDS = 1
        private const val TAB_SHIELD = 2
        private const val TAB_ASSIST = 3
        private const val REQ_PROBE_PERMISSIONS = 4201
        private const val REQ_NOTIFICATIONS_ONLY = 4202
    }
}
