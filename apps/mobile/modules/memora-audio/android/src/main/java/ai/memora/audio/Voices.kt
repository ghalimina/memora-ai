package ai.memora.audio

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.net.Uri
import java.nio.FloatBuffer

private const val RATE = 16_000
private const val MAX_SAMPLES = RATE * 10 // ten seconds are enough to know a voice

/** One sentence: the part of the recording it needs, collected while the file is read. */
private class Sentence(val index: Int, startMs: Double, endMs: Double) {
  val start = (startMs * RATE / 1000).toLong()
  val samples = FloatArray(((endMs - startMs) * RATE / 1000).toInt().coerceIn(0, MAX_SAMPLES))
  var filled = 0
}

/** Reads the file as 16 kHz mono, whatever its own rate is. */
internal fun eachSample(context: Context, uri: Uri, take: (Float) -> Unit) {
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
      while (phase >= rate) { phase -= rate; take(value) }
      sum = 0f
      count = 0
    }
  }
}

/** Describes the voice in each [start, end] (ms) as a list of numbers. Null where the file ended first. */
internal fun describeVoices(context: Context, uri: Uri, times: List<List<Double>>): List<FloatArray?> {
  val result = arrayOfNulls<FloatArray>(times.size)
  val waiting = ArrayDeque(times.mapIndexed { i, t -> Sentence(i, t[0], t[1]) }.filter { it.samples.isNotEmpty() }.sortedBy { it.start })
  if (waiting.isEmpty()) return result.toList()
  val env = OrtEnvironment.getEnvironment()
  val options = OrtSession.SessionOptions().apply { setIntraOpNumThreads(2) }
  env.createSession(context.assets.open("voice.onnx").use { it.readBytes() }, options).use { session ->
    val active = ArrayList<Sentence>()
    var position = 0L
    fun take(x: Float) {
      while (waiting.isNotEmpty() && waiting.first().start <= position) active.add(waiting.removeFirst())
      var i = 0
      while (i < active.size) {
        val s = active[i]
        s.samples[s.filled++] = x
        if (s.filled == s.samples.size) {
          active.removeAt(i)
          OnnxTensor.createTensor(env, FloatBuffer.wrap(s.samples), longArrayOf(1, s.samples.size.toLong())).use { audio ->
            session.run(mapOf("audio" to audio)).use { out ->
              val numbers = (out[0] as OnnxTensor).floatBuffer
              result[s.index] = FloatArray(numbers.remaining()).also { numbers.get(it) }
            }
          }
        } else i++
      }
      position++
    }
    eachSample(context, uri, ::take)
  }
  options.close()
  return result.toList()
}
