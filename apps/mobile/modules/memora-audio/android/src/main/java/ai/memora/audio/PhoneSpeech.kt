package ai.memora.audio

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import android.os.Process
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.security.MessageDigest

private const val RATE = 16_000
private const val GB = 1024L * 1024 * 1024
private const val MIN_PHONE_MEMORY = 13L * GB / 2 // sold as 8 GB. The system keeps a part of it for itself
private const val MIN_FREE_MEMORY = 2L * GB

class PhoneSpeechFailed(why: String) : CodedException("phone_speech_failed", why, null)

/** Runs the speech model on this phone. The native part is in ../speech and was built for 64-bit phones with fast 8-bit maths. */
internal object PhoneSpeech {
  private var handle = 0L
  private var openPath: String? = null

  private external fun open(path: String, threads: Int): Long
  private external fun hear(handle: Long, audio: FloatArray, language: String?): ByteArray?
  private external fun close(handle: Long)

  private val features: Set<String> by lazy {
    try {
      File("/proc/cpuinfo").readLines().firstOrNull { it.startsWith("Features") }?.substringAfter(':')?.trim()?.split(' ')?.toSet() ?: emptySet()
    } catch (e: Exception) { emptySet() }
  }

  /** Loading fails where the phone cannot run the library. The app then works as it does without the model. */
  private val library: Boolean by lazy {
    try {
      System.loadLibrary(if ("i8mm" in features) "memora_speech_i8mm" else "memora_speech")
      true
    } catch (e: Throwable) { false }
  }

  private fun memory(context: Context) = ActivityManager.MemoryInfo().also { (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(it) }

  fun supported(context: Context): Boolean =
    Process.is64Bit() && "asimddp" in features && "asimdhp" in features && memory(context).totalMem >= MIN_PHONE_MEMORY && library

  /** The slowest cores would hold the others back, so only the faster ones are used. */
  private fun threads(): Int {
    val speeds = (0 until Runtime.getRuntime().availableProcessors()).mapNotNull {
      try { File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toLong() } catch (e: Exception) { null }
    }
    val slowest = speeds.minOrNull() ?: return 4
    val fast = speeds.count { it > slowest }
    return if (fast == 0) 4 else fast.coerceIn(2, 4)
  }

  @Synchronized
  fun listen(context: Context, model: Uri, audio: Uri, language: String?): Map<String, Any> {
    if (!supported(context)) throw PhoneSpeechFailed("not supported")
    val path = model.path ?: throw PhoneSpeechFailed("no model")
    if (handle == 0L || openPath != path) {
      release()
      if (memory(context).availMem < MIN_FREE_MEMORY) throw PhoneSpeechFailed("low memory")
      handle = open(path, threads())
      if (handle == 0L) throw PhoneSpeechFailed("the model did not open")
      openPath = path
    }
    val lines = (hear(handle, samples(context, audio), language) ?: throw PhoneSpeechFailed("no answer")).toString(Charsets.UTF_8).split('\n')
    return mapOf("text" to lines[0], "words" to lines.drop(1).mapNotNull {
      val (start, end, word) = it.split('\t').takeIf { p -> p.size == 3 } ?: return@mapNotNull null
      val from = maxOf(0.0, start.toDouble())
      mapOf("start" to from, "end" to maxOf(from, end.toDouble()), "word" to word.take(200))
    })
  }

  @Synchronized
  fun release() {
    if (handle != 0L) close(handle)
    handle = 0L
    openPath = null
  }

  private fun samples(context: Context, uri: Uri): FloatArray {
    var out = FloatArray(RATE * 40)
    var size = 0
    var sum = 0f
    var count = 0
    var phase = 0
    decode(context, uri) { block, rate ->
      for (x in block) {
        sum += x
        count++
        phase += RATE
        if (phase < rate) continue
        val value = sum / count
        while (phase >= rate) {
          phase -= rate
          if (size == out.size) out = out.copyOf(size * 2)
          out[size++] = value
        }
        sum = 0f
        count = 0
      }
    }
    return out.copyOf(size)
  }
}

internal fun sha256(uri: Uri): String {
  val digest = MessageDigest.getInstance("SHA-256")
  val buffer = ByteArray(1024 * 1024)
  File(uri.path!!).inputStream().use { file ->
    while (true) {
      val n = file.read(buffer)
      if (n < 0) break
      digest.update(buffer, 0, n)
    }
  }
  return digest.digest().joinToString("") { "%02x".format(it) }
}
