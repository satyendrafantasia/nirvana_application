import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import client, { errorMessage, renewSession } from '../../api/client';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import { useAuth } from '../../hooks/useAuth';

export type InviteView = {
  /** VALID, USED, EXPIRED, REVOKED or UNAVAILABLE (the spa has an owner or a claim under review) */
  status: string;
  spaName: string;
  city?: string;
  address?: string;
  maskedPhone: string;
  invitedPhone?: string;
  termsVersion: string;
  declaration: string;
  /** Only when signed in: whether this account's verified mobile is the one the invite went to. */
  accountPhoneMatches?: boolean | null;
};

export type Accepted = { claimId: number; spaId: number; spaName: string; status: 'APPROVED' | 'PENDING'; reason?: string };

/** The phone OTP sign-in reads this once to fill in the invited mobile number. */
export const PREFILL_PHONE_KEY = 'nirvana_prefill_phone';

export function closedMessage(status: string) {
  switch (status) {
    case 'USED':
      return 'This invite has already been used. If you claimed this spa, sign in to manage it.';
    case 'EXPIRED':
      return 'This invite has expired. Ask Nirvana partner support for a new one, or claim your spa from its page.';
    case 'REVOKED':
      return 'This invite was withdrawn. Ask Nirvana partner support for a new one.';
    case 'UNAVAILABLE':
      return 'This spa already has an owner account on Nirvana, or a claim for it is being reviewed. If it is yours, contact partner support.';
    default:
      return null;
  }
}

function SpaCard({ view }: { view: InviteView }) {
  return (
    <div className="rounded-2xl border border-primary-100 bg-white p-5">
      <p className="text-xl font-semibold text-primary-900">{view.spaName}</p>
      {(view.address || view.city) && <p className="text-sm text-slate-600">{view.address || view.city}</p>}
      <p className="mt-2 text-sm text-slate-600">Invite sent to the spa’s listed mobile {view.maskedPhone}</p>
    </div>
  );
}

/** Before sign-in: what taking over means, and the ways to sign in or create an account. */
export function SignInChoices({ view, path }: { view: InviteView; path: string }) {
  const next = '?redirect=' + encodeURIComponent(path);
  return (
    <div className="space-y-4">
      <p>
        Customers already book {view.spaName} on Nirvana. Take it over to set your own treatments, prices, hours and photos, and to
        get bookings straight to your phone. It’s free.
      </p>
      <p className="text-sm text-slate-600">
        Sign in with the spa’s mobile number {view.maskedPhone} and you can manage the spa as soon as you confirm. With another
        account, our team checks your claim first.
      </p>
      <div className="flex flex-col gap-3">
        <Link
          className="rounded-xl bg-primary-700 px-5 py-3 text-center text-white"
          to={'/auth/otp' + next}
          onClick={() => {
            try {
              if (view.invitedPhone) sessionStorage.setItem(PREFILL_PHONE_KEY, view.invitedPhone);
            } catch {
              /* private mode: the number is typed instead */
            }
          }}
        >
          Sign in with a code to {view.maskedPhone}
        </Link>
        <Link className="rounded-xl border px-5 py-3 text-center" to={'/owner/signup' + next}>
          Create a free owner account
        </Link>
        <Link className="text-center text-sm underline" to={'/owner/login' + next}>
          Sign in with email and password
        </Link>
      </div>
    </div>
  );
}

