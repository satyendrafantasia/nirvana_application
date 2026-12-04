/// <reference types="node" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import script from '../../../public/staff-push-sw.js?raw';
import portal from './OwnerPortal.tsx?raw';
import BrowserNotifications, { NotificationsPanel, viewFor, type View } from './BrowserNotifications';
import { browserSupport, keyBytes, type Env } from './webPush';

const env = (overrides: Partial<Env> & { userAgent?: string } = {}): Env => ({
  isSecureContext: true,
  navigator: { userAgent: overrides.userAgent ?? 'Mozilla/5.0 (Windows NT 10.0) Chrome/131', serviceWorker: {} },
  hasNotification: true,
  hasPushManager: true,
  standalone: false,
  ...overrides
});
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Version/17.4 Mobile/15E148 Safari/604.1';
const on = { configured: true, publicKey: 'BKey', subscribed: true };
const panel = (view: View, message = '') => renderToStaticMarkup(<NotificationsPanel view={view} message={message} />);

describe('which notification state a device is in', () => {
  it('recognises browsers that can receive pushes with the tab closed', () => {
    expect(browserSupport(env())).toBe('supported');
    expect(browserSupport(env({ isSecureContext: false }))).toBe('insecure');
    expect(browserSupport(env({ hasPushManager: false }))).toBe('unsupported');
  });

  it('sends iPhone users in Safari to the Home Screen first', () => {
    const safariTab = env({ hasPushManager: false, hasNotification: false, userAgent: iphone,
      navigator: { userAgent: iphone, serviceWorker: {} } });
    expect(browserSupport(safariTab)).toBe('ios-home-screen');
    expect(browserSupport({ ...safariTab, hasPushManager: true, hasNotification: true, standalone: true })).toBe('supported');
    // An older iOS opened from the Home Screen still has no push.
    expect(browserSupport({ ...safariTab, standalone: true })).toBe('unsupported');
  });

  it('combines browser support, permission and the server record', () => {
    expect(viewFor('unsupported', null, on)).toBe('unsupported');
    expect(viewFor('supported', 'default')).toBe('loading');
    expect(viewFor('supported', 'granted', { ...on, configured: false })).toBe('not-configured');
    expect(viewFor('supported', 'denied', on)).toBe('denied');
    expect(viewFor('supported', 'default', { ...on, subscribed: false })).toBe('off');
    expect(viewFor('supported', 'default', on)).toBe('off'); // permission was reset in the browser
    expect(viewFor('supported', 'granted', on)).toBe('on');
  });

  it('decodes the server key', () => {
    expect(Array.from(keyBytes('AQID_w'))).toEqual([1, 2, 3, 255]);
  });
});

describe('the notification control', () => {
  it('offers to enable notifications when they are off', () => {
    const html = panel('off');
    expect(html).toContain('Enable notifications');
    expect(html).not.toContain('Send test notification');
  });

  it('offers a test and a way to turn off once enabled', () => {
    const html = panel('on', 'Test notification sent.');
    expect(html).toContain('Notifications are on for this device.');
    expect(html).toContain('Send test notification');
    expect(html).toContain('Turn off on this device');
    expect(html).toContain('Test notification sent.');
    expect(html).not.toContain('Enable notifications');
  });

  it('explains a blocked permission instead of asking again', () => {
    const html = panel('denied');
    expect(html).toContain('blocked for Nirvana');
    expect(html).toContain('site settings');
    expect(html).not.toContain('<button');
  });

  it('explains unsupported browsers, iPhones and missing setup without buttons', () => {
    expect(panel('unsupported')).toContain('Chrome, Edge, Firefox or Safari');
    expect(panel('ios-home-screen')).toContain('Add to Home Screen');
    expect(panel('insecure')).toContain('https');
    expect(panel('not-configured')).toContain('not set up');
    for (const view of ['unsupported', 'ios-home-screen', 'insecure', 'not-configured'] as View[])
      expect(panel(view)).not.toContain('<button');
    expect(panel('error')).toContain('Retry');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('asks for permission only when the button is clicked', () => {
    const requestPermission = vi.fn();
    vi.stubGlobal('Notification', { permission: 'default', requestPermission });
    vi.stubGlobal('PushManager', function PushManager() {});
    vi.stubGlobal('navigator', { userAgent: 'Chrome', serviceWorker: {} });
    vi.stubGlobal('window', { isSecureContext: true, Notification: {}, PushManager: {}, matchMedia: () => ({ matches: false }) });
    const qc = new QueryClient();
    qc.setQueryData(['staff-web-push', '9', 'supported'], { ...on, subscribed: false, endpoint: null });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}><BrowserNotifications spa="9" /></QueryClientProvider>
    );
    expect(html).toContain('Enable notifications');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('is shown to owners and desk staff on the overview', () => {
    expect(portal).toContain("{section === 'overview' && user && (\n                <BrowserNotifications");
  });
});

function worker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const focus = vi.fn().mockResolvedValue(undefined);
  const windows: { url: string; focus: typeof focus }[] = [];
  runInNewContext(script, {
    URL,
    self: {
      addEventListener: listeners.set.bind(listeners),
      skipWaiting: vi.fn(),
      location: { origin: 'https://nirvana-spa.in' },
      registration: { showNotification },
      clients: { claim: vi.fn(), openWindow, matchAll: vi.fn().mockResolvedValue(windows) }
    }
  });
  const push = (data: unknown) => {
    const waits: Promise<unknown>[] = [];
    listeners.get('push')!({ data: { json: () => data }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    return showNotification.mock.calls.at(-1)!;
  };
  const click = async (data: unknown) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get('notificationclick')!({ notification: { data, close: vi.fn() }, waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return { push, click, openWindow, focus, windows };
}

describe('the staff notification service worker', () => {
  const url = '/owner/bookings?spa=4&period=CUSTOM&from=2026-12-05&to=2026-12-05&search=REF123';

  it('shows the booking and opens it in the owner portal', async () => {
    const { push, click, openWindow } = worker();
    const [title, options] = push({ title: 'New booking', body: 'Deep tissue · Sat 5 Dec, 4:30 PM', tag: 'nirvana-booking-42', url });
    expect(title).toBe('New booking');
    expect(options.body).toBe('Deep tissue · Sat 5 Dec, 4:30 PM');
    expect(options.tag).toBe('nirvana-booking-42');
    await click(options.data);
    expect(openWindow).toHaveBeenCalledWith(url);
  });

  it('focuses the portal when the booking is already open', async () => {
    const { push, click, openWindow, focus, windows } = worker();
    windows.push({ url: 'https://nirvana-spa.in' + url, focus });
    await click(push({ title: 'Booking cancelled', url })[1].data);
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('never opens a page outside the owner portal', async () => {
    const { push, click, openWindow } = worker();
    for (const bad of ['https://evil.example/owner/x', '//evil.example/owner', '/admin/users', 'javascript:alert(1)']) {
      await click(push({ title: 'x', url: bad })[1].data);
      expect(openWindow).toHaveBeenLastCalledWith('/owner/bookings');
    }
  });

  it('still shows something when the message cannot be read', () => {
    const { push } = worker();
    const [title, options] = push(null);
    expect(title).toBe('Nirvana booking update');
    expect(options.data.url).toBe('/owner/bookings');
  });
});
