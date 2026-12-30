package ai.memora.audio

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

private const val WAV_HEADER = 44
private const val MIN_MEMORY = 3_500_000_000L // a phone sold as 4 GB. The model needs about 0.6 GB
private const val MAX_SECONDS = 600

/** Turns one part of a recording into text on this phone (../../../../../../speech). One part at a time. */
internal object Speech {
  private external fun open(path: String, threads: Int): Long
  private external fun hear(context: Long, pcm: FloatArray, language: String): ByteArray?
  private external fun close(context: Long)

  private var context = 0L

  /** The library uses instructions that phones from before about 2018 do not have, and would close the app there. */
  fun supported(context: Context): Boolean {
    val memory = ActivityManager.MemoryInfo().also { (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(it) }
    if (memory.totalMem < MIN_MEMORY) return false
    return when (Build.SUPPORTED_ABIS.firstOrNull()) {
      "arm64-v8a" -> try { File("/proc/cpuinfo").readText().contains("asimddp") } catch (e: Exception) { false }
      "x86_64" -> true // emulators
      else -> false
    }
  }

  @Synchronized
  fun hear(model: String, wav: File, language: String): String {
    val pcm = readWav(wav)
    if (context == 0L) {
      System.loadLibrary("memora_speech")
      context = open(model, Runtime.getRuntime().availableProcessors().coerceIn(2, 4))
      if (context == 0L) throw SpeechFailed("the model could not be opened")
    }
    return String(hear(context, pcm, language) ?: throw SpeechFailed("no result"), Charsets.UTF_8)
  }

  /** Gives the memory back. */
  @Synchronized
  fun close() {
    if (context != 0L) close(context)
    context = 0L
  }

  /** The files that `cut` writes: 16 kHz mono, 16 bits. */
  private fun readWav(file: File): FloatArray = RandomAccessFile(file, "r").use { f ->
    val size = (f.length() - WAV_HEADER).toInt()
    if (size !in 0..MAX_SECONDS * 32_000) throw UnreadableAudio()
    val header = ByteArray(WAV_HEADER).also(f::readFully)
    if (ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN).getInt(24) != 16_000) throw UnreadableAudio()
    val shorts = ByteBuffer.wrap(ByteArray(size).also(f::readFully)).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    FloatArray(shorts.remaining()) { shorts.get() / 32768f }
  }
}
