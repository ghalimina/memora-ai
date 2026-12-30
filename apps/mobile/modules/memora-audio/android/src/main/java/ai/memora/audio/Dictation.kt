package ai.memora.audio

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.annotation.RequiresApi
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

private const val RATE = 16_000
private const val BYTES_PER_MS = RATE * 2 / 1000
private const val BLOCK_MS = 100
private const val PAUSE_MS = 40L // sends the sound about twice as fast as it was said. Faster is refused by some engines
private const val SILENCE_MS = 600 // tells the engine that the sentence is over
private const val MAX_FAILURES = 4
private const val GOOGLE = "com.google.android.googlequicksearchbox"

/** The engine can read a file from Android 13 on. Before that it only listens to the microphone. */
internal fun canDictate(context: Context) = Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isRecognitionAvailable(context)

/**
 * Has the phone's own speech engine write what is said in each [start, end] (ms) of the file.
 * Null where it heard nothing. After a few failures in a row the rest stays null, so a refusal does not hold up the notes.
 */
@RequiresApi(33)
internal fun dictate(context: Context, uri: Uri, times: List<List<Double>>, language: String): List<String?> {
  val result = arrayOfNulls<String>(times.size)
  val sound = File.createTempFile("dictation", ".pcm", context.cacheDir)
  val main = Handler(Looper.getMainLooper())
  var engine: SpeechRecognizer? = null
  try {
    sound.outputStream().buffered().use { out ->
      eachSample(context, uri) { x ->
        val v = (x * 32767).toInt().coerceIn(-32768, 32767)
        out.write(v and 0xff)
        out.write(v shr 8 and 0xff)
      }
    }
    engine = onMain(main) { newEngine(context) }
    var failures = 0
    RandomAccessFile(sound, "r").use { file ->
      for ((i, t) in times.withIndex()) {
        val from = (t[0] * BYTES_PER_MS).toLong() / 2 * 2
        val length = ((t[1] - t[0]) * BYTES_PER_MS).toLong().coerceAtMost(file.length() - from) / 2 * 2
        if (length <= 0) continue
        val bytes = ByteArray(length.toInt())
        file.seek(from)
        file.readFully(bytes)
        try {
          result[i] = hear(main, engine!!, bytes, language)
          failures = 0
        } catch (e: Exception) {
          Log.w("MemoraAudio", "dictation: ${e.message ?: e.javaClass.simpleName}") // only the engine's error, never what was said
          if (++failures == MAX_FAILURES) break
        }
      }
    }
  } finally {
    engine?.let { main.post { it.destroy() } }
    sound.delete()
  }
  return result.toList()
}

private fun <T> onMain(main: Handler, run: () -> T): T {
  val done = CompletableFuture<T>()
  main.post { try { done.complete(run()) } catch (e: Exception) { done.completeExceptionally(e) } }
  return done.get(10, TimeUnit.SECONDS)
}

/** Google's engine when it is there, because some phones choose a weaker one by default. */
private fun newEngine(context: Context): SpeechRecognizer {
  val google = context.packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
    .map { it.serviceInfo }.firstOrNull { it.packageName == GOOGLE }
  return if (google == null) SpeechRecognizer.createSpeechRecognizer(context)
  else SpeechRecognizer.createSpeechRecognizer(context, ComponentName(google.packageName, google.name))
}

@RequiresApi(33)
private fun hear(main: Handler, engine: SpeechRecognizer, bytes: ByteArray, language: String): String? {
  val done = CompletableFuture<String?>()
  val (read, write) = ParcelFileDescriptor.createPipe()
  val ask = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, read)
    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
    .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE)
  try {
    onMain(main) {
      engine.setRecognitionListener(object : RecognitionListener {
        private var before = "" // what was said before the last pause
        private var now = ""
        private val soFar get() = "$before $now".trim().ifEmpty { null }
        private fun text(results: Bundle?) = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()?.ifEmpty { null }
        // Google's engine often leaves the last message empty and sends the words only in the ones before it.
        override fun onResults(results: Bundle?) {
          text(results)?.let(::take)
          done.complete(soFar)
        }
        override fun onPartialResults(partialResults: Bundle?) { text(partialResults)?.let(::take) }
        /** After a pause the engine starts again from nothing, so a text that is much shorter and begins otherwise is a new part. */
        private fun take(text: String) {
          val start = text.substringBefore(' ')
          if (text.length * 2 < now.length && !now.startsWith(start)) before = "$before $now".trim()
          now = text
        }
        override fun onError(error: Int) {
          if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) done.complete(soFar)
          else done.completeExceptionally(IOException("speech engine error $error"))
        }
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
      })
      engine.startListening(ask)
    }
    thread {
      try {
        ParcelFileDescriptor.AutoCloseOutputStream(write).use { out ->
          val block = BLOCK_MS * BYTES_PER_MS
          val all = bytes + ByteArray(SILENCE_MS * BYTES_PER_MS)
          for (at in all.indices step block) {
            if (done.isDone) break
            out.write(all, at, minOf(block, all.size - at))
            Thread.sleep(PAUSE_MS)
          }
        }
      } catch (_: IOException) {} // the engine had heard enough and closed its side
    }
    return done.get(bytes.size / BYTES_PER_MS + 15_000L, TimeUnit.MILLISECONDS)
  } catch (e: Exception) {
    main.post { engine.cancel() }
    throw e
  } finally {
    read.close()
  }
}
