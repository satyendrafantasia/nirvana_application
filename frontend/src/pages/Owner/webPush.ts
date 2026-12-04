/** Browser side of booking notifications for owners and desk staff (VAPID Web Push). */
export const WORKER_URL = '/staff-push-sw.js';
/** A scope of its own: the worker only handles pushes and never controls the portal's pages. */
export const WORKER_SCOPE = '/staff-push/';

export type Support = 'supported' | 'insecure' | 'ios-home-screen' | 'unsupported';

export interface Env {
  isSecureContext: boolean;
  navigator: { userAgent: string; platform?: string; maxTouchPoints?: number; serviceWorker?: unknown; standalone?: boolean };
  hasNotification: boolean;
  hasPushManager: boolean;
  standalone: boolean;
}

function currentEnv(): Env {
  return {
    isSecureContext: window.isSecureContext,
    navigator,
    hasNotification: 'Notification' in window,
    hasPushManager: 'PushManager' in window,
    standalone:
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
  };
}

const isIos = (n: Env['navigator']) =>
  /iPad|iPhone|iPod/.test(n.userAgent) || (n.platform === 'MacIntel' && (n.maxTouchPoints ?? 0) > 1);

/** Whether this browser can receive notifications with the tab closed, and if not, why. */
export function browserSupport(env: Env = currentEnv()): Support {
  const n = env.navigator;
  if (!env.isSecureContext) return 'insecure';
  if ('serviceWorker' in n && env.hasNotification && env.hasPushManager) return 'supported';
  // Safari on iPhone and iPad (16.4+) offers push only to sites opened from the Home Screen.
  if (isIos(n) && !env.standalone) return 'ios-home-screen';
  return 'unsupported';
}

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array) {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/** This browser's existing push subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(WORKER_SCOPE);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function activeRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(WORKER_URL, { scope: WORKER_SCOPE });
  const worker = registration.installing || registration.waiting;
  if (registration.active || !worker) return registration;
  await new Promise<void>((resolve, reject) => {
    const changed = () => {
      if (worker.state === 'activated') resolve();
      else if (worker.state === 'redundant') reject(new Error('Could not start notifications. Please try again.'));
      else return;
      worker.removeEventListener('statechange', changed);
    };
    worker.addEventListener('statechange', changed);
    changed();
  });
  return registration;
}

/** Subscribes this browser with the server's key, replacing a subscription made with another key. */
export async function subscribeBrowser(publicKey: string): Promise<PushSubscription> {
  const registration = await activeRegistration();
  const key = keyBytes(publicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing && sameKey(existing.options.applicationServerKey, key)) return existing;
  if (existing) await existing.unsubscribe();
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}
