'use client';

import { useEffect, useState } from 'react';
import { autoSay, hush, setAutoSay } from '@/lib/say';

/** v2 P11c — "speak on every page by itself", kept on this device (the voice belongs to the phone, not to the account). */
export function GuideSwitch({ label, help }: { label: string; help: string }): React.ReactNode {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(autoSay()), []);
  return (
    <label className="fb-card flex min-h-12 cursor-pointer items-center gap-3 p-3">
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-ink">{label}</span>
        <span className="block text-base text-ink-2">{help}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="h-6 w-6 accent-em-700"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          setAutoSay(e.target.checked);
          if (!e.target.checked) hush();
        }}
      />
    </label>
  );
}
