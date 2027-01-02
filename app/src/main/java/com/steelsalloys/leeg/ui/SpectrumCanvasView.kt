package com.steelsalloys.leeg.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View

/**
 * Zero-allocation native Android 64-bin log-spaced spectrum analyzer (24 Hz – 16 kHz).
 */
class SpectrumCanvasView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr) {

    private var bins: FloatArray = FloatArray(0)

    private val bgPaint = Paint().apply {
        color = Color.parseColor("#050711")
        style = Paint.Style.FILL
    }

    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#1E293B")
        strokeWidth = 1f
        style = Paint.Style.STROKE
    }

    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    private val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#64748B")
        textSize = 22f
    }

    private val barRect = RectF()
    private val axisLabels = arrayOf("24Hz", "125Hz", "500Hz", "2kHz", "8kHz", "16kHz")

    fun updateSpectrum(spectrum: FloatArray) {
        bins = spectrum
        invalidate()
    }

    fun clear() {
        bins = FloatArray(0)
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        canvas.drawRect(0f, 0f, w, h, bgPaint)

        val axisHeight = 28f
        val chartH = (h - axisHeight).coerceAtLeast(16f)

        // Subtle horizontal dB gridlines
        canvas.drawLine(0f, chartH * 0.25f, w, chartH * 0.25f, gridPaint)
        canvas.drawLine(0f, chartH * 0.50f, w, chartH * 0.50f, gridPaint)
        canvas.drawLine(0f, chartH * 0.75f, w, chartH * 0.75f, gridPaint)
        canvas.drawLine(0f, chartH, w, chartH, gridPaint)

        val count = bins.size
        if (count > 0) {
            val slotW = w / count.toFloat()
            val gap = (slotW * 0.22f).coerceAtLeast(1f)
            val barW = (slotW - gap).coerceAtLeast(1.5f)
            for (i in 0 until count) {
                val mag = bins[i].coerceIn(0f, 1f)
                val barH = mag * (chartH - 4f)
                val left = i * slotW + gap * 0.5f
                val top = chartH - barH
                barPaint.color = when {
                    mag >= 0.85f -> Color.parseColor("#FF0055")
                    mag >= 0.60f -> Color.parseColor("#FFAA00")
                    i < count / 3 -> Color.parseColor("#00FF9D")
                    else -> Color.parseColor("#38BDF8")
                }
                barRect.set(left, top, left + barW, chartH)
                canvas.drawRoundRect(barRect, 2f, 2f, barPaint)
            }
        }

        // Frequency axis labels
        val labelY = h - 6f
        val lastIdx = axisLabels.lastIndex
        for (i in axisLabels.indices) {
            val frac = i.toFloat() / lastIdx.toFloat()
            val text = axisLabels[i]
            val textW = labelPaint.measureText(text)
            val x = (frac * (w - textW)).coerceIn(2f, (w - textW).coerceAtLeast(2f))
            canvas.drawText(text, x, labelY, labelPaint)
        }
    }
}
