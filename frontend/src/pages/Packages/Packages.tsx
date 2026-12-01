import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CatalogPackage, listPackages, startPackage, payForPackage } from '../../api/packageApi';
import { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';
import {
  Benefits,
  ICONS,
  PlanCard,
  PlanGrid,
  Questions,
  Steps,
  StickyActions,
  SubHeading,
  TermsCard,
  ValidityList,
  formatPrice
} from '../../components/packages/PlanParts';
import { nirvanaPlans } from '../../components/spa/SpaPackages';
import { EligibleSpas, PackageSpaSearch } from './PackageSpaSearch';
export { EligibleSpas, PackageSpaSearch, SpaMatches } from './PackageSpaSearch';

/** Nirvana's own packages: sessions that can be used at many spas, bought once. */
export default function Packages() {
  const catalog = useQuery({
    queryKey: ['packages'],
    queryFn: () => listPackages(),
    staleTime: 5 * 60_000
  });
  const [selected, setSelected] = useState<CatalogPackage>();
  const [success, setSuccess] = useState<{ id: number; message: string }>();
  const feedback = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (selected || success) {
      feedback.current?.focus({ preventScroll: true });
      feedback.current?.scrollIntoView({ block: 'center' });
    }
  }, [selected, success]);
  const qc = useQueryClient();
  const { user } = useAuth();
  const navigate = useNavigate();
  const buy = useMutation({
    mutationFn: async (p: CatalogPackage) => payForPackage(await startPackage(p.id)),
    onSuccess: (p, item) => {
      setSelected(undefined);
      setSuccess({
        id: item.id,
        message: `Your ${p.packageType.toLowerCase().replaceAll('_', ' ')} package is ${p.status.toLowerCase()}.`
      });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['my-packages'] });
    }
  });
  const packages = catalog.data || [];
  // Buying goes through the review step below, from the catalog row behind each card.
  const plans = nirvanaPlans(packages, (id) => () => startPackage(id), false);
  const byKey = new Map(packages.map((p) => [`nirvana-${p.id}`, p]));
  const featured = plans.find((p) => p.highlighted) || plans[0];
  const widest = Math.max(0, ...packages.map((p) => p.eligibleSpaCount));
  const choose = (p: CatalogPackage, button?: HTMLButtonElement | null) => {
    if (!user) {
      navigate('/auth/login?redirect=' + encodeURIComponent('/packages'));
      return;
    }
    trigger.current = button ?? null;
    setSuccess(undefined);
    setSelected(p);
    buy.reset();
  };

  return (
    <div className="mx-auto grid max-w-6xl min-w-0 gap-12 px-4 py-8 sm:py-12">
      <header className="grid gap-4 text-center">
        <SubHeading as="h1" id="packages-heading" eyebrow="NIRVANA PACKAGES" title="Make wellness a regular ritual" />
        <p className="mx-auto max-w-2xl text-slate-600">
          Buy a set of sessions once and use them at spas across Nirvana. Book each visit when it suits you, at
          whichever spa is closest.
        </p>
        <Link className="font-semibold text-primary-700 underline" to="/me/packages">
          View my packages →
        </Link>
      </header>

      {catalog.isLoading && (
        <div className="min-h-screen space-y-4" role="status">
          <p>Loading packages…</p>
          <div aria-hidden="true" className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {[1, 2, 3].map((card) => (
              <div key={card} className="h-64 rounded-[22px] border-2 border-primary-100 bg-white" />
            ))}
          </div>
        </div>
      )}
      {catalog.isError && (
        <div role="alert">
          <p>{errorMessage(catalog.error)}</p>
          <Button onClick={() => void catalog.refetch()}>Retry</Button>
        </div>
      )}
      {catalog.data?.length === 0 && <p>There are no packages for sale yet. Please check back soon.</p>}

      {plans.length > 0 && (
        <section aria-labelledby="plans-heading" className="grid min-w-0 gap-5">
          <h2 id="plans-heading" className="sr-only">
            Packages for sale
          </h2>
          <PlanGrid>
            {plans.map((plan) => {
              const p = byKey.get(plan.key)!;
              return (
                <PlanCard
                  key={plan.key}
                  plan={plan}
                  priceNote="The full price, nothing added"
                  action={{
                    busy: buy.isPending,
                    disabled: !p.eligibleSpaCount,
                    expanded: selected?.id === p.id,
                    label: `Buy for ${formatPrice(plan.amountMinor, plan.currency)}`,
                    onClick: () =>
                      choose(p, document.activeElement instanceof HTMLButtonElement ? document.activeElement : null)
                  }}
                  extra={<EligibleSpas packageId={p.id} spaCount={p.eligibleSpaCount} />}
                />
              );
            })}
            <TermsCard
              lines={[
                'Use your sessions at any spa that takes the package.',
                'Validity starts when your package is activated.',
                'You can hold one active package at a time.',
                'One session is used per visit.',
                'The price shown is the full amount you pay.'
              ]}
            />
          </PlanGrid>

          {selected && (
            <section
              ref={feedback}
              tabIndex={-1}
              aria-label="Review package purchase"
              className="space-y-4 rounded-3xl border-2 border-primary-300 bg-white p-6"
            >
              <h2 className="text-xl font-semibold">
                Review your {selected.packageType.toLowerCase().replaceAll('_', ' ')} package
              </h2>
              <p>
                {selected.sessions} sessions · {formatPrice(selected.amountCents, selected.currency)} · One-time
                purchase
              </p>
              <p className="text-slate-600">
                Your sessions become available after payment is verified. You can hold one active package at a
                time.
              </p>
              {buy.isError && (
                <div role="alert" className="text-rose-700">
                  {errorMessage(buy.error)}{' '}
                  <Link to="/me/packages" className="underline">
                    My packages
                  </Link>
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <Button disabled={buy.isPending} onClick={() => buy.mutate(selected)}>
                  {buy.isPending ? 'Processing…' : 'Pay with Razorpay'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={buy.isPending}
                  onClick={() => {
                    setSelected(undefined);
                    trigger.current?.focus();
                  }}
                >
                  Back
                </Button>
              </div>
            </section>
          )}
          {success && (
            <section role="status" tabIndex={-1} ref={feedback} className="rounded-2xl bg-emerald-50 p-4">
              {success.message}{' '}
              <Link to="/me/packages" className="underline">
                View your sessions
              </Link>
            </section>
          )}
        </section>
      )}

      {catalog.data && <PackageSpaSearch packages={catalog.data} />}

      {plans.length > 0 && (
        <>
          <Benefits
            title="Why buy a Nirvana package?"
            items={[
              {
                icon: ICONS.pin,
                title: widest ? `${widest.toLocaleString('en-IN')} spas to choose from` : 'Many spas, one package',
                text: 'Use your sessions at any spa that takes the package, wherever you are that day.'
              },
              {
                icon: ICONS.tag,
                title: 'One price, paid once',
                text: 'Pay for all your sessions up front. Nothing more is added when you book.'
              },
              {
                icon: ICONS.calendar,
                title: 'Book when it suits you',
                text: 'Pick a spa and a free slot through the usual booking page.'
              },
              {
                icon: ICONS.count,
                title: 'Sessions tracked for you',
                text: 'See how many sessions are left, and when your package ends, in My packages.'
              }
            ]}
          />

          <Steps
            steps={[
              ['Choose a package', 'Compare sessions, validity and where each package can be used.'],
              ['Pay once', 'Pay securely online. Your sessions are ready as soon as the payment is verified.'],
              ['Book at any spa', 'Book at a spa that takes your package and choose it at checkout.'],
              ['Relax and repeat', 'Enjoy your treatment. My packages always shows the sessions you have left.']
            ]}
          />

          <Questions
            title="Packages, answered"
            items={[
              {
                q: 'How long is a package valid?',
                a: (
                  <>
                    Validity starts when your package is activated, and unused sessions end with it.
                    <ValidityList plans={plans} />
                  </>
                )
              },
              {
                q: 'Where can I use my sessions?',
                a: 'At any spa that takes the package. Use “View spas” on a package, or search above, to check a spa.'
              },
              {
                q: 'How do I use a session?',
                a: 'Book a treatment at an eligible spa and choose your package at checkout. Each visit uses one session.'
              },
              {
                q: 'Can I hold two packages at once?',
                a: 'No. You can hold one active package at a time.'
              },
              {
                q: 'What if a spa stops taking packages?',
                a: 'Your sessions still work at the other spas that take the package. Contact Nirvana if none suit you.'
              }
            ]}
          />
        </>
      )}

      {featured && (
        <StickyActions>
          <Link
            to="/me/packages"
            className="flex-1 rounded-full border-2 border-primary-600 px-3 py-2.5 text-center text-sm font-semibold text-primary-700"
          >
            My packages
          </Link>
          <button
            type="button"
            disabled={buy.isPending || !byKey.get(featured.key)?.eligibleSpaCount}
            onClick={() => choose(byKey.get(featured.key)!)}
            className="flex-[2] truncate rounded-full bg-primary-700 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Buy {featured.name}
          </button>
        </StickyActions>
      )}
    </div>
  );
}
