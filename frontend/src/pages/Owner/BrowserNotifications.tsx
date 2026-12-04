import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import client, { errorMessage } from '../../api/client';
import { browserSupport, currentSubscription, subscribeBrowser, type Support } from './webPush';

export type View =
  | 'loading'
  | 'error'
  | 'insecure'
  | 'unsupported'
  | 'ios-home-screen'
  | 'not-configured'
  | 'denied'
  | 'off'
  | 'on';

interface Status {
  configured: boolean;
  publicKey: string;
  subscribed: boolean;
}

/** What this device can do, from the browser's support and permission and the server's record. */
export function viewFor(support: Support, permission: NotificationPermission | null, status?: Status): View {
  if (support !== 'supported') return support;
  if (!status) return 'loading';
  if (!status.configured) return 'not-configured';
  if (permission === 'denied') return 'denied';
  return status.subscribed && permission === 'granted' ? 'on' : 'off';
}

const explanations: Record<View, string> = {
  loading: 'Checking this device…',
  error: 'Notification settings could not be loaded.',
  insecure: 'Notifications need a secure (https) connection to Nirvana.',
  unsupported:
    "This browser can't show notifications from Nirvana. Use a recent Chrome, Edge, Firefox or Safari.",
  'ios-home-screen':
    'On iPhone or iPad, add Nirvana to your Home Screen first: tap Share, then "Add to Home Screen". Open Nirvana from the Home Screen and enable notifications there (iOS 16.4 or later).',
  'not-configured': 'Browser notifications are not set up on Nirvana yet.',
  denied:
    "Notifications are blocked for Nirvana in this browser. Allow them in the browser's site settings, then reload this page.",
  off: "Get an alert on this device when a guest books, moves or cancels, even when Nirvana isn't open.",
  on: 'Notifications are on for this device.'
};

const primary = 'rounded-xl bg-primary-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondary = 'rounded-xl border border-primary-700 px-4 py-2 text-sm font-semibold text-primary-800 disabled:opacity-50';

export function NotificationsPanel({
  view,
  busy = false,
  message = '',
  onEnable,
  onTest,
  onDisable,
  onRetry
}: {
  view: View;
  busy?: boolean;
  message?: string;
  onEnable?: () => void;
  onTest?: () => void;
  onDisable?: () => void;
  onRetry?: () => void;
}) {
  return (
    <section className="card p-4 space-y-2" aria-labelledby="browser-notifications-title">
      <h2 id="browser-notifications-title" className="font-semibold">
        Booking notifications on this device
      </h2>
      <p role="status" data-view={view}>
        {explanations[view]}
      </p>
      <div className="flex flex-wrap gap-2">
        {view === 'off' && (
          <button type="button" className={primary} disabled={busy} onClick={onEnable}>
            Enable notifications
          </button>
        )}
        {view === 'on' && (
          <>
            <button type="button" className={secondary} disabled={busy} onClick={onTest}>
              Send test notification
            </button>
            <button type="button" className={secondary} disabled={busy} onClick={onDisable}>
              Turn off on this device
            </button>
          </>
        )}
        {view === 'error' && (
          <button type="button" className={secondary} onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}

const permissionNow = () => ('Notification' in window ? Notification.permission : null);

/** The owner's or desk staff member's notification control for one spa, on this device. */
export default function BrowserNotifications({ spa }: { spa: string }) {
  const support = browserSupport();
  const base = '/api/owner/web-push/spas/' + spa;
  const [permission, setPermission] = useState(permissionNow);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const status = useQuery({
    queryKey: ['staff-web-push', spa, support],
    enabled: support === 'supported',
    retry: false,
    queryFn: async () => {
      const subscription = await currentSubscription();
      const endpoint = subscription?.endpoint ?? null;
      const data = (await client.post<Status>(base + '/status', { endpoint })).data;
      return { ...data, endpoint };
    }
  });
  // Someone who doesn't run this spa (a platform admin looking around) has nothing to set here.
  if (isAxiosError(status.error) && status.error.response?.status === 403) return null;
  const view: View = status.isError ? 'error' : viewFor(support, permission, status.data);

  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setMessage('');
    try {
      const done = await action();
      if (done) setMessage(done);
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
      setPermission(permissionNow());
      void status.refetch();
    }
  }

  const enable = () =>
    run(async () => {
      // Asked only here, on the click: browsers ignore or block prompts that come unasked.
      const answer = await Notification.requestPermission();
      setPermission(answer);
      if (answer !== 'granted')
        return answer === 'denied'
          ? undefined
          : 'Notifications stay off until you allow them when the browser asks.';
      const subscription = await subscribeBrowser(status.data!.publicKey);
      await client.put(base + '/subscription', subscription.toJSON());
      return 'Notifications are on. Send a test to check.';
    });
  const test = () =>
    run(async () => {
      await client.post(base + '/test', { endpoint: status.data?.endpoint });
      return 'Test notification sent. It should appear in a few seconds.';
    });
  const disable = () =>
    run(async () => {
      await client.post(base + '/unsubscribe', { endpoint: status.data?.endpoint });
    });

  return (
    <NotificationsPanel
      view={view}
      busy={busy || status.isFetching}
      message={message}
      onEnable={enable}
      onTest={test}
      onDisable={disable}
      onRetry={() => void status.refetch()}
    />
  );
}
