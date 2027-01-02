package com.steelsalloys.leeg.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.util.AttributeSet
import android.view.View
import kotlin.math.max

/**
 * Zero-allocation native Android oscilloscope view for 128-point time-domain PCM frames.
 */
class WaveformCanvasView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr) {

    private var samples: FloatArray = FloatArray(0)
    private var clipping: Boolean = false

    private val bgPaint = Paint().apply {
        color = Color.parseColor("#050711")
        style = Paint.Style.FILL
    }

    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#1E293B")
        strokeWidth = 1.5f
        style = Paint.Style.STROKE
    }

    private val wavePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#38BDF8")
        strokeWidth = 3f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    private val clipBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FF0055")
        strokeWidth = 3f
        style = Paint.Style.STROKE
    }

    private val path = Path()

    fun updateFrame(waveform: FloatArray, isClipping: Boolean) {
        samples = waveform
        clipping = isClipping
        invalidate()
    }

    fun clear() {
        samples = FloatArray(0)
        clipping = false
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        canvas.drawRect(0f, 0f, w, h, bgPaint)

        // Horizontal reference grid (-0.5, 0, +0.5)
        val midY = h * 0.5f
        canvas.drawLine(0f, midY, w, midY, gridPaint)
        canvas.drawLine(0f, h * 0.25f, w, h * 0.25f, gridPaint)
        canvas.drawLine(0f, h * 0.75f, w, h * 0.75f, gridPaint)

        val count = samples.size
        if (count >= 2) {
            path.rewind()
            val stepX = w / max(1, count - 1).toFloat()
            val amp = h * 0.44f
            for (i in 0 until count) {
                val x = i * stepX
                val s = samples[i].coerceIn(-1f, 1f)
                val y = midY - s * amp
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            wavePaint.color = if (clipping) Color.parseColor("#FF0055") else Color.parseColor("#38BDF8")
            canvas.drawPath(path, wavePaint)
        }

        if (clipping) {
            canvas.drawRect(1.5f, 1.5f, w - 1.5f, h - 1.5f, clipBorderPaint)
        }
    }
}
