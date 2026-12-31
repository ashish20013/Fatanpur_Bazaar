import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Vibration } from 'react-native';
import { api, errText } from '../services/api';
import { onAlert } from '../services/socket';
import { isTest, phone, quietly, type Launch } from '../services/phoneAlerts';
import { openLink } from '../navigation/openLink';
import { launchedForCall } from '../services/callClient';
import { isQuiet } from '@fb/shared-types';
import { useAuth } from './auth';
import { useSettings } from './settings';

/** A job that rings but is taken on its own page: a shop's order, work for a worker, a ride, medicines to bring. */
export interface WorkAlert {
  tag: string;
  title: string;
  body: string;
  link?: string;
  /** only tells, does not ring */
  quiet?: boolean;
  /** a ride that is still looking for a rider: he may say that he is busy */
  ride?: string;
}
/** how long a card rings when the sender did not say */
const RING_SEC = 45;
/** what a phone must ring for (the server's LOUD_KINDS without calls) */
const JOB_KINDS = new Set(['pool', 'incoming_order', 'seller_order', 'worker_offer', 'ride_offer']);

export interface IncomingOrder {
  orderNumber: string;
  customer?: string;
  customerPhone?: string;
  address?: string;
  village?: string | null;
  amount?: string;
  paymentMethod?: string;
  items?: number;
  status?: string;
  placedAt?: string;
  /** ISO. Empty or absent means "until it is answered". */
  expiresAt?: string;
  ringtone?: boolean;
  vibration?: boolean;
}

export interface InfoAlert extends IncomingOrder {
  autoDismissSec?: number;
}

export interface Escalation extends IncomingOrder {
  cause?: string;
  arrangingBy?: string | null;
}

interface AlertState {
  /** The ringing one. Only ever set for a delivery partner. */
  incoming: IncomingOrder | null;
  /** The quiet one, for admins and supervisors. No actions, dismisses itself. */
  info: InfoAlert | null;
  /** An order nobody has taken. */
  escalation: Escalation | null;
  /** a ringing job with its own page */
  work: WorkAlert | null;
  dismissWork: () => void;
  /** A push while the app is open. True = it has its own card, no banner needed. */
  fromPush: (data: Record<string, unknown>, title: string, body: string) => boolean;
  accept: (orderNumber: string) => Promise<void>;
  reject: (orderNumber: string, reason?: string) => Promise<void>;
  dismissIncoming: () => void;
  dismissInfo: () => void;
  dismissEscalation: () => void;
  /** Dev/diagnostic: show a card without waiting for an order. */
  simulate: (o: IncomingOrder) => void;
}

/**
 * Turns a socket payload into an order card, or into nothing.
 *
 * ⚠️ This arrives over a socket, so its shape is a claim rather than a fact. An alert with no
 * order number is not an alert — it is a card the rider cannot act on, with a ringtone attached
 * — so it is dropped rather than rendered half-empty. Every other field is optional and the card
 * simply omits what is missing.
 */
function parseOrder(p: Record<string, unknown>): IncomingOrder | null {
  const orderNumber = typeof p.orderNumber === 'string' ? p.orderNumber.trim() : '';
  if (!orderNumber) return null;
  const str = (k: string): string | undefined => (typeof p[k] === 'string' ? (p[k] as string) : undefined);
  // a push carries text only: '3', '1', '0'
  const num = (k: string): number | undefined => (p[k] === undefined || p[k] === '' || !Number.isFinite(Number(p[k])) ? undefined : Number(p[k]));
  const bool = (k: string): boolean | undefined => (typeof p[k] === 'boolean' ? (p[k] as boolean) : p[k] === '1' ? true : p[k] === '0' ? false : undefined);
  return {
    orderNumber,
    customer: str('customer'),
    customerPhone: str('customerPhone'),
    address: str('address'),
    village: str('village') ?? null,
    amount: str('amount'),
    paymentMethod: str('paymentMethod'),
    items: num('items'),
    status: str('status'),
    placedAt: str('placedAt'),
    expiresAt: str('expiresAt'),
    ringtone: bool('ringtone'),
    vibration: bool('vibration'),
  };
}