/** Signed in: terms consent and a short confirmation. */
export function ConfirmClaim({
  view,
  defaultName,
  pending,
  error,
  onSubmit
}: {
  view: InviteView;
  defaultName: string;
  pending: boolean;
  error?: string;
  onSubmit: (ownerName: string) => void;
}) {
  const [ownerName, setOwnerName] = useState(defaultName);
  const [authorised, setAuthorised] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ownerName.trim() && authorised) onSubmit(ownerName.trim());
      }}
    >
      {view.accountPhoneMatches ? (
        <p className="rounded-xl bg-green-50 p-3 text-sm text-green-900">
          Your account’s mobile matches the spa’s listed number, so you can manage {view.spaName} as soon as you confirm.
        </p>
      ) : (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          This account’s verified mobile isn’t the spa’s listed number ({view.maskedPhone}), so our team will check your claim
          before handing the spa over. To skip the wait, sign out and sign in with a code to {view.maskedPhone}.
        </p>
      )}
      <Input label="Your full name" required maxLength={200} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" required checked={authorised} onChange={(e) => setAuthorised(e.target.checked)} />
        <span>
          {view.declaration}{' '}
          <Link className="underline" to="/terms" target="_blank">
            Read the terms
          </Link>
        </span>
      </label>
      {error && (
        <p role="alert" className="text-rose-700">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending || !authorised || !ownerName.trim()}>
        {pending ? 'Confirming…' : `Confirm and manage ${view.spaName}`}
      </Button>
    </form>
  );
}

export function ClaimDone({ result }: { result: Accepted }) {
  return result.status === 'APPROVED' ? (
    <div className="space-y-4" role="status">
      <h1 className="text-2xl font-semibold text-primary-900">{result.spaName} is yours to manage</h1>
      <p>Start by replacing our starter menu with your treatments and prices, and check your opening hours.</p>
      <Link className="inline-block rounded-xl bg-primary-700 px-5 py-3 text-white" to={'/owner?spa=' + result.spaId}>
        Open your spa workspace
      </Link>
    </div>
  ) : (
    <div className="space-y-4" role="status">
      <h1 className="text-2xl font-semibold text-primary-900">Claim sent for review</h1>
      <p>
        We’ll check that you manage {result.spaName} and email you, usually within one working day. The spa keeps taking
        bookings meanwhile, and booking texts still go to its listed mobile.
      </p>
    </div>
  );
}

/** Where the owner of an imported spa lands from their invite SMS or the booking reply page. */
export default function ClaimInvite() {
  const { token = '' } = useParams();
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const path = '/owner/claim/invite/' + encodeURIComponent(token);
  const invite = useQuery({
    queryKey: ['claim-invite', token, user?.id ?? null],
    enabled: !isLoading,
    retry: false,
    queryFn: async () => (await client.get<InviteView>('/api/public/claim-invites/' + encodeURIComponent(token))).data
  });
  const accept = useMutation({
    mutationFn: async (ownerName: string) =>
      (
        await client.post<Accepted>(`/api/claim-invites/${encodeURIComponent(token)}/accept`, {
          ownerName,
          authorised: true,
          termsVersion: invite.data?.termsVersion
        })
      ).data,
    onSuccess: async (result) => {
      // The account may just have become an owner account; fetch a session that says so.
      if (result.status === 'APPROVED') await renewSession().catch(() => undefined);
    }
  });
  const view = invite.data;
  const closed = view ? closedMessage(view.status) : null;
  return (
    <div className="mx-auto max-w-md space-y-5 px-4 py-8">
      <p className="eyebrow">
        <span /> NIRVANA PARTNERS
      </p>
      {invite.isLoading && <p role="status">Loading your invite…</p>}
      {invite.isError && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
          {errorMessage(invite.error)}
        </p>
      )}
      {accept.data ? (
        <ClaimDone result={accept.data} />
      ) : (
        view && (
          <>
            <h1 className="text-2xl font-semibold text-primary-900">Manage your spa on Nirvana</h1>
            <SpaCard view={view} />
            {closed ? (
              <div className="space-y-3">
                <p className="rounded-xl bg-amber-50 p-4 text-amber-900">{closed}</p>
                <Button variant="secondary" onClick={() => navigate(user ? '/owner' : '/owner/login')}>
                  {user ? 'Go to your workspace' : 'Owner sign in'}
                </Button>
              </div>
            ) : user ? (
              <ConfirmClaim
                view={view}
                defaultName={[user.firstName, user.lastName].filter(Boolean).join(' ')}
                pending={accept.isPending}
                error={accept.isError ? errorMessage(accept.error) : undefined}
                onSubmit={(name) => accept.mutate(name)}
              />
            ) : (
              <SignInChoices view={view} path={path} />
            )}
          </>
        )
      )}
    </div>
  );
}
