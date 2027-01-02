package com.steelsalloys.leeg.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View
import com.steelsalloys.leeg.service.ProbeBandMetric
import com.steelsalloys.leeg.service.ProbeDspAnalyzer
import java.util.Locale

/**
 * Zero-allocation native Android 7-band FFT meter with peak-hold markers and dBFS readouts.
 */
class SevenBandMeterView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr) {

    private var bands: List<ProbeBandMetric> = defaultIdleBands()

    private val bgPaint = Paint().apply {
        color = Color.parseColor("#050711")
        style = Paint.Style.FILL
    }

    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#111827")
        style = Paint.Style.FILL
    }

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    private val peakPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FFAA00")
        strokeWidth = 4f
        style = Paint.Style.STROKE
    }

    private val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#E2E8F0")
        textSize = 26f
        isFakeBoldText = true
    }

    private val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#94A3B8")
        textSize = 22f
    }

    private val rect = RectF()

    fun updateBands(metrics: List<ProbeBandMetric>) {
        bands = if (metrics.isNotEmpty()) metrics else defaultIdleBands()
        invalidate()
    }

    fun clear() {
        bands = defaultIdleBands()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        canvas.drawRect(0f, 0f, w, h, bgPaint)

        val rows = bands.size
        if (rows == 0) return
        val rowH = h / rows.toFloat()
        val labelColW = 148f
        val dbColW = 112f
        val barLeft = labelColW
        val barRight = (w - dbColW).coerceAtLeast(barLeft + 40f)
        val barMaxW = barRight - barLeft

        for (i in 0 until rows) {
            val b = bands[i]
            val top = i * rowH
            val centerY = top + rowH * 0.5f

            canvas.drawText(b.label, 8f, centerY + 8f, labelPaint)

            val trackTop = centerY - rowH * 0.24f
            val trackBottom = centerY + rowH * 0.24f
            rect.set(barLeft, trackTop, barRight, trackBottom)
            canvas.drawRoundRect(rect, 6f, 6f, trackPaint)

            val norm = b.value.coerceIn(0.0, 1.0).toFloat()
            val fillRight = barLeft + barMaxW * norm
            fillPaint.color = when {
                norm >= 0.85f -> Color.parseColor("#FF0055")
                norm >= 0.60f -> Color.parseColor("#FFAA00")
                i < 2 -> Color.parseColor("#00FF9D")
                else -> Color.parseColor("#38BDF8")
            }
            if (fillRight > barLeft + 2f) {
                rect.set(barLeft, trackTop, fillRight, trackBottom)
                canvas.drawRoundRect(rect, 6f, 6f, fillPaint)
            }

            val peakNorm = b.peakHold.coerceIn(0.0, 1.0).toFloat()
            if (peakNorm > 0.01f) {
                val peakX = barLeft + barMaxW * peakNorm
                canvas.drawLine(peakX, trackTop - 2f, peakX, trackBottom + 2f, peakPaint)
            }

            val dbText = String.format(Locale.US, "%5.1f dB", b.db)
            canvas.drawText(dbText, barRight + 10f, centerY + 8f, subPaint)
        }
    }

    companion object {
        private fun defaultIdleBands(): List<ProbeBandMetric> =
            ProbeDspAnalyzer.SEVEN_BANDS.map { spec ->
                ProbeBandMetric(
                    label = spec.label,
                    hzRange = spec.hzRange,
                    minHz = spec.minHz,
                    maxHz = spec.maxHz,
                    value = 0.0,
                    peakHold = 0.0,
                    db = ProbeDspAnalyzer.MIN_DB,
                )
            }
    }
}
