import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { errorMessage } from '../../api/client';
import { getAccount } from '../../api/accountApi';
import { DeleteAccount, YourData } from './AccountSettings';

/** Privacy & data: what we keep, what you agreed to, and how to take your data or delete it. */
export default function Privacy() {
  const account = useQuery({ queryKey: ['account'], queryFn: getAccount });
  const a = account.data;
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Privacy &amp; data</h1>
        <p className="text-slate-600">
          Read how Nirvana uses your information in the <Link className="underline" to="/privacy">privacy policy</Link>.
        </p>
      </div>
      {account.isPending && <p role="status">Loading…</p>}
      {account.isError && <p role="alert" className="text-rose-700">{errorMessage(account.error)}</p>}
      {a && (
        <>
          <section className="card space-y-2 p-5" aria-labelledby="choices">
            <h2 id="choices" className="text-xl font-semibold">Your choices</h2>
            <ul className="space-y-1">
              <li>Offers and news by email: <span className="font-medium">{a.marketingOptIn ? 'yes' : 'no'}</span></li>
              <li>Booking updates on WhatsApp: <span className="font-medium">{a.whatsappUpdates ? 'yes' : 'no'}</span></li>
            </ul>
            <p className="text-sm text-slate-600">
              Booking confirmations and reminders are always sent: they're part of the service. Change your choices in{' '}
              <Link className="underline" to="/me/settings">Profile, points &amp; referrals</Link>.
            </p>
          </section>
          <YourData />
          <DeleteAccount account={a} />
        </>
      )}
    </div>
  );
}