const Ctx = createContext<AlertState>({
  incoming: null,
  info: null,
  escalation: null,
  work: null,
  dismissWork: () => undefined,
  fromPush: () => false,
  accept: async () => undefined,
  reject: async () => undefined,
  dismissIncoming: () => undefined,
  dismissInfo: () => undefined,
  dismissEscalation: () => undefined,
  simulate: () => undefined,
});

/**
 * One place that decides what the phone does when an order arrives.
 *
 * ⚠️ The ring and the buzz are started and stopped HERE, not in the screen that draws the card.
 * A screen can be unmounted by navigation, by the app going to the background, or by a re-render,
 * and a ringtone whose stop() lives in a component's cleanup is a ringtone that eventually gets
 * left on. Every path out of an alert — accept, reject, expiry, dismissal, logout, the app being
 * backgrounded — goes through `silence()`.
 *
 * ⚠️ The role split is enforced here too: `incoming` is only ever set for a DELIVERY_BOY, and
 * `info` only for the people who are watching. An admin's phone cannot be made to show an
 * accept button by anything the server sends, because this is the only code that can set it.
 */
export function AlertProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { user, workAs } = useAuth();
  const [incoming, setIncoming] = useState<IncomingOrder | null>(null);
  const [info, setInfo] = useState<InfoAlert | null>(null);
  const [escalation, setEscalation] = useState<Escalation | null>(null);
  const [work, setWork] = useState<WorkAlert | null>(null);
  const workTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** tapped before we knew who is signed in */
  const [launch, setLaunch] = useState<Launch | null>(null);
  const { night } = useSettings();
  const ringing = useRef(false);
  const infoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // C292 — his phone rings for every kind of work he has, whichever panel is open
  const roles = user?.roles ?? [];
  const isRider = roles.includes('DELIVERY_BOY');
  const isWatcher = roles.includes('ADMIN') || roles.includes('SUPERVISOR');

  const silence = useCallback((): void => {
    if (!ringing.current) return;
    ringing.current = false;
    quietly(phone?.stopRinging());
    Vibration.cancel();
    quietly(phone?.cancel());
  }, []);

  const ring = useCallback((withSound: boolean, withBuzz: boolean, loop: boolean): void => {
    if (isQuiet(night)) return; // C293 — the card shows, the phone stays silent
    ringing.current = true;
    if (phone) {
      if (withSound || withBuzz) quietly(phone.startRinging(loop, withBuzz));
      return;
    }
    // No native module (an older build): at least buzz, which JS can do on its own.
    if (withBuzz) Vibration.vibrate(loop ? [0, 600, 400, 600] : [0, 400], loop);
  }, [night]);

  /** Channels have to exist before the first push, so do it once at startup. */
  useEffect(() => {
    quietly(phone?.createChannels());
  }, []);

  const clearExpiry = (): void => {
    if (expiryTimer.current) clearTimeout(expiryTimer.current);
    expiryTimer.current = null;
  };

  const dismissIncoming = useCallback((): void => {
    clearExpiry();
    silence();
    setIncoming(null);
  }, [silence]);

  const dismissInfo = useCallback((): void => {
    if (infoTimer.current) clearTimeout(infoTimer.current);
    infoTimer.current = null;
    silence();
    setInfo(null);
  }, [silence]);

  const dismissEscalation = useCallback((): void => {
    silence();
    setEscalation(null);
  }, [silence]);

  const showIncoming = useCallback(
    (o: IncomingOrder): void => {
      if (!isRider) return; // never on a watcher's phone, whatever arrives
      clearExpiry();
      setIncoming(o);
      if (AppState.currentState === 'active') ring(o.ringtone !== false, o.vibration !== false, true);
      // the app is behind another one or the phone is locked: only Android can show and ring now
      else if (!isQuiet(night)) quietly(phone?.showIncoming({ tag: o.orderNumber, title: 'नया ऑर्डर आया!', body: [o.village, o.amount ? `₹${o.amount}` : ''].filter(Boolean).join(' · '), ringSec: RING_SEC, sound: o.ringtone !== false, takeable: true, data: JSON.stringify(o) }));
      if (o.expiresAt) {
        const ms = new Date(o.expiresAt).getTime() - Date.now();
        if (ms > 0) {
          expiryTimer.current = setTimeout(() => {
            // Expired: stop ringing and take the card away. The order goes back to whoever is
            // still free, and the shop's escalation has already been armed server-side.
            silence();
            setIncoming(null);
          }, ms);
        }
      }
    },
    [isRider, ring, silence, night],
  );

  const dismissWork = useCallback((): void => {
    if (workTimer.current) clearTimeout(workTimer.current);
    workTimer.current = null;
    silence();
    setWork(null);
  }, [silence]);

  const showWork = useCallback(
    (w: WorkAlert): void => {
      if (workTimer.current) clearTimeout(workTimer.current);
      setWork(w);
      if (w.quiet) return;
      ring(true, true, true);
      // the card stays until he presses something; the noise does not
      workTimer.current = setTimeout(silence, RING_SEC * 1000);
    },
    [ring, silence],
  );

  const showInfoAlert = useCallback(
    (o: InfoAlert): void => {
      if (!isWatcher) return;
      if (infoTimer.current) clearTimeout(infoTimer.current);
      setInfo(o);
      ring(o.ringtone !== false, o.vibration !== false, false);
      const sec = o.autoDismissSec && o.autoDismissSec > 0 ? o.autoDismissSec : 10;
      infoTimer.current = setTimeout(() => {
        silence();
        setInfo(null);
      }, sec * 1000);
    },
    [isWatcher, ring, silence],
  );

  // ── socket: the path that works while the app is open ──
  useEffect(() => {
    if (!user) return;
    const offs = [
      onAlert('alert.incoming_order', (p) => {
        const o = parseOrder(p);
        if (o) showIncoming(o);
      }),
      onAlert('alert.order_info', (p) => {
        const o = parseOrder(p);
        if (o) showInfoAlert({ ...o, autoDismissSec: typeof p.autoDismissSec === 'number' ? p.autoDismissSec : undefined });
      }),
      onAlert('alert.order_unassigned', (p) => {
        if (!isWatcher) return;
        const o = parseOrder(p);
        if (!o) return;
        setEscalation({ ...o, cause: typeof p.cause === 'string' ? p.cause : undefined, arrangingBy: typeof p.arrangingBy === 'string' ? p.arrangingBy : null });
        ring(o.ringtone !== false, o.vibration !== false, false);
      }),
      onAlert('alert.escalation.resolved', (p) => {
        const orderNumber = typeof p.orderNumber === 'string' ? p.orderNumber : '';
        if (!orderNumber) return;
        setEscalation((e) => (e && e.orderNumber === orderNumber ? null : e));
        quietly(phone?.cancelOne(orderNumber));
        setIncoming((i) => {
          if (i && i.orderNumber === orderNumber) {
            silence();
            return null;
          }
          return i;
        });
      }),
      onAlert('alert.escalation.arranging', (p) => {
        const orderNumber = typeof p.orderNumber === 'string' ? p.orderNumber : '';
        const arrangingBy = typeof p.arrangingBy === 'string' ? p.arrangingBy : null;
        if (!orderNumber) return;
        setEscalation((e) => (e && e.orderNumber === orderNumber ? { ...e, arrangingBy } : e));
      }),
      // Somebody else took it — stop ringing this phone at once.
      onAlert('pool.order.gone', (p) => {
        const orderNumber = typeof p.orderNumber === 'string' ? p.orderNumber : '';
        if (!orderNumber) return;
        quietly(phone?.cancelOne(orderNumber));
        setIncoming((i) => {
          if (i && i.orderNumber === orderNumber) {
            silence();
            return null;
          }
          return i;
        });
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [user, showIncoming, showInfoAlert, isWatcher, ring, silence]);

  const fromPush = useCallback(
    (data: Record<string, unknown>, title: string, body: string): boolean => {
      if (!JOB_KINDS.has(String(data.kind ?? ''))) return false;
      const link = typeof data.link === 'string' ? data.link : undefined;
      const tag = String(data.orderNumber ?? data.rideNumber ?? link ?? title);
      if (isTest(tag)) return true; // the phone itself rings for a test
      const o = String(data.actions ?? '').includes('ACCEPT') && isRider ? parseOrder(data) : null;
      if (!o) showWork({ tag, title, body, link, ...(data.kind === 'ride_offer' && data.rideNumber && data.taken !== '1' ? { ride: String(data.rideNumber) } : {}) });
      // two pushes and the live connection may all tell of one order
      else if (incoming?.orderNumber !== o.orderNumber && !(o.expiresAt && new Date(o.expiresAt).getTime() <= Date.now())) showIncoming(o);
      return true;
    },
    [incoming, isRider, showIncoming, showWork],
  );

  // ── he opened the app from a ringing notification (or Android did, over the lock screen) ──
  useEffect(() => {
    const look = (): void => {
      if (!phone) return;
      void phone
        .takeLaunch()
        .then((l) => {
          if (l?.callId) launchedForCall(l.callId, l.action === 'ANSWER');
          else if (l) setLaunch(l);
          // he is in the app: whatever rings outside may stop
          else quietly(phone?.cancel());
        })
        .catch(() => undefined);
    };
    look();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') look();
    });
    return () => sub.remove();
  }, []);

  /*
   * Going to the background stops the sound.
   *
   * ⚠️ Not the alert — the notification the native side posted is what carries it from here, and
   * that one has the system's own sound and its own buttons. What must not happen is two things
   * ringing at once, or this app's MediaPlayer playing on from a process the rider has left.
   */
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') silence();
    });
    return () => sub.remove();
  }, [silence]);

  /** Logging out must never leave a phone ringing about somebody else's order. */
  useEffect(() => {
    if (!user) {
      clearExpiry();
      if (infoTimer.current) clearTimeout(infoTimer.current);
      silence();
      setIncoming(null);
      setInfo(null);
      setEscalation(null);
      setWork(null);
    }
  }, [user, silence]);

  const accept = useCallback(
    async (orderNumber: string): Promise<void> => {
      // Silence FIRST: the server call can take a second on a village connection, and a phone
      // that keeps screaming after the rider has pressed accept is the complaint everyone has
      // about these apps.
      dismissIncoming();
      try {
        await api.post(`/delivery/claim/${orderNumber}`, {});
        if (user?.role !== 'DELIVERY_BOY') await workAs('DELIVERY_BOY').catch(() => undefined); // the parcel is on the rider's screens
      } catch (e) {
        // the card is gone by now, and from the lock screen there never was one
        setWork({ tag: orderNumber, title: `ऑर्डर ${orderNumber} नहीं मिला`, body: errText(e), quiet: true });
        throw e;
      }
    },
    [dismissIncoming, user?.role, workAs],
  );

  const reject = useCallback(
    async (orderNumber: string, reason = ''): Promise<void> => {
      dismissIncoming();
      await api.post(`/delivery/decline/${orderNumber}`, { reason });
    },
    [dismissIncoming],
  );

  useEffect(() => {
    if (!launch || !user) return;
    setLaunch(null);
    quietly(phone?.cancel());
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(launch.data || '{}') as Record<string, unknown>;
    } catch {
      /* an entry without details still opens the app */
    }
    const link = typeof data.link === 'string' ? data.link : undefined;
    if (isTest(launch.tag)) return;
    if (launch.action === 'ACCEPT' && launch.tag && isRider) {
      void accept(launch.tag).catch(() => undefined);
      openLink(link);
    } else if (launch.action === 'OPEN' && !(isRider && String(data.actions ?? '').includes('ACCEPT'))) openLink(link);
    // the lock screen opened us: same card, still ringing. (A rider who tapped also gets the card: he has to say yes or no.)
    else if (!fromPush({ kind: 'incoming_order', ...data }, launch.title ?? '', launch.body ?? '')) openLink(link);
  }, [launch, user, isRider, accept, fromPush]);

  const value = useMemo<AlertState>(
    () => ({ incoming, info, escalation, work, dismissWork, fromPush, accept, reject, dismissIncoming, dismissInfo, dismissEscalation, simulate: showIncoming }),
    [incoming, info, escalation, work, dismissWork, fromPush, accept, reject, dismissIncoming, dismissInfo, dismissEscalation, showIncoming],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAlerts(): AlertState {
  return useContext(Ctx);
}
