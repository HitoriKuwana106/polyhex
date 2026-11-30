#!/usr/bin/env bash
# Build the Capacitor debug APK with a real JDK 21.
# Logs everything to .build-apk.log (gitignored, temp).
set -uo pipefail

ROOT="$(pwd)"
LOG="$ROOT/.build-apk.log"
SDK="$LOCALAPPDATA/Android/Sdk"
SDK="${SDK//\\//}"
: > "$LOG"

say() { echo "$@" | tee -a "$LOG"; }

say "== root $ROOT"
say "== sdk  $SDK"

# Gradle/AGP needs an SDK location; the generated project ships no local.properties.
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
mkdir -p "$ROOT/android"
printf 'sdk.dir=%s\n' "$SDK" > "$ROOT/android/local.properties"
say "== local.properties -> $SDK"

# ---------------------------------------------------------------- JDK 21 ----
JAVA21=""
for candidate in "$ROOT/.jdk"/jdk-21* "$ROOT/.jdk/unpack"/jdk-21* "$HOME/.jdks"/jdk-21* "$HOME/.jdks"/openjdk-21*; do
  if [ -x "$candidate/bin/java.exe" ]; then JAVA21="$candidate"; break; fi
done

if [ -z "$JAVA21" ]; then
  say "== no local JDK 21, downloading Temurin 21"
  mkdir -p "$ROOT/.jdk"
  URL="https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse"
  curl -4 -fL --retry 3 --connect-timeout 30 --max-time 900 \
       -o "$ROOT/.jdk/temurin21.zip" "$URL" >>"$LOG" 2>&1
  say "== curl exit $? size $(stat -c%s "$ROOT/.jdk/temurin21.zip" 2>/dev/null || echo none)"
  mkdir -p "$ROOT/.jdk/unpack"
  if command -v unzip >/dev/null 2>&1; then
    unzip -q -o "$ROOT/.jdk/temurin21.zip" -d "$ROOT/.jdk/unpack" >>"$LOG" 2>&1
  else
    tar -xf "$ROOT/.jdk/temurin21.zip" -C "$ROOT/.jdk/unpack" >>"$LOG" 2>&1
  fi
  say "== unpack exit $?"
  for candidate in "$ROOT/.jdk/unpack"/*/; do
    if [ -x "${candidate}bin/java.exe" ]; then JAVA21="${candidate%/}"; fi
  done
  ls -1 "$ROOT/.jdk/unpack" >>"$LOG" 2>&1
fi

if [ -z "$JAVA21" ]; then
  say "!! FAILED: no usable JDK 21"
  exit 10
fi
say "== JAVA_HOME $JAVA21"
"$JAVA21/bin/java.exe" -version >>"$LOG" 2>&1
say "== java exit $?"

export JAVA_HOME="$JAVA21"
export PATH="$JAVA21/bin:$PATH"

# ------------------------------------------------------- SDK platform 35 ----
if [ ! -d "$SDK/platforms/android-35" ]; then
  say "== installing platforms;android-35"
  SDKM="$SDK/cmdline-tools/latest/bin/sdkmanager.bat"
  [ -f "$SDKM" ] || SDKM="$(ls -1 "$SDK"/cmdline-tools/*/bin/sdkmanager.bat 2>/dev/null | head -1)"
  say "== sdkmanager $SDKM"
  "$SDKM" --install "platforms/android-35" </dev/null >>"$LOG" 2>&1
  say "== sdkmanager exit $?"
fi
ls -1 "$SDK/platforms" >>"$LOG" 2>&1

# ------------------------------------------------------------------ build ---
rm -rf "$ROOT/android/app/build/outputs/apk/debug"
cd "$ROOT/android" || exit 11
say "== gradlew assembleDebug (this takes a while)"
./gradlew assembleDebug --no-daemon --console=plain --stacktrace >>"$LOG" 2>&1
BUILD_EXIT=$?
say "== BUILD_EXIT=$BUILD_EXIT"

find "$ROOT/android/app/build/outputs" -name '*.apk' >>"$LOG" 2>&1
ls -la "$ROOT/android/app/build/outputs/apk/debug" >>"$LOG" 2>&1

# ------------------------------------------------------------ adb devices ---
ADB="$SDK/platform-tools/adb.exe"
say "== adb devices"
"$ADB" devices -l >>"$LOG" 2>&1
say "== done"
