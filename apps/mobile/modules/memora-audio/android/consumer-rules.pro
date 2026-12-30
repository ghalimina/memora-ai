# Called by name from native code.
-keep class ai.onnxruntime.** { *; }
-keepclasseswithmembernames class ai.memora.audio.** { native <methods>; }
