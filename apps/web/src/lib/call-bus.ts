/** v2 P6b — any button can ask the (lazy, logged-in only) call layer to start a call. */
/** v2 P9d-3 — `consultNumber`: the video call of a doctor consultation. */
export type CallTarget = { conversationId: number } | { userId: number } | { consultNumber: string };
export const CALL_EVENT = 'fb:call';

/**
 * The call layer is loaded lazily: a tap that comes before it has mounted would be lost. The request waits here
 * (10 s at most) and the layer takes it when it mounts.
 */
let pending: { target: CallTarget; at: number } | null = null;
export function takePendingCall(): CallTarget | null {
  const p = pending;
  pending = null;
  return p && Date.now() - p.at < 10_000 ? p.target : null;
}
export function startCall(target: CallTarget): void {
  pending = { target, at: Date.now() };
  window.dispatchEvent(new CustomEvent<CallTarget>(CALL_EVENT, { detail: target }));
}
