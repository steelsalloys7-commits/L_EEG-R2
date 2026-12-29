package com.steelsalloys.leeg

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.steelsalloys.leeg.service.NetworkPolicy
import com.steelsalloys.leeg.service.OdmLoopbackClient
import com.steelsalloys.leeg.service.TripartiteAuthorityGate
import com.steelsalloys.leeg.service.TripartiteGateInput

/**
 * Minimal P0-P1 launcher activity reporting real foundation readiness without claiming
 * deferred P2-P4 Compose Assistant, ROLE_ASSISTANT, VoiceInteractionService, or hardware features.
 */
class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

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
            setPadding(pad, dp(40), pad, pad)
        }

        root.addView(makeText("L_EEG-R2 Native Foundation", 20f, "#67E8F9", Typeface.DEFAULT_BOLD))
        root.addView(makeText("P0–P1 Security & Loopback Module · API 29–36", 12f, "#94A3B8", Typeface.MONOSPACE, topMargin = 6))

        val details = buildString {
            appendLine("Package: $packageName")
            appendLine("Version: ${BuildConfig.VERSION_NAME} (SDK ${Build.VERSION.SDK_INT})")
            appendLine("Flavor Profile: ${BuildConfig.NET_PROFILE}")
            appendLine("Online Egress: ${BuildConfig.ALLOW_ONLINE_EGRESS}")
            appendLine("Loopback Guard: ${if (loopbackAllowed) "PASS" else "FAIL"} ($healthEndpoint)")
            appendLine("Consent Gate Probe: ${gateSample.action} — ${gateSample.reason}")
            appendLine()
            appendLine("Deferred layers (not implemented in P0–P1):")
            appendLine("• P2 Compose Assistant UI & ROLE_ASSISTANT")
            appendLine("• P3 VoiceInteractionService & offline speech/TTS")
            appendLine("• P4 User-approved Android device action adapters")
            appendLine("• Room/Keystore encrypted vault & physical BLE/IMU stream")
        }

        root.addView(makeText(details.trimEnd(), 12f, "#E2E8F0", Typeface.MONOSPACE, topMargin = 20))

        setContentView(ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#050711"))
            addView(root)
        })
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
