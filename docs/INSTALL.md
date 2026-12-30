# Install

## Use the app

- **Android:** open the APK on the phone. Android asks for permission to install from this source. Allow it once.
- **iPhone:** a build for real iPhones needs an Apple Developer account. Without one, use the simulator build on a Mac: unzip it, start a simulator, and drag the app onto it.

On first use: create an account or sign in, agree to processing, then press **Record**.

## Build it from the source

You need Node 24 and Git. Set up the server first by following "Set it up" in the [README](../README.md).

### Android, on your own computer

You need JDK 17 and the Android SDK with `platforms/android-37.0`, `build-tools/37.0.0`, `cmake/3.22.1` and `ndk/27.1.12297006`.

On Windows, put the project in a short folder such as `C:\mb`. Long paths break the native build.

```
cd apps/mobile
cp .env.example .env        # fill in the three values
npm ci
npx expo prebuild --platform android
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The APK is in `android/app/build/outputs/apk/release/`. This build is signed with a test key. It is fine for testing and not for Google Play.

### Android, without a computer that can build it

Start the `android-release` workflow on Codemagic, from the same [codemagic.yaml](../codemagic.yaml) as iPhone. It makes an APK signed with a test key.

### Android, for the store

`npx eas-cli build --profile production -p android` makes a signed AAB. EAS keeps the signing key.

### iOS

Codemagic builds it from [codemagic.yaml](../codemagic.yaml). The README has the steps.

| Workflow | What it makes |
| --- | --- |
| `ios-simulator` | The app for the iPhone simulator on a Mac |
| `ios-release` | The production app for real iPhones, unsigned. It cannot be installed or sent to the App Store until it is signed with an Apple Developer account |

## Check that it works

1. Sign in and record one minute. Lock the phone halfway through.
2. Wait for the notes. The session should say that its audio was deleted.
3. Open a decision or a task and follow it to its sentence.
4. Ask about something that was said, then about something that was not. The second must answer that it was not found.
5. Switch workspace. Nothing from the first one should appear.
6. Connect Claude with [MCP_SETUP.md](MCP_SETUP.md).
