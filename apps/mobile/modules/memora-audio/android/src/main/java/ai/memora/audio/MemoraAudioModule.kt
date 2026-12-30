package ai.memora.audio

import android.content.Context
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class UnreadableAudio(cause: Throwable? = null) : CodedException("unreadable_audio", "This audio file cannot be read", cause)

class SpeechFailed(why: String, cause: Throwable? = null) : CodedException("speech_failed", why, cause)

class MemoraAudioModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MemoraAudio")

    AsyncFunction("measure") { uri: Uri, windowMs: Double ->
      val meter = Meter(windowMs)
      readable { decode(context, uri, meter::add) }
      mapOf("durationMs" to meter.durationMs, "levels" to meter.finish())
    }

    AsyncFunction("voices") { uri: Uri, times: List<List<Double>> ->
      readable { describeVoices(context, uri, times) }.map { v -> v?.map { it.toDouble() } }
    }

    AsyncFunction("cut") { uri: Uri, outputDir: Uri, chunks: List<List<Double>> ->
      val dir = File(outputDir.path ?: throw UnreadableAudio())
      dir.mkdirs()
      readable { cutAudio(context, uri, dir, chunks) }.map { Uri.fromFile(it).toString() }
    }

    Function("canHear") { Speech.supported(context) }

    AsyncFunction("hear") { model: Uri, wav: Uri, language: String ->
      try { Speech.hear(model.path ?: throw SpeechFailed("no model"), File(wav.path ?: throw UnreadableAudio()), language) }
      catch (e: CodedException) { throw e }
      catch (e: Throwable) { throw SpeechFailed("${e.javaClass.simpleName}", e) } // a missing library or no memory is an Error, not an Exception
    }

    AsyncFunction("stopHearing") { Speech.close() }
  }

  private fun <T> readable(run: () -> T): T = try { run() } catch (e: CodedException) { throw e } catch (e: Exception) { throw UnreadableAudio(e) }
}
