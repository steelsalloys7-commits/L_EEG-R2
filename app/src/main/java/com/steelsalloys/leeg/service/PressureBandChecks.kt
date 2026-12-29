package com.steelsalloys.leeg.service

import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

data class EegBands(
    val delta: Double,
    val theta: Double,
    val alpha: Double,
    val beta: Double,
    val gamma: Double,
)

data class PressureBandCorrection(
    val band: String,
    val requested: Double,
    val corrected: Double,
)

data class PressureCheckResult<T>(
    val value: T,
    val corrections: List<PressureBandCorrection>,
)

sealed class PressureHintResult {
    data class Found(val symbol: String, val hint: String) : PressureHintResult()
    data class NotFound(val symbol: String) : PressureHintResult()
}

/**
 * Deterministic numeric clamping for EEG bands and magnetic pressure plus symbolic hint lookup.
 */
object PressureBandChecks {
    const val MIN_BAND = 0.05
    const val MAX_BAND = 1.0
    const val MAX_MAG_PRESSURE = 3.0

    const val DEFAULT_HINT_SYMBOL = "1++"
    const val DEFAULT_HINT_TEXT = "Symbolic pressure label only; no numeric threshold or automatic pressure change."
    const val RETRO_HUNT_SYMBOL = "Retro 7 Hunt"
    const val RETRO_HUNT_TEXT = "A7:;retro axiom"

    private val HINTS = mapOf(
        DEFAULT_HINT_SYMBOL to DEFAULT_HINT_TEXT,
        RETRO_HUNT_SYMBOL to RETRO_HUNT_TEXT,
    )

    private fun clamp(name: String, requested: Double, minimum: Double, maximum: Double): Pair<Double, PressureBandCorrection?> {
        val bounded = if (requested.isFinite()) min(maximum, max(minimum, requested)) else minimum
        val rounded = round(bounded * 1000.0) / 1000.0
        val correction = if (rounded != requested) {
            PressureBandCorrection(band = name, requested = requested, corrected = rounded)
        } else {
            null
        }
        return rounded to correction
    }

    fun checkEegBands(bands: EegBands): PressureCheckResult<EegBands> {
        val corrections = mutableListOf<PressureBandCorrection>()
        val (d, cd) = clamp("delta", bands.delta, MIN_BAND, MAX_BAND)
        val (t, ct) = clamp("theta", bands.theta, MIN_BAND, MAX_BAND)
        val (a, ca) = clamp("alpha", bands.alpha, MIN_BAND, MAX_BAND)
        val (b, cb) = clamp("beta", bands.beta, MIN_BAND, MAX_BAND)
        val (g, cg) = clamp("gamma", bands.gamma, MIN_BAND, MAX_BAND)
        listOfNotNull(cd, ct, ca, cb, cg).forEach { corrections.add(it) }
        return PressureCheckResult(
            value = EegBands(delta = d, theta = t, alpha = a, beta = b, gamma = g),
            corrections = corrections,
        )
    }

    fun checkMagPressure(value: Double, enforceRange: Boolean): PressureCheckResult<Double> {
        if (!enforceRange) return PressureCheckResult(value = value, corrections = emptyList())
        val (fixed, corr) = clamp("magPressure", value, 0.0, MAX_MAG_PRESSURE)
        return PressureCheckResult(value = fixed, corrections = listOfNotNull(corr))
    }

    fun lookupPressureHint(rawInput: String): PressureHintResult {
        val symbol = rawInput.trim()
        val hint = HINTS[symbol]
        return if (hint != null) {
            PressureHintResult.Found(symbol = symbol, hint = hint)
        } else {
            PressureHintResult.NotFound(symbol = symbol)
        }
    }
}
