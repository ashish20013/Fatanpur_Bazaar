import { useEffect, useRef } from 'react';
import { AppState, DeviceEventEmitter, NativeModules } from 'react-native';
import { copiedOtp, otpIn } from '@fb/shared-types';

/** C304 — the login code fills itself: from the SMS (the phone asks once), or from what was copied in WhatsApp. */
type Native = { listen: () => Promise<boolean>; stop: () => void; copiedSince: (since: number) => Promise<string | null> };
const native = NativeModules.FbOtp as Native | undefined;

let sentAt = 0;
let waiting: string | null = null; // the SMS can be here before the code page is

DeviceEventEmitter.addListener('otp.sms', (message: string) => {
  waiting = otpIn(message);
  if (waiting) DeviceEventEmitter.emit('otp.code');
});

/** Call right before the code is asked for. Never fails, and never holds the login up for more than a second. */
export async function expectOtp(): Promise<void> {
  sentAt = Date.now();
  waiting = null;
  if (native) await Promise.race([native.listen().catch(() => false), new Promise((r) => setTimeout(r, 1000))]);
}

export function useOtpFill(onCode: (code: string) => void): void {
  const fill = useRef(onCode);
  fill.current = onCode;
  useEffect(() => {
    const take = (): void => {
      const code = waiting;
      waiting = null;
      if (code) fill.current(code);
    };
    take();
    const sms = DeviceEventEmitter.addListener('otp.code', take);
    let used: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const back = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !native) return;
      // Android lets an app read the clipboard only once its window has the focus
      timer = setTimeout(() => {
        void native.copiedSince(sentAt).then((text) => {
          const code = text ? copiedOtp(text) : null;
          if (!code || code === used) return;
          used = code;
          fill.current(code);
        }, () => undefined);
      }, 500);
    });
    return () => {
      sms.remove();
      back.remove();
      clearTimeout(timer);
      native?.stop();
    };
  }, []);
}
