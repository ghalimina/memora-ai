#!/bin/bash
# Builds the speech program for iPhones and for the simulator into one file: build-ios.sh <output folder>. Needs Xcode and CMake.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$1; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
one() {
  cmake -S "$here" -B "$tmp/$1" -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT="$1" -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_DEPLOYMENT_TARGET=16.4 >"$tmp/$1.log" 2>&1 &&
    cmake --build "$tmp/$1" --target memora_speech -j "$(sysctl -n hw.ncpu)" >>"$tmp/$1.log" 2>&1 || { tail -40 "$tmp/$1.log"; return 1; }
  mkdir "$tmp/$1-lib"
  find "$tmp/$1" -name '*.a' -print0 | xargs -0 libtool -static -no_warning_for_no_symbols -o "$tmp/$1-lib/libmemora_speech.a"
}
one iphoneos; one iphonesimulator
rm -rf "$out"; mkdir -p "$out"
xcodebuild -create-xcframework -library "$tmp/iphoneos-lib/libmemora_speech.a" -library "$tmp/iphonesimulator-lib/libmemora_speech.a" -output "$out/memora_speech.xcframework"
