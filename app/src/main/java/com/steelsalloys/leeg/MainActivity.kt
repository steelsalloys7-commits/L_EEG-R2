package com.steelsalloys.leeg

import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.speech.SpeechRecognizer
import android.util.TypedValue
import android.view.WindowInsets
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.steelsalloys.leeg.assistant.AssistantSession
import com.steelsalloys.leeg.assistant.CapabilityAvailability
import com.steelsalloys.leeg.assistant.CapabilityRegistry
import com.steelsalloys.leeg.assistant.DeviceAdjustmentOverrides
import com.steelsalloys.leeg.assistant.DeviceCapabilityProfile
import com.steelsalloys.leeg.assistant.IntentSource
import com.steelsalloys.leeg.service.NetworkPolicy
import com.steelsalloys.leeg.service.OdmLoopbackClient
import com.steelsalloys.leeg.service.TripartiteAuthorityGate
import com.steelsalloys.leeg.service.TripartiteGateInput

/**
 * Foundation launcher activity reporting live P0-P1 security state plus the cross-compatible
 * ACTION_ASSIST device profile, CapabilityRegistry resolution, and ApprovalGate readiness.
 */
class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val invokedViaAssist = intent?.action == Intent.ACTION_ASSIST
        val roleEligible = try {
            val roleManager = getSystemService(RoleManager::class.java)
            roleManager?.isRoleAvailable(RoleManager.ROLE_ASSISTANT) == true
        } catch (_: Throwable) {
            false
        }
        val sttAvailable = try {
            SpeechRecognizer.isRecognitionAvailable(this)
        } catch (_: Throwable) {
            false
        }

        val deviceProfile = DeviceCapabilityProfile(
            deviceSignature = "${Build.MANUFACTURER}-${Build.MODEL}-api${Build.VERSION.SDK_INT}",
            platformLabel = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
            sdkApiLevel = Build.VERSION.SDK_INT,
            speechSttAvailable = sttAvailable,
            ttsAvailable = true,
            roleAssistantEligible = roleEligible,
            offlineOnly = !BuildConfig.ALLOW_ONLINE_EGRESS,
        )
        val overrides = DeviceAdjustmentOverrides(
            deviceLabel = "${Build.MODEL} Local",
            forceTextOnly = !sttAvailable,
            ttsEnabled = true,
        )
        val registry = CapabilityRegistry.resolve(deviceProfile, overrides)
        val readyCount = registry.count { it.availability == CapabilityAvailability.READY }
        val assistantProbe = AssistantSession(deviceProfile, overrides).submit("device profile", IntentSource.MENU_AI)

        val gateSample = TripartiteAuthorityGate.evaluate(
            TripartiteGateInput(
                moralStandardValid = true,
                semanticIntegrityValid = true,
                institutionalAuditValid = true,
                humanCheckApproved = false,
            ),
        )
        val loopbackAllowed = NetworkPolicy.isLoopbackOdmUrlAllowed(BuildConfig.ODM_BASE_URL)
        val healthEndpoint = OdmLoopbackClient(BuildConfig.ODM_BASE_URL).resolveHealthUrl() ?: "REJECTED"

        val pad = dp(20)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#050711"))
            setPadding(pad, pad, pad, pad)
        }

        root.addView(makeText("L_EEG-R2 Native Foundation", 20f, "#67E8F9", Typeface.DEFAULT_BOLD))
        root.addView(makeText("Cross-Compatible Assistant & Security Module · API 29–36", 12f, "#94A3B8", Typeface.MONOSPACE, topMargin = 6))

        val details = buildString {
            appendLine("Package: $packageName")
            appendLine("Version: ${BuildConfig.VERSION_NAME} (SDK ${Build.VERSION.SDK_INT})")
            appendLine("Flavor Profile: ${BuildConfig.NET_PROFILE}")
            appendLine("Invocation: ${if (invokedViaAssist) "ACTION_ASSIST" else "LAUNCHER"}")
            appendLine("ROLE_ASSISTANT Eligible: $roleEligible")
            appendLine("Speech STT Available: $sttAvailable (text fallback ready)")
            appendLine("Capability Registry: $readyCount/${registry.size} READY")
            appendLine("Assistant Probe: ${assistantProbe.replyText}")
            appendLine("Loopback Guard: ${if (loopbackAllowed) "PASS" else "FAIL"} ($healthEndpoint)")
            appendLine("Consent Gate Probe: ${gateSample.action} — ${gateSample.reason}")
            appendLine()
            appendLine("Still deferred beyond this foundation:")
            appendLine("• Full Compose VoiceInteractionService overlay UI")
            appendLine("• Room/Keystore encrypted vault & physical BLE/IMU drivers")
        }

        root.addView(makeText(details.trimEnd(), 12f, "#E2E8F0", Typeface.MONOSPACE, topMargin = 20))

        val scrollView = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(Color.parseColor("#050711"))
            setOnApplyWindowInsetsListener { _, insets ->
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    val safe = insets.getInsets(
                        WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
                    )
                    root.setPadding(
                        pad + safe.left,
                        pad + safe.top,
                        pad + safe.right,
                        pad + safe.bottom,
                    )
                } else {
                    @Suppress("DEPRECATION")
                    root.setPadding(
                        pad + insets.systemWindowInsetLeft,
                        pad + insets.systemWindowInsetTop,
                        pad + insets.systemWindowInsetRight,
                        pad + insets.systemWindowInsetBottom,
                    )
                }
                insets
            }
            addView(root)
        }
        setContentView(scrollView)
        scrollView.requestApplyInsets()
    }

    private fun makeText(
        value: String,
        sizeSp: Float,
        hexColor: String,
        typeface: Typeface,
        topMargin: Int = 0,
    ): TextView = TextView(this).apply {
        text = value
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        setTextColor(Color.parseColor(hexColor))
        setTypeface(typeface)
        setLineSpacing(dp(3).toFloat(), 1.15f)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply {
            this.topMargin = dp(topMargin)
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
}
