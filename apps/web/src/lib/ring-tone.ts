'use client';

/** v2 P12b — the ring you hear (made here, no sound file): `in` = somebody calls you, `out` = it rings at the other end. */
let ctx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function beep(freqs: number[], at: number, len: number, loud: number): void {
  if (!ctx) return;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(loud, at + 0.03);
  g.gain.setValueAtTime(loud, at + len - 0.05);
  g.gain.linearRampToValueAtTime(0, at + len);
  g.connect(ctx.destination);
  for (const f of freqs) {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(g);
    o.start(at);
    o.stop(at + len);
  }
}

export function ring(kind: 'in' | 'out' | null): void {
  if (timer) clearInterval(timer);
  timer = null;
  if (!kind) return void ctx?.suspend().catch(() => undefined);
  try {
    ctx ??= new AudioContext();
    void ctx.resume().catch(() => undefined); // silent until the person has touched the page once: a browser rule
    const once = (): void => {
      if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      if (kind === 'in') [0, 0.45].forEach((d) => beep([880, 1108], t + d, 0.35, 0.18));
      else beep([425], t, 1, 0.05);
    };
    once();
    timer = setInterval(once, kind === 'in' ? 1600 : 3500);
  } catch {
    // no audio here: the bar on the screen is enough
  }
}
