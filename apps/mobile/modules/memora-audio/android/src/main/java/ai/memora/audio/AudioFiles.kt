package ai.memora.audio

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

private const val WAIT_US = 10_000L
private const val WAV_RATE = 16_000

private fun openAudio(context: Context, uri: Uri): Pair<MediaExtractor, MediaFormat> {
  val extractor = MediaExtractor()
  try {
    extractor.setDataSource(context, uri, null)
    for (i in 0 until extractor.trackCount) {
      val format = extractor.getTrackFormat(i)
      if (format.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
        extractor.selectTrack(i)
        return extractor to format
      }
    }
    throw UnreadableAudio()
  } catch (e: Exception) {
    extractor.release()
    throw e
  }
}

/** Decodes the whole file, handing over one mono block (-1..1) at a time with its sample rate. */
internal fun decode(context: Context, uri: Uri, onBlock: (FloatArray, Int) -> Unit) {
  val (extractor, input) = openAudio(context, uri)
  var codec: MediaCodec? = null
  try {
    codec = MediaCodec.createDecoderByType(input.getString(MediaFormat.KEY_MIME)!!)
    codec.configure(input, null, null, 0)
    codec.start()
    var rate = input.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    var channels = input.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    var isFloat = false
    val info = MediaCodec.BufferInfo()
    var sentAll = false
    while (true) {
      if (!sentAll) {
        val slot = codec.dequeueInputBuffer(WAIT_US)
        if (slot >= 0) {
          val size = extractor.readSampleData(codec.getInputBuffer(slot)!!, 0)
          if (size < 0) {
            codec.queueInputBuffer(slot, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            sentAll = true
          } else {
            codec.queueInputBuffer(slot, 0, size, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val slot = codec.dequeueOutputBuffer(info, WAIT_US)
      if (slot == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        val out = codec.outputFormat
        rate = out.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        channels = out.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        isFloat = out.containsKey(MediaFormat.KEY_PCM_ENCODING) && out.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
      } else if (slot >= 0) {
        if (info.size > 0) {
          val bytes = codec.getOutputBuffer(slot)!!.order(ByteOrder.LITTLE_ENDIAN)
          bytes.position(info.offset).limit(info.offset + info.size)
          onBlock(toMono(bytes, channels, isFloat), rate)
        }
        codec.releaseOutputBuffer(slot, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      }
    }
  } finally {
    codec?.release()
    extractor.release()
  }
}

private fun toMono(bytes: ByteBuffer, channels: Int, isFloat: Boolean): FloatArray {
  val floats = if (isFloat) bytes.asFloatBuffer() else null
  val shorts = if (isFloat) null else bytes.asShortBuffer()
  val frames = (floats?.remaining() ?: shorts!!.remaining()) / channels
  return FloatArray(frames) {
    var sum = 0f
    repeat(channels) { sum += floats?.get() ?: (shorts!!.get() / 32768f) }
    sum / channels
  }
}

/** Loudness of each window, in dBFS. */
internal class Meter(private val windowMs: Double) {
  private val levels = ArrayList<Double>()
  private var sum = 0.0
  private var count = 0
  private var frames = 0L
  private var rate = 1

  val durationMs: Double get() = frames * 1000.0 / rate

  fun add(block: FloatArray, sampleRate: Int) {
    rate = sampleRate
    val window = max(1, (sampleRate * windowMs / 1000).toInt())
    for (x in block) {
      sum += x * x
      if (++count == window) close()
    }
    frames += block.size
  }

  fun finish(): List<Double> {
    if (count > 0) close()
    return levels
  }

  private fun close() {
    levels.add(20 * log10(max(sqrt(sum / count), 0.00001)))
    sum = 0.0
    count = 0
  }
}

/** Walks through the chunks' times in order. Times only move forward, so each file is read once. */
private class Cursor(private val chunks: List<List<Double>>) {
  var chunk = 0
    private set
  private var pair = 0

  /** Whether the moment is kept. Moves on to the next range or chunk when this one has ended. */
  fun keeps(ms: Double): Boolean {
    while (chunk < chunks.size) {
      val times = chunks[chunk]
      if (pair * 2 + 1 >= times.size) { chunk++; pair = 0; continue }
      if (ms >= times[pair * 2 + 1]) { pair++; continue }
      return ms >= times[pair * 2]
    }
    return false
  }

  val finished: Boolean get() = chunk >= chunks.size
}

/** AAC is copied without encoding it again. Anything else becomes 16 kHz mono WAV, which every provider accepts. */
internal fun cutAudio(context: Context, uri: Uri, dir: File, chunks: List<List<Double>>): List<File> {
  val (extractor, format) = openAudio(context, uri)
  val isAac = format.getString(MediaFormat.KEY_MIME) == MediaFormat.MIMETYPE_AUDIO_AAC && format.containsKey("csd-0")
  val files = try {
    if (isAac) copyAac(extractor, format, dir, chunks) else null
  } finally {
    extractor.release()
  } ?: writeWav(context, uri, dir, chunks)
  if (files.any { it == null }) throw UnreadableAudio()
  return files.filterNotNull()
}

private fun copyAac(extractor: MediaExtractor, format: MediaFormat, dir: File, chunks: List<List<Double>>): List<File?> {
  val files = arrayOfNulls<File>(chunks.size)
  val cursor = Cursor(chunks)
  val frameUs = 1024L * 1_000_000 / format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
  val buffer = ByteBuffer.allocate(256 * 1024)
  val info = MediaCodec.BufferInfo()
  var muxer: MediaMuxer? = null
  var open = -1
  var outUs = 0L
  var lastUs: Long? = null
  try {
    while (true) {
      if (extractor.sampleTrackIndex < 0) break // the end. The time cannot tell: many M4A files start a little below zero
      val timeUs = extractor.sampleTime
      val keep = cursor.keeps(maxOf(timeUs, 0L) / 1000.0)
      if (cursor.finished) break
      if (keep) {
        if (open != cursor.chunk) {
          muxer?.run { stop(); release() }
          muxer = null
          open = cursor.chunk
          val file = File(dir, "$open.m4a")
          muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4).apply { addTrack(format); start() }
          files[open] = file
          outUs = 0
          lastUs = null
        }
        // Frames that follow each other keep their spacing. After a cut, the next one follows directly.
        lastUs?.let { last -> outUs += (timeUs - last).takeIf { it in 1..(frameUs * 3) } ?: frameUs }
        lastUs = timeUs
        info.set(0, extractor.readSampleData(buffer, 0), outUs, MediaCodec.BUFFER_FLAG_KEY_FRAME)
        muxer!!.writeSampleData(0, buffer, info)
      }
      extractor.advance()
    }
    muxer?.stop()
  } finally {
    muxer?.release()
  }
  return files.toList()
}

private fun writeWav(context: Context, uri: Uri, dir: File, chunks: List<List<Double>>): List<File?> {
  val files = arrayOfNulls<File>(chunks.size)
  val cursor = Cursor(chunks)
  var out: Wav? = null
  var open = -1
  var frame = 0L
  try {
    decode(context, uri) { block, rate ->
      for (x in block) {
        val keep = !cursor.finished && cursor.keeps(frame * 1000.0 / rate)
        if (keep) {
          if (open != cursor.chunk) {
            out?.close()
            open = cursor.chunk
            val file = File(dir, "$open.wav")
            out = Wav(file, rate)
            files[open] = file
          }
          out!!.add(x)
        }
        frame++
      }
    }
  } finally {
    out?.close()
  }
  return files.toList()
}

private class Wav(file: File, private val inputRate: Int) {
  private val out = RandomAccessFile(file, "rw").apply { setLength(0); write(ByteArray(44)) }
  private val rate = minOf(inputRate, WAV_RATE)
  private val buffer = ByteBuffer.allocate(64 * 1024).order(ByteOrder.LITTLE_ENDIAN)
  private var bytes = 0
  private var sum = 0f
  private var count = 0
  private var phase = 0

  /** Averages the samples that fall into each output sample, which also softens what 16 kHz cannot hold. */
  fun add(x: Float) {
    sum += x
    count++
    phase += rate
    if (phase < inputRate) return
    phase -= inputRate
    buffer.putShort((sum / count * 32767).coerceIn(-32768f, 32767f).toInt().toShort())
    sum = 0f
    count = 0
    if (!buffer.hasRemaining()) flush()
  }

  private fun flush() {
    out.write(buffer.array(), 0, buffer.position())
    bytes += buffer.position()
    buffer.clear()
  }

  fun close() {
    flush()
    val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
    header.put("RIFF".toByteArray()).putInt(36 + bytes).put("WAVEfmt ".toByteArray()).putInt(16)
    header.putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16).put("data".toByteArray()).putInt(bytes)
    out.seek(0)
    out.write(header.array())
    out.close()
  }
}
