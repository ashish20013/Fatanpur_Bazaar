#!/usr/bin/env bash
# CI: ek release APK (sirf x86_64 — emulator ke liye, jaldi) banata hai, staging API ki taraf.
#   build-apk.sh <apps/mobile folder> <out.apk>
# Signing key aur google-services.json workflow $RUNNER_TEMP me rakhta hai; repo me kuch nahi likha jaata.
set -euo pipefail
APP=$(cd "$1" && pwd); OUT=$2
cd "$APP"
cat > .env <<ENV
API_BASE_URL=https://staging-api.fatanpurbazaar.com
SOCKET_PATH=/socket
SUPPORT_PHONE=
SITE_URL=https://staging.fatanpurbazaar.com
ENV
cp "$RUNNER_TEMP/ci.keystore" android/app/debug.keystore
cp "$RUNNER_TEMP/google-services.json" android/app/google-services.json
# shared-types (app isse file: dependency se leta hai) ko build chahiye — root workspace se.
(cd ../.. && npm ci --no-audit --no-fund >/dev/null && npm run build:types >/dev/null)
if [ -f package-lock.json ] && npm ci --no-audit --no-fund; then :; else npm install --no-audit --no-fund; fi
cd android
./gradlew --no-daemon -q assembleRelease -PreactNativeArchitectures=x86_64 -Dorg.gradle.jvmargs="-Xmx4g -XX:MaxMetaspaceSize=1g"
cp app/build/outputs/apk/release/app-release.apk "$OUT"
ls -la "$OUT"
