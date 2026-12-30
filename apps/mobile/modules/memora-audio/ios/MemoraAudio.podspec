require 'digest'
require 'fileutils'
require 'tmpdir'

# Microsoft's own pod cannot be downloaded: since November 2026 its server answers with a wrong certificate
# (https://github.com/microsoft/onnxruntime/issues/34408). Microsoft's NuGet package holds the same library.
ONNX_VERSION = '1.20.0' unless defined?(ONNX_VERSION)
ONNX_SHA256 = '36dbafacb1bc532e92d02371bd70582a61105872561fc9982314854d1c7ebf72' unless defined?(ONNX_SHA256)
onnx = File.join(__dir__, 'onnxruntime')
unless File.exist?(File.join(onnx, ONNX_VERSION))
  Dir.mktmpdir do |tmp|
    file, inner = File.join(tmp, 'package.zip'), 'runtimes/ios/native/onnxruntime.xcframework.zip'
    url = "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/#{ONNX_VERSION}/microsoft.ml.onnxruntime.#{ONNX_VERSION}.nupkg"
    system('curl', '-fsSL', '--retry', '3', '-o', file, url) || raise('ONNX Runtime could not be downloaded')
    raise 'The ONNX Runtime download is not the expected file' unless Digest::SHA256.file(file).hexdigest == ONNX_SHA256
    system('unzip', '-q', file, inner, 'LICENSE', '-d', tmp) || raise('ONNX Runtime could not be opened')
    FileUtils.rm_rf(onnx)
    FileUtils.mkdir_p(onnx)
    system('unzip', '-q', File.join(tmp, inner), '-d', onnx) || raise('ONNX Runtime could not be opened')
    FileUtils.cp(File.join(tmp, 'LICENSE'), onnx)
    FileUtils.touch(File.join(onnx, ONNX_VERSION)) # written last, so a broken download is tried again
  end
end

# The speech model's program, built from ../speech. Built again only when that source changes.
speech = File.join(__dir__, '..', 'speech')
built = File.join(__dir__, 'speech')
source = Digest::SHA256.hexdigest(Dir.glob(File.join(speech, '**', '*')).select { |f| File.file?(f) }.sort.map { |f| Digest::SHA256.file(f).hexdigest }.join)
unless File.exist?(File.join(built, source))
  system('which', 'cmake', out: File::NULL) || raise('CMake is needed for the speech model: brew install cmake')
  system('bash', File.join(speech, 'build-ios.sh'), built) || raise('The speech program could not be built')
  FileUtils.touch(File.join(built, source))
end

Pod::Spec.new do |s|
  s.name           = 'MemoraAudio'
  s.version        = '1.0.0'
  s.summary        = 'Measures and cuts audio files'
  s.description    = 'Measures and cuts audio files'
  s.author         = 'MEMORA AI'
  s.homepage       = 'https://example.com'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.vendored_frameworks = 'onnxruntime/onnxruntime.xcframework', 'speech/memora_speech.xcframework'
  s.libraries      = 'c++'
  s.weak_frameworks = 'CoreML'
  s.resource_bundles = { 'MemoraVoice' => ['model/voice.onnx'] }
  s.source_files   = '*.{h,mm,swift}'
  s.public_header_files = 'MemoraVoice.h', 'MemoraSpeech.h'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule', 'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20' }
end
