import Accelerate
import AVFoundation
import ExpoModulesCore
import onnxruntime_objc

final class UnreadableAudio: Exception, @unchecked Sendable {
  override var code: String { "unreadable_audio" }
  override var reason: String { "This audio file cannot be read" }
}

public class MemoraAudioModule: Module {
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
      let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: format.sampleRate,
        AVNumberOfChannelsKey: format.channelCount,
        AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue
      ]
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 32768) else { throw UnreadableAudio() }
      try FileManager.default.createDirectory(at: outputDir, withIntermediateDirectories: true)
      var results: [String] = []
      for (index, times) in chunks.enumerated() {
        let url = outputDir.appendingPathComponent("\(index).m4a")
        try? FileManager.default.removeItem(at: url)
        // The file is completed when `output` is released, at the end of each turn of the loop.
        let output = try AVAudioFile(forWriting: url, settings: settings, commonFormat: format.commonFormat, interleaved: format.isInterleaved)
        for i in stride(from: 0, to: times.count - 1, by: 2) {
          let end = min(input.length, AVAudioFramePosition(times[i + 1] / 1000 * format.sampleRate))
          input.framePosition = min(input.length, AVAudioFramePosition(times[i] / 1000 * format.sampleRate))
          while input.framePosition < end {
            try input.read(into: buffer, frameCount: AVAudioFrameCount(min(32768, end - input.framePosition)))
            if buffer.frameLength == 0 { break }
            try output.write(from: buffer)
          }
        }
        results.append(url.absoluteString)
      }
      return results
    }
  }

  private func describeVoices(_ url: URL, _ times: [[Double]]) throws -> [[Double]?] {
    guard let bundle = Bundle.main.url(forResource: "MemoraVoice", withExtension: "bundle").flatMap({ Bundle(url: $0) }),
      let model = bundle.path(forResource: "voice", ofType: "onnx"),
      let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)
    else { throw UnreadableAudio() }
    let input = try self.open(url)
    let format = input.processingFormat
    let session = try ORTSession(env: ORTEnv(loggingLevel: .warning), modelPath: model, sessionOptions: nil)
    let outputs = try session.outputNames()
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
        let data = NSMutableData(bytes: samples, length: Int(voice.frameLength) * MemoryLayout<Float>.size)
        let audio = try ORTValue(tensorData: data, elementType: .float, shape: [1, NSNumber(value: voice.frameLength)])
        let result = try session.run(withInputs: ["audio": audio], outputNames: Set(outputs), runOptions: nil)
        guard let numbers = try result[outputs[0]]?.tensorData() as Data? else { return nil }
        return numbers.withUnsafeBytes { $0.bindMemory(to: Float.self).map(Double.init) }
      }
    }
  }

  private func open(_ url: URL) throws -> AVAudioFile {
    guard let file = try? AVAudioFile(forReading: url), file.length > 0 else { throw UnreadableAudio() }
    return file
  }
}
