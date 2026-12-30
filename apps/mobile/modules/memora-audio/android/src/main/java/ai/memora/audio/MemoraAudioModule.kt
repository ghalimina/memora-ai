package ai.memora.audio

import android.content.Context
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class UnreadableAudio(cause: Throwable? = null) : CodedException("unreadable_audio", "This audio file cannot be read", cause)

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

    Function("canDictate") { canDictate(context) }

    AsyncFunction("dictate") { uri: Uri, times: List<List<Double>>, language: String ->
      if (Build.VERSION.SDK_INT >= 33) readable { dictate(context, uri, times, language) } else List(times.size) { null }
    }

    AsyncFunction("cut") { uri: Uri, outputDir: Uri, chunks: List<List<Double>> ->
      val dir = File(outputDir.path ?: throw UnreadableAudio())
      dir.mkdirs()
      readable { cutAudio(context, uri, dir, chunks) }.map { Uri.fromFile(it).toString() }
    }
  }

  private fun <T> readable(run: () -> T): T = try { run() } catch (e: CodedException) { throw e } catch (e: Exception) { throw UnreadableAudio(e) }
}
