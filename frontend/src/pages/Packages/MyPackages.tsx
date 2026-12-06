import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { myPackages, resumePackage, payForPackage, packagePrice } from '../../api/packageApi';
import { errorMessage } from '../../api/client';
import { EligibleSpas, packageName } from './PackageSpaSearch';
import Button from '../../components/common/Button';
import './MyPackages.css';

const expiryLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function MyPackages() {
  const qc = useQueryClient();
  const owned = useQuery({ queryKey: ['my-packages'], queryFn: myPackages });
  const retry = useMutation({
    mutationFn: async (id: number) => payForPackage(await resumePackage(id)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['my-packages'] });
    }
  });

  return (
    <div className="owned-packages">
      <header className="owned-heading">
        <h1>My Packages</h1>
        <Button as={Link} to="/packages">Browse packages <span aria-hidden="true">↗</span></Button>
      </header>
      <nav className="owned-links" aria-label="Package activity">
        <Link to="/features/package-history">Session history <span aria-hidden="true">→</span></Link>
        <Link to="/features/spa-packages">Packages from individual spas <span aria-hidden="true">→</span></Link>
      </nav>
      {owned.isLoading && <p role="status">Loading your packages…</p>}
      {owned.isError && <div className="owned-message">
        <p role="alert">{errorMessage(owned.error)}</p>
        <Button variant="secondary" onClick={() => void owned.refetch()}>Try again</Button>
      </div>}
      {owned.data?.length === 0 && <div className="owned-message">
        <h2>No packages yet</h2>
        <Link to="/packages">Explore packages</Link>
      </div>}
      {owned.data?.map(p => {
        const pending = p.status === 'PAYMENT_PENDING';
        const active = p.status === 'ACTIVE';
        const usable = active && p.remainingSessions > 0;
        const busy = retry.isPending && retry.variables === p.subscriptionId;
        const status = p.status.toLowerCase().replaceAll('_', ' ');
        return (
          <article className="owned-pass" key={p.subscriptionId} aria-labelledby={'pass-' + p.subscriptionId}>
            <header className="owned-pass-face">
              <span className="owned-status" data-status={p.status}>{status.charAt(0).toUpperCase() + status.slice(1)}</span>
              <h2 id={'pass-' + p.subscriptionId}>{packageName(p)} package</h2>
              <p>Purchase #{p.subscriptionId}</p>
            </header>
            <div className="owned-pass-body">
              <dl className="owned-facts">
                <div>
                  <dt>{active ? 'Sessions remaining' : 'Sessions included'}</dt>
                  <dd>{active ? p.remainingSessions : p.sessions}
                    {active && <small> of {p.sessions}</small>}
                  </dd>
                </div>
                {p.currency && p.amountCents != null && <div>
                  <dt>Package price</dt><dd>{packagePrice(p.amountCents, p.currency)}</dd>
                </div>}
              </dl>
              {p.expiryDate && <p className="owned-note">
                {p.status === 'EXPIRED' ? 'Expired' : 'Expiry date'} · <time dateTime={p.expiryDate}>{expiryLabel.format(new Date(p.expiryDate))}</time>
              </p>}
              {pending && <div className="owned-actions">
                <p className="owned-note">Your sessions become available once payment is verified.</p>
                <Button disabled={retry.isPending} onClick={() => retry.mutate(p.subscriptionId)}>
                  {busy ? 'Checking payment…' : 'Resume purchase'}
                </Button>
              </div>}
              {retry.isError && retry.variables === p.subscriptionId && <p role="alert" className="text-rose-700">{errorMessage(retry.error)}</p>}
              {active && !p.expiryDate && <p className="owned-note">No expiry date</p>}
              {usable && <div className="owned-redemption">
                <p className="owned-note">Select this package at booking checkout to redeem a session.</p>
                <EligibleSpas packageId={p.packageId} />
              </div>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
