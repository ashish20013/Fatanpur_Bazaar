/** v2 P6b — any button can ask the (lazy, logged-in only) call layer to start a call. */
export type CallTarget = { conversationId: number } | { userId: number };
export const CALL_EVENT = 'fb:call';
export function startCall(target: CallTarget): void {
  window.dispatchEvent(new CustomEvent<CallTarget>(CALL_EVENT, { detail: target }));
}
