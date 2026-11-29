import { useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../../components/common/Button';
import { useAuth } from '../../hooks/useAuth';
import { isOps } from '../../auth/roles';
import { useSpaList, type PickedSpa } from '../../components/admin/SpaPicker';

const kyc = (s: PickedSpa) =>
  s.suspended ? ['Suspended', 'text-rose-700']
    : s.active && s.verified ? ['Live', 'text-emerald-700']
      : s.kycStatus === 'REJECTED' ? ['Verification rejected', 'text-rose-700']
        : s.kycRequestedAt ? ['Waiting for verification', 'text-amber-700'] : ['Not submitted for verification', 'text-slate-600'];

/** One spa and the places its profile is edited. */
export function SpaProfileCard({ spa }: { spa: PickedSpa }) {
  const [text, tone] = kyc(spa);
  const q = `?spa=${spa.id}`;
  return (
    <li className="card space-y-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link className="text-lg font-semibold hover:underline" to={`/spas/${spa.id}`}>{spa.name}</Link>
          <p className="text-sm text-slate-600">{[spa.city, `#${spa.id}`, spa.ratingCount ? `★ ${Number(spa.rating).toFixed(1)} (${spa.ratingCount})` : null].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`text-sm font-medium ${tone}`}>{text}</span>
      </div>
      {spa.kycStatus === 'REJECTED' && spa.kycRejectedReason && <p className="text-sm text-rose-700">Why: {spa.kycRejectedReason}</p>}
      <div className="flex flex-wrap gap-2 text-sm">
        <Link className="rounded-lg border px-3 py-1 hover:border-primary-700" to={`/owner/settings${q}`}>Details &amp; hours</Link>
        <Link className="rounded-lg border px-3 py-1 hover:border-primary-700" to={`/owner/services${q}`}>Treatments &amp; prices</Link>
        <Link className="rounded-lg border px-3 py-1 hover:border-primary-700" to={`/owner/photos${q}`}>Photos</Link>
        <Link className="rounded-lg border px-3 py-1 hover:border-primary-700" to={`/owner/packages${q}`}>Packages</Link>
        <Link className="rounded-lg border px-3 py-1 hover:border-primary-700" to={`/owner/onboarding${q}`}>Verification</Link>
      </div>
    </li>
  );
}

/** Spa profiles: every spa (for the platform team) or your spas (for an owner), with where to edit each part. */
export default function SpaProfiles() {
  const { user } = useAuth();
  const team = isOps(user?.roles);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [kycFilter, setKycFilter] = useState('');
  const list = useSpaList(q, kycFilter || undefined);
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Spa profiles</h1>
          <p className="text-slate-600">{team ? 'Find a spa and open the part of its profile to change.' : 'Your spas and where to edit each part.'}</p>
        </div>
        <Button as={Link} to="/owner/onboarding" variant="secondary">Register a new spa</Button>
      </div>
      {team && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
          <input className="min-w-0 flex-1 rounded-xl border px-3 py-2" aria-label="Find a spa" placeholder="Spa name, city or ID" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <select className="rounded-xl border px-3 py-2" aria-label="Verification" value={kycFilter} onChange={(e) => setKycFilter(e.target.value)}>
            <option value="">Any status</option><option value="WAITING">Waiting for verification</option>
            <option value="APPROVED">Verified</option><option value="REJECTED">Rejected</option>
          </select>
          <Button type="submit">Find</Button>
        </form>
      )}
      {list.isPending && <p role="status">Loading spas…</p>}
      {list.data?.length === 0 && <p className="card p-6 text-slate-600">{team ? 'No spa matches.' : "You don't have a spa yet."}</p>}
      <ul className="space-y-3">{list.data?.map((s) => <SpaProfileCard key={s.id} spa={s} />)}</ul>
    </div>
  );
}
