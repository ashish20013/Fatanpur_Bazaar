/** v2 P6b — any button can ask the call layer (mounted once, at the app root) to start a call. */
export type CallTarget = { conversationId: number } | { userId: number };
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
