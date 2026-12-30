import Accelerate
import AVFoundation
import ExpoModulesCore

final class UnreadableAudio: Exception, @unchecked Sendable {
  override var code: String { "unreadable_audio" }
  override var reason: String { "This audio file cannot be read" }
}

final class SpeechFailed: Exception, @unchecked Sendable {
  override var code: String { "speech_failed" }
  override var reason: String { "This phone could not turn the audio into text" }
}

public class MemoraAudioModule: Module {
  /** The speech model is used and freed on this queue only, one part at a time. */
  private let speechQueue = DispatchQueue(label: "ai.memora.audio.speech", qos: .userInitiated)
  private var speech: MemoraSpeech?

  public func definition() -> ModuleDefinition {
    Name("MemoraAudio")

    AsyncFunction("measure") { (uri: URL, windowMs: Double) -> [String: Any] in
      let file = try self.open(uri)
      let format = file.processingFormat
      let window = AVAudioFrameCount(max(1, format.sampleRate * windowMs / 1000))
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: window) else { throw UnreadableAudio() }
      var levels: [Double] = []
      while file.framePosition < file.length {
        try file.read(into: buffer, frameCount: window)
        if buffer.frameLength == 0 { break }
        guard let data = buffer.floatChannelData else { throw UnreadableAudio() }
        var loudest: Float = 0
        for channel in 0..<Int(format.channelCount) {
          var rms: Float = 0
          vDSP_rmsqv(data[channel], 1, &rms, vDSP_Length(buffer.frameLength))
          loudest = max(loudest, rms)
        }
        levels.append(20 * log10(Double(max(loudest, 0.00001))))
      }
      return ["durationMs": Double(file.length) / format.sampleRate * 1000, "levels": levels]
    }

    AsyncFunction("voices") { (uri: URL, times: [[Double]]) -> [[Double]?] in
      try self.describeVoices(uri, times)
    }

    AsyncFunction("cut") { (uri: URL, outputDir: URL, chunks: [[Double]]) -> [String] in
      let input = try self.open(uri)
      let format = input.processingFormat
      // 16 kHz mono WAV, which every provider accepts. Our own speech server takes nothing else.
      let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVSampleRateKey: 16_000,
        AVNumberOfChannelsKey: 1,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false
      ]
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 32768) else { throw UnreadableAudio() }
      try FileManager.default.createDirectory(at: outputDir, withIntermediateDirectories: true)
      var results: [String] = []
      for (index, times) in chunks.enumerated() {
        let url = outputDir.appendingPathComponent("\(index).wav")
        try? FileManager.default.removeItem(at: url)
        // The file is completed when `output` is released, at the end of each turn of the loop.
        let output = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
        guard let converter = AVAudioConverter(from: format, to: output.processingFormat) else { throw UnreadableAudio() }
        converter.downmix = true
        for i in stride(from: 0, to: times.count - 1, by: 2) {
          let end = min(input.length, AVAudioFramePosition(times[i + 1] / 1000 * format.sampleRate))
          input.framePosition = min(input.length, AVAudioFramePosition(times[i] / 1000 * format.sampleRate))
          while input.framePosition < end {
            try input.read(into: buffer, frameCount: AVAudioFrameCount(min(32768, end - input.framePosition)))
            if buffer.frameLength == 0 { break }
            try self.convert(buffer, with: converter, to: output)
          }
        }
        try self.convert(nil, with: converter, to: output)
        results.append(url.absoluteString)
      }
      return results
    }

    Function("canHear") { MemoraSpeech.supported() }

    AsyncFunction("hear") { (model: URL, wav: URL, language: String) -> String in
      let file = try self.open(wav)
      guard file.processingFormat.sampleRate == 16_000, file.length <= 600 * 16_000,
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)) else { throw UnreadableAudio() }
      try file.read(into: buffer)
      guard let samples = buffer.floatChannelData?[0] else { throw UnreadableAudio() }
      do {
        let speech = try self.speech ?? MemoraSpeech(model: model.path)
        self.speech = speech
        return try speech.hear(samples, count: Int(buffer.frameLength), language: language)
      } catch { throw SpeechFailed().causedBy(error) }
    }.runOnQueue(speechQueue)

    AsyncFunction("stopHearing") { self.speech = nil }.runOnQueue(speechQueue)
  }

  /** Writes one block in the output's format. `nil` means the end, and writes what the converter still holds. */
  private func convert(_ block: AVAudioPCMBuffer?, with converter: AVAudioConverter, to output: AVAudioFile) throws {
    guard let converted = AVAudioPCMBuffer(pcmFormat: output.processingFormat, frameCapacity: 32768) else { throw UnreadableAudio() }
    nonisolated(unsafe) var given = false // the converter calls the block below on this thread, before it returns
    while true {
      let result = converter.convert(to: converted, error: nil) { _, status in
        guard let block else { status.pointee = .endOfStream; return nil }
        status.pointee = given ? .noDataNow : .haveData
        defer { given = true }
        return given ? nil : block
      }
      if result == .error { throw UnreadableAudio() }
      if converted.frameLength > 0 { try output.write(from: converted) }
      if result != .haveData { return }
    }
  }

  private func describeVoices(_ url: URL, _ times: [[Double]]) throws -> [[Double]?] {
    guard let bundle = Bundle.main.url(forResource: "MemoraVoice", withExtension: "bundle").flatMap({ Bundle(url: $0) }),
      let model = bundle.path(forResource: "voice", ofType: "onnx"),
      let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)
    else { throw UnreadableAudio() }
    let input = try self.open(url)
    let format = input.processingFormat
    let voices = try MemoraVoice(model: model)
    return try times.map { time in
      try autoreleasepool { () -> [Double]? in
        let start = AVAudioFramePosition(time[0] / 1000 * format.sampleRate)
        let seconds = min(10, (time[1] - time[0]) / 1000) // ten seconds are enough to know a voice
        let frames = min(input.length - start, AVAudioFramePosition(seconds * format.sampleRate))
        guard frames > 0, let part = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)),
          let voice = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: AVAudioFrameCount(seconds * 16_000) + 1024),
          let converter = AVAudioConverter(from: format, to: mono) else { return nil }
        input.framePosition = start
        try input.read(into: part, frameCount: AVAudioFrameCount(frames))
        converter.downmix = true
        nonisolated(unsafe) var given = false // the converter calls the block below on this thread, before it returns
        converter.convert(to: voice, error: nil) { _, status in
          status.pointee = given ? .endOfStream : .haveData
          defer { given = true }
          return given ? nil : part
        }
        guard voice.frameLength >= 4_000, let samples = voice.floatChannelData?[0] else { return nil }
        return try voices.describe(samples, count: Int(voice.frameLength)).map(\.doubleValue)
      }
    }
  }

  private func open(_ url: URL) throws -> AVAudioFile {
    guard let file = try? AVAudioFile(forReading: url), file.length > 0 else { throw UnreadableAudio() }
    return file
  }
}
