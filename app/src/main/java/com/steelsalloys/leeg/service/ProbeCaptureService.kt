package com.steelsalloys.leeg.service

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import com.steelsalloys.leeg.BuildConfig
import com.steelsalloys.leeg.MainActivity
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max

/**
 * Foreground microphone capture service running continuous 44.1 kHz mono 16-bit PCM
 * analysis through [ProbeDspAnalyzer] on `Dispatchers.Default`.
 *
 * Compliance guarantees:
 * - Startable only from the resumed foreground UI with `RECORD_AUDIO` granted.
 * - Uses `START_NOT_STICKY` so the OS never cold-starts capture from the background.
 * - No WorkManager, no alarms, no boot receiver.
 * - Fail-closed: missing permission or `AudioRecord` init failure stops immediately and
 *   surfaces a readable status in [ProbeFrameBridge].
 */
class ProbeCaptureService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val dspAnalyzer = ProbeDspAnalyzer(SAMPLE_RATE_HZ, FFT_SIZE)
    private val loopbackClient = OdmLoopbackClient(
        baseUrl = BuildConfig.ODM_BASE_URL,
        connectTimeoutMs = LOOPBACK_TIMEOUT_MS,
        readTimeoutMs = LOOPBACK_TIMEOUT_MS,
    )

    private val isCapturing = AtomicBoolean(false)
    private val audioLock = Any()

    private var audioRecord: AudioRecord? = null
    private var captureJob: Job? = null
    private var mirrorJob: Job? = null
    private var stoppedWithError = false

    @Volatile
    private var lastMirrorMs: Long = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopCaptureAndSelf(reason = "Probe stopped")
                return START_NOT_STICKY
            }

            ACTION_START, null -> {
                // Fail-closed: verify RECORD_AUDIO before promoting to microphone FGS
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    failClosed("Microphone permission required to start probing", "RECORD_AUDIO_DENIED")
                    return START_NOT_STICKY
                }

                // Promote immediately to satisfy Android foreground service startup timeout
                try {
                    startForegroundCompat(buildNotification(capturing = true, statusText = "Starting microphone probe…"))
                } catch (err: Exception) {
                    failClosed(
                        "Unable to start microphone foreground service (${err.javaClass.simpleName})",
                        err.message ?: "FGS_START_FAILED",
                    )
                    return START_NOT_STICKY
                }

                if (isCapturing.get()) {
                    return START_NOT_STICKY
                }

                startCaptureLoop()
                return START_NOT_STICKY
            }

            else -> {
                return START_NOT_STICKY
            }
        }
    }

    override fun onDestroy() {
        releaseCaptureResources()
        serviceScope.cancel()
        if (!stoppedWithError) {
            ProbeFrameBridge.updateState(ProbeServiceState.IDLE, "Probe idle")
        }
        super.onDestroy()
    }

    @SuppressLint("MissingPermission")
    private fun startCaptureLoop() {
        stoppedWithError = false
        ProbeFrameBridge.updateState(ProbeServiceState.STARTING, "Initializing 44.1 kHz microphone…")

        val minBufBytes = AudioRecord.getMinBufferSize(
            SAMPLE_RATE_HZ,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minBufBytes <= 0) {
            failClosed("Microphone hardware buffer unavailable (code $minBufBytes)", "INVALID_BUFFER_SIZE")
            return
        }

        val bufferBytes = max(minBufBytes * 2, FFT_SIZE * 2)
        val recorder = createRecorder(bufferBytes)
        if (recorder == null) {
            failClosed("AudioRecord failed to initialize", "STATE_UNINITIALIZED")
            return
        }

        synchronized(audioLock) {
            audioRecord = recorder
        }

        try {
            recorder.startRecording()
        } catch (err: Exception) {
            failClosed("AudioRecord failed to start (${err.javaClass.simpleName})", err.message ?: "START_EXCEPTION")
            return
        }

        if (recorder.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            failClosed("Microphone did not enter recording state", "NOT_RECORDING")
            return
        }

        isCapturing.set(true)
        dspAnalyzer.reset()
        ProbeFrameBridge.updateState(ProbeServiceState.CAPTURING, "Capturing · 44.1 kHz mono")
        updateNotification(capturing = true, statusText = "Capturing 7-band audio probe · 44.1 kHz")

        captureJob = serviceScope.launch {
            val readBuffer = ShortArray(FFT_SIZE)
            try {
                while (isActive && isCapturing.get()) {
                    val activeRecorder = synchronized(audioLock) { audioRecord } ?: break
                    val readCount = activeRecorder.read(readBuffer, 0, readBuffer.size)
                    if (readCount > 0) {
                        val frame = dspAnalyzer.analyzePcm16(
                            pcm = readBuffer,
                            sampleCount = readCount,
                            timestampMs = System.currentTimeMillis(),
                            source = "MIC",
                        )
                        val json = frame.toJsonString()
                        ProbeFrameBridge.publishFrame(frame, json)
                        maybeMirrorToLoopback(json)
                    } else if (readCount == AudioRecord.ERROR_INVALID_OPERATION ||
                        readCount == AudioRecord.ERROR_BAD_VALUE ||
                        readCount == AudioRecord.ERROR_DEAD_OBJECT
                    ) {
                        failClosed("Microphone stream interrupted (code $readCount)", "AUDIO_READ_ERROR_$readCount")
                        break
                    }
                }
            } catch (_: CancellationException) {
                // Normal shutdown path
            } catch (err: Exception) {
                failClosed("Probe DSP loop stopped (${err.javaClass.simpleName})", err.message ?: "DSP_ERROR")
            }
        }
    }

    /**
     * Prefers UNPROCESSED (no AGC / noise suppression, flat response for spectral analysis) and
     * falls back to MIC on hardware that does not support it.
     */
    @SuppressLint("MissingPermission")
    private fun createRecorder(bufferBytes: Int): AudioRecord? {
        val sources = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            intArrayOf(MediaRecorder.AudioSource.UNPROCESSED, MediaRecorder.AudioSource.MIC)
        } else {
            intArrayOf(MediaRecorder.AudioSource.MIC)
        }
        for (source in sources) {
            val candidate = try {
                AudioRecord(
                    source,
                    SAMPLE_RATE_HZ,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferBytes,
                )
            } catch (_: Exception) {
                null
            } ?: continue
            if (candidate.state == AudioRecord.STATE_INITIALIZED) return candidate
            try {
                candidate.release()
            } catch (_: Exception) {
                // Ignore release error on uninitialized instance
            }
        }
        return null
    }

    private fun maybeMirrorToLoopback(frameJson: String) {
        if (!ProbeFrameBridge.isLoopbackMirrorEnabled()) return
        val now = System.currentTimeMillis()
        if (now - lastMirrorMs < LOOPBACK_MIRROR_INTERVAL_MS) return
        if (mirrorJob?.isActive == true) return
        lastMirrorMs = now

        mirrorJob = serviceScope.launch(Dispatchers.IO) {
            try {
                // Best-effort loopback-only POST; silently ignored if unreachable.
                loopbackClient.postProbeFrame(frameJson)
            } catch (_: Exception) {
                // Silent when local loopback server is unavailable
            }
        }
    }

    private fun failClosed(statusMessage: String, errorCode: String) {
        stoppedWithError = true
        ProbeFrameBridge.updateState(ProbeServiceState.ERROR, statusMessage, errorCode)
        releaseCaptureResources()
        stopForegroundCompat()
        stopSelf()
    }

    private fun stopCaptureAndSelf(reason: String) {
        ProbeFrameBridge.updateState(ProbeServiceState.STOPPING, "Stopping probe…")
        releaseCaptureResources()
        stopForegroundCompat()
        ProbeFrameBridge.updateState(ProbeServiceState.IDLE, reason)
        stopSelf()
    }

    private fun releaseCaptureResources() {
        isCapturing.set(false)
        captureJob?.cancel()
        captureJob = null
        mirrorJob?.cancel()
        mirrorJob = null

        synchronized(audioLock) {
            val recorder = audioRecord
            audioRecord = null
            if (recorder != null) {
                try {
                    if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                        recorder.stop()
                    }
                } catch (_: Exception) {
                    // Ignore stop errors during teardown
                }
                try {
                    recorder.release()
                } catch (_: Exception) {
                    // Ignore release errors during teardown
                }
            }
        }
        dspAnalyzer.reset()
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun stopForegroundCompat() {
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    private fun ensureNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Sound Probe Capture",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Ongoing microphone telemetry capture for L_EEG-R2"
            setShowBadge(false)
            enableLights(false)
            enableVibration(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }

    private fun updateNotification(capturing: Boolean, statusText: String) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(NOTIFICATION_ID, buildNotification(capturing, statusText))
    }

    private fun buildNotification(capturing: Boolean, statusText: String): Notification {
        val openActivityIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openActivityIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val stopIntent = Intent(this, ProbeCaptureService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val startActivityIntent = Intent(this, MainActivity::class.java).apply {
            action = MainActivity.ACTION_OPEN_AND_READY_PROBE
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val startPendingIntent = PendingIntent.getActivity(
            this,
            2,
            startActivityIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("L_EEG-R2 Sound Probe")
            .setContentText(statusText)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(openPendingIntent)
            .setOngoing(capturing)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Start",
                    startPendingIntent,
                ).build(),
            )
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Stop",
                    stopPendingIntent,
                ).build(),
            )
            .build()
    }

    companion object {
        const val CHANNEL_ID = "leeg_sound_probe_channel"
        const val NOTIFICATION_ID = 4102
        const val ACTION_START = "com.steelsalloys.leeg.action.START_PROBE"
        const val ACTION_STOP = "com.steelsalloys.leeg.action.STOP_PROBE"
        const val SAMPLE_RATE_HZ = ProbeDspAnalyzer.DEFAULT_SAMPLE_RATE
        const val FFT_SIZE = ProbeDspAnalyzer.DEFAULT_FFT_SIZE
        private const val LOOPBACK_MIRROR_INTERVAL_MS = 250L
        private const val LOOPBACK_TIMEOUT_MS = 450

        /**
         * Requests foreground service start. Callers must verify the host Activity is
         * resumed and `RECORD_AUDIO` is granted before calling this helper.
         */
        fun startFromResumedActivity(context: Context) {
            val intent = Intent(context, ProbeCaptureService::class.java).apply {
                action = ACTION_START
            }
            context.startForegroundService(intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, ProbeCaptureService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }
}
