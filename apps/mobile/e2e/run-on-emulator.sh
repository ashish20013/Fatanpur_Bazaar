#!/usr/bin/env bash
# CI (GitHub Actions) me emulator ke andar chalta hai: APK install → native jaanch → Maestro flows → saar (summary).
# Local chalana ho: emulator chalu karke  APK=path/to/app.apk OTP=… PHONE=… RIDER_PHONE=… bash run-on-emulator.sh
set -uo pipefail
APK=${APK:?APK path do}
OUT=${OUT:-e2e-out}
PKG=com.fatanpurbazaar.app
FLOWS=$(dirname "$0")/flows
mkdir -p "$OUT/shots"
SUMMARY=$OUT/summary.md   # workflow ise Job Summary + commit comment dono me daalta hai
fail=0
row() { echo "| $1 | $2 | $3 |" >> "$SUMMARY"; }

{ echo "## Mobile E2E (Android ${ANDROID_API:-?} emulator)"; echo; echo "| Jaanch | Nateeja | Note |"; echo "|---|---|---|"; } >> "$SUMMARY"

adb wait-for-device
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
# Fatanpur Bazaar ke paas GPS (emulator ka mock fix). App taaza fix maangta hai (maximumAge 0), isliye ek baar ka
# fix kaafi nahi — poore run me har 2 second naya fix bhejo.
( while true; do adb emu geo fix 81.9540 25.7420 >/dev/null 2>&1; sleep 2; done ) &
GEO_PID=$!
trap 'kill $GEO_PID 2>/dev/null' EXIT

# 1) Upgrade jaanch (sirf jab purana APK diya ho): purana install → login → naya upar se → login bana rahe.
if [[ -n ${OLD_APK:-} && -n ${OTP:-} ]]; then
  adb install -r "$OLD_APK" >/dev/null && \
  maestro test -e PHONE="$PHONE" -e OTP="$OTP" "$FLOWS/02-customer-login.yaml" --test-output-dir "$OUT/old" >"$OUT/old.log" 2>&1
  r1=$?
  adb install -r "$APK" >/dev/null
  r2=$?
  maestro test "$(dirname "$0")/upgrade/still-logged-in.yaml" --test-output-dir "$OUT/upgrade" >"$OUT/upgrade.log" 2>&1
  r3=$?
  if [[ $r1 -eq 0 && $r2 -eq 0 && $r3 -eq 0 ]]; then row "Purane APK ke upar install → login bana raha" "✅" ""; else row "Purane APK ke upar install → login bana raha" "❌" "old=$r1 install=$r2 check=$r3"; fail=1; fi
else
  adb install -r "$APK" >/dev/null || { row "APK install" "❌" ""; echo "install fail"; exit 1; }
  row "APK install" "✅" "$(du -h "$APK" | cut -f1)"
fi

# Neeche ke teen button (◁ ○ □) wala phone — sabse zyada jagah yahi leta hai, kuch inke peeche nahi jaana chahiye
adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton >/dev/null 2>&1; sleep 3
adb logcat -c
run_flow() { # name file [env...]
  local name=$1 file=$2; shift 2
  local slug; slug=$(tr ' ' '-' <<<"${name%% *}-$(basename "$file" .yaml | cut -d- -f2-)")   # e.g. 02-customer-login (space nahi)
  if maestro test "$@" "$file" --test-output-dir "$OUT/$slug" >"$OUT/$slug.log" 2>&1; then row "$name" "✅" ""
  else
    # What was on the screen when it failed (visible texts, scrubbed later with the rest) — the artifact
    # is not readable from the commit, so the table carries enough to see the reason.
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$OUT/$slug-screen.xml" >/dev/null 2>&1
    local seen; seen=$(grep -oE 'text="[^"]+"' "$OUT/$slug-screen.xml" 2>/dev/null | sed 's/text="//; s/"$//' | grep -vE '^[0-9 +]{6,}$' | head -12 | tr '\n' '·' | cut -c1-300)
    row "$name" "❌" "$(grep -m1 -E 'FAILED|Assertion|not found|Element' "$OUT/$slug.log" | cut -c1-120) — screen: ${seen:-?}"; fail=1
  fi
}
run_flow "01 guest home + buy → login" "$FLOWS/01-guest-home.yaml"
run_flow "05 edges: search, care box, page" "$FLOWS/05-edges.yaml"
if [[ -n ${OTP:-} ]]; then
  run_flow "02 customer login" "$FLOWS/02-customer-login.yaml" -e PHONE="$PHONE" -e OTP="$OTP"
  run_flow "03 GPS (Fused) on address form" "$FLOWS/03-gps-address.yaml"
  [[ -n ${RIDER_PHONE:-} ]] && run_flow "04 rider panel" "$FLOWS/04-rider-panel.yaml" -e RIDER_PHONE="$RIDER_PHONE" -e OTP="$OTP"
  # C304 — asli SMS: code page khula, emulator ko SMS bheja, phone ka apna sawaal, phir code khud bhara. Code nakli hai, login nahi hota.
  if maestro test -e PHONE="$PHONE" "$FLOWS/06-otp-page.yaml" --test-output-dir "$OUT/06-otp-page" >"$OUT/06-otp-page.log" 2>&1; then
    adb emu sms send 56161234 "246810 is your OTP for login. Valid for 5 minutes." >/dev/null
    run_flow "06 OTP from an SMS" "$FLOWS/06-otp-sms.yaml"
    # WhatsApp ka "Copy code": code clipboard me, app se bahar jaakar wapas
    adb shell input keycombination 113 29; adb shell input keycombination 113 52; sleep 1
    run_flow "06 OTP box is empty again" "$FLOWS/06-otp-empty.yaml"
    adb shell input keyevent KEYCODE_HOME; sleep 2
    adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 3
    run_flow "06 OTP from the clipboard" "$FLOWS/06-otp-copied.yaml"
  else row "06 OTP page" "❌" "$(grep -m1 -E 'FAILED|Assertion|not found|Element' "$OUT/06-otp-page.log" | cut -c1-120)"; fail=1; fi
else
  row "02–04 login flows" "⏭️" "GitHub secret FB_TEST_OTP nahi hai"
fi

# 2) Native jaanch — Kotlin code New Architecture par chala ya nahi.
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 5
CH=$(adb shell dumpsys notification 2>/dev/null)
for c in urgent_orders orders fatanpur_orders; do
  if grep -q "mId='$c'" <<<"$CH"; then row "Notification channel $c" "✅" ""; else row "Notification channel $c" "❌" "native channel nahi bana"; fail=1; fi
done
adb logcat -d -b crash > "$OUT/crash.log" 2>/dev/null
if [[ -s $OUT/crash.log ]]; then row "Crash log" "❌" "$(grep -m1 -E 'Exception|Error' "$OUT/crash.log" | cut -c1-120)"; fail=1; else row "Crash log" "✅" "koi crash nahi"; fi
adb logcat -d -s ReactNativeJS:E AndroidRuntime:E > "$OUT/errors.log" 2>/dev/null
n=$(grep -c ' E ' "$OUT/errors.log" || true)
row "JS/Android errors (logcat)" "$([[ $n -eq 0 ]] && echo ✅ || echo ⚠️)" "$n line"

find "$OUT" -name '*.png' -exec cp {} "$OUT/shots/" \; 2>/dev/null
echo >> "$SUMMARY"; [[ $fail -eq 0 ]] && echo "**Sab pass.**" >> "$SUMMARY" || echo "**Kuch fail — artifacts me screenshot + log.**" >> "$SUMMARY"
exit $fail
