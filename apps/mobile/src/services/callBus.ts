/** v2 P6b — any button can ask the call layer (mounted once, at the app root) to start a call. */
/** v2 P9d-3 — `consultNumber`: the video call of a doctor consultation. */
export type CallTarget = { conversationId: number } | { userId: number } | { consultNumber: string };
type Fn = (t: CallTarget) => void;
let listener: Fn | null = null;
export function onCallRequest(fn: Fn): () => void {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}
export function startCall(t: CallTarget): void {
  listener?.(t);
}
