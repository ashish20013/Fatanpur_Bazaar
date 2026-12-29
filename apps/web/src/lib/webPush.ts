/** v2 P15 (C258) — notifications in the browser with the site closed (public/sw.js, Web Push). */
const registration = async (): Promise<ServiceWorkerRegistration | undefined> => navigator.serviceWorker?.getRegistration('/');

export const pushPossible = (): boolean => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function subscription(): Promise<PushSubscription | null> {
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

const bytes = (key: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Call it from a tap: browsers refuse the question otherwise. */
export async function subscribe(key: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: bytes(key) };
  try {
    return await reg.pushManager.subscribe(options);
  } catch (e) {
    // the owner has new keys since: the old subscription is in the way
    const old = await reg.pushManager.getSubscription();
    if (!old) throw e;
    await old.unsubscribe();
    return reg.pushManager.subscribe(options);
  }
}

/** At logout: this browser must not show the next person his notifications. The server drops the address at its next try. */
export async function forgetBrowser(): Promise<void> {
  await subscription()
    .then((s) => s?.unsubscribe())
    .catch(() => undefined);
}
