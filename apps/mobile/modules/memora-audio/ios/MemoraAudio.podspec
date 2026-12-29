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
  s.dependency 'onnxruntime-objc', '1.20.0'
  s.resource_bundles = { 'MemoraVoice' => ['model/voice.onnx'] }
  s.source_files   = '**/*.{h,m,mm,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
