package com.steelsalloys.leeg.assistant

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

enum class TtsInitState(val wireValue: String) {
    INITIALIZING("initializing"),
    READY("ready"),
    MISSING_LANGUAGE_DATA("missing_language_data"),
    UNSUPPORTED_LANGUAGE("unsupported_language"),
    ERROR("error"),
}

data class TtsVoiceInfo(
    val name: String,
    val lang: String,
    val localService: Boolean,
)

data class TtsStatusSnapshot(
    val state: TtsInitState,
    val message: String,
    val utteranceState: String,
    val languageTag: String,
    val ready: Boolean,
)

/**
 * Offline native Android TextToSpeech controller backed by the application context.
 * No foreground service is used and network-required voices are deprioritized/filtered out.
 */
class TtsController(
    context: Context,
    private val preferredLocale: Locale = Locale.getDefault(),
) {
    private val appContext: Context = context.applicationContext
    private val mainHandler: Handler = Handler(Looper.getMainLooper())
    private val utteranceSeq = AtomicInteger(0)

    private var engine: TextToSpeech? = null
    private var released: Boolean = false

    @Volatile
    private var cachedVoices: List<TtsVoiceInfo> = emptyList()

    @Volatile
    private var statusSnapshot: TtsStatusSnapshot = TtsStatusSnapshot(
        state = TtsInitState.INITIALIZING,
        message = "Initializing native Android TTS…",
        utteranceState = "idle",
        languageTag = preferredLocale.toLanguageTag(),
        ready = false,
    )

    @Volatile
    private var statusListener: ((TtsStatusSnapshot) -> Unit)? = null

    init {
        runOnMain {
            if (released) return@runOnMain
            try {
                engine = TextToSpeech(appContext) { initStatus ->
                    runOnMain {
                        handleInitResult(initStatus)
                    }
                }
            } catch (err: Exception) {
                updateStatus(
                    state = TtsInitState.ERROR,
                    message = "Native TTS unavailable (${err.message ?: "init failed"})",
                    utteranceState = "error:init_failed",
                    ready = false,
                )
            }
        }
    }

    fun setStatusListener(listener: ((TtsStatusSnapshot) -> Unit)?) {
        statusListener = listener
    }

    fun getStatus(): TtsStatusSnapshot = statusSnapshot

    fun listVoices(): List<TtsVoiceInfo> = cachedVoices

    fun speak(text: String, rate: Float, voiceName: String?) {
        runOnMain {
            val tts = engine
            if (released || tts == null || !statusSnapshot.ready) {
                val msg = if (statusSnapshot.state == TtsInitState.MISSING_LANGUAGE_DATA ||
                    statusSnapshot.state == TtsInitState.UNSUPPORTED_LANGUAGE
                ) {
                    statusSnapshot.message
                } else {
                    "Native TTS unavailable for the device language"
                }
                updateStatus(
                    state = statusSnapshot.state,
                    message = msg,
                    utteranceState = "error:${statusSnapshot.state.wireValue}",
                    ready = false,
                )
                return@runOnMain
            }

            val trimmed = text.trim()
            if (trimmed.isEmpty()) {
                updateStatus(
                    state = TtsInitState.READY,
                    message = "TTS skipped (empty reply)",
                    utteranceState = "idle",
                    ready = true,
                )
                return@runOnMain
            }

            val clampedRate = rate.coerceIn(0.7f, 1.4f)
            tts.setSpeechRate(clampedRate)
            selectVoiceIfAvailable(tts, voiceName)

            val utteranceId = "leeg-tts-${utteranceSeq.incrementAndGet()}"
            val speakResult = tts.speak(trimmed, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
            if (speakResult != TextToSpeech.SUCCESS) {
                updateStatus(
                    state = TtsInitState.ERROR,
                    message = "Native TTS failed to queue reply",
                    utteranceState = "error:queue_failed",
                    ready = true,
                )
            }
        }
    }

    fun stop() {
        runOnMain {
            try {
                engine?.stop()
            } catch (_: Exception) {
                // Ignore stop failures on torn-down engine
            }
            if (statusSnapshot.ready) {
                updateStatus(
                    state = TtsInitState.READY,
                    message = "Stopped",
                    utteranceState = "idle",
                    ready = true,
                )
            }
        }
    }

    /**
     * Releases the TextToSpeech instance. Must be invoked from Activity.onDestroy().
     */
    fun shutdown() {
        released = true
        statusListener = null
        runOnMain {
            try {
                engine?.stop()
                engine?.shutdown()
            } catch (_: Exception) {
                // Ignore shutdown failures
            } finally {
                engine = null
                cachedVoices = emptyList()
                statusSnapshot = statusSnapshot.copy(
                    state = TtsInitState.ERROR,
                    message = "Native TTS released",
                    utteranceState = "idle",
                    ready = false,
                )
            }
        }
    }

    private fun handleInitResult(initStatus: Int) {
        val tts = engine ?: return
        if (released) {
            tts.shutdown()
            engine = null
            return
        }

        if (initStatus != TextToSpeech.SUCCESS) {
            updateStatus(
                state = TtsInitState.ERROR,
                message = "Native TTS unavailable for the device language",
                utteranceState = "error:init_error",
                ready = false,
            )
            return
        }

        val langResult = tts.setLanguage(preferredLocale)
        when (langResult) {
            TextToSpeech.LANG_MISSING_DATA -> {
                updateStatus(
                    state = TtsInitState.MISSING_LANGUAGE_DATA,
                    message = "Native TTS unavailable for the device language (missing voice data)",
                    utteranceState = "error:missing_language_data",
                    ready = false,
                )
                return
            }

            TextToSpeech.LANG_NOT_SUPPORTED -> {
                updateStatus(
                    state = TtsInitState.UNSUPPORTED_LANGUAGE,
                    message = "Native TTS unavailable for the device language (unsupported locale)",
                    utteranceState = "error:unsupported_language",
                    ready = false,
                )
                return
            }
        }

        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                runOnMain {
                    updateStatus(
                        state = TtsInitState.READY,
                        message = "Speaking via AndroidTts",
                        utteranceState = "started",
                        ready = true,
                    )
                }
            }

            override fun onDone(utteranceId: String?) {
                runOnMain {
                    updateStatus(
                        state = TtsInitState.READY,
                        message = "TTS finished → Session",
                        utteranceState = "idle",
                        ready = true,
                    )
                }
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                runOnMain {
                    updateStatus(
                        state = TtsInitState.READY,
                        message = "Native TTS playback error",
                        utteranceState = "error:playback_error",
                        ready = true,
                    )
                }
            }

            override fun onError(utteranceId: String?, errorCode: Int) {
                runOnMain {
                    updateStatus(
                        state = TtsInitState.READY,
                        message = "Native TTS playback error (code $errorCode)",
                        utteranceState = "error:code_$errorCode",
                        ready = true,
                    )
                }
            }
        })

        cachedVoices = readOfflineVoices(tts)
        updateStatus(
            state = TtsInitState.READY,
            message = "Native TTS ready (${cachedVoices.size} offline voices)",
            utteranceState = "idle",
            ready = true,
        )
    }

    private fun readOfflineVoices(tts: TextToSpeech): List<TtsVoiceInfo> {
        val rawVoices: Set<Voice> = try {
            tts.voices ?: emptySet()
        } catch (_: Exception) {
            emptySet()
        }

        val offline = rawVoices
            .filter { !it.isNetworkConnectionRequired }
            .sortedWith(compareBy<Voice>({ it.locale.toLanguageTag() }, { it.name }))
            .map { voice ->
                TtsVoiceInfo(
                    name = voice.name,
                    lang = voice.locale.toLanguageTag(),
                    localService = true,
                )
            }

        return offline
    }

    private fun selectVoiceIfAvailable(tts: TextToSpeech, voiceName: String?) {
        val requested = voiceName?.trim().orEmpty()
        if (requested.isEmpty()) {
            try {
                tts.defaultVoice?.let { tts.voice = it }
            } catch (_: Exception) {
                // Keep engine current default
            }
            return
        }

        val matched = try {
            tts.voices?.firstOrNull { !it.isNetworkConnectionRequired && it.name == requested }
        } catch (_: Exception) {
            null
        }

        if (matched != null) {
            try {
                tts.voice = matched
            } catch (_: Exception) {
                // Fall back silently to engine default voice
            }
        } else {
            try {
                tts.defaultVoice?.let { tts.voice = it }
            } catch (_: Exception) {
                // Keep engine current default
            }
        }
    }

    private fun updateStatus(
        state: TtsInitState,
        message: String,
        utteranceState: String,
        ready: Boolean,
    ) {
        val snapshot = TtsStatusSnapshot(
            state = state,
            message = message,
            utteranceState = utteranceState,
            languageTag = preferredLocale.toLanguageTag(),
            ready = ready,
        )
        statusSnapshot = snapshot
        statusListener?.invoke(snapshot)
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            mainHandler.post(block)
        }
    }
}
