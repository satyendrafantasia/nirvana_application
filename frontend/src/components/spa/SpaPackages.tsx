import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../api/client';
import { getSpaDetails, getSpaServices } from '../../api/spaApi';
import {
  listPackages,
  listSpaPackages,
  payForPackage,
  startPackage,
  startSpaPackage
} from '../../api/packageApi';
import { useAuth } from '../../hooks/useAuth';
import {
  Benefits,
  ICONS,
  PlanCard,
  PlanGrid,
  PlanView,
  Questions,
  Steps,
  StickyActions,
  TermsCard,
  ValidityList,
  formatPrice,
  markBestValue,
  titleCase,
  validityText
} from '../packages/PlanParts';

import { packagePhotoId, pexelsPhoto } from './treatmentPhotos';

export { formatPrice, priceParts, validityText } from '../packages/PlanParts';

/** One plan card, from the spa's own package or a Nirvana package usable here. */
export type Plan = PlanView & {
  mine: boolean;
  start: () => ReturnType<typeof startPackage>;
};

/** Turns this spa's packages, and its treatments' prices, into plan cards: cheapest first. */
export function spaPlans(
  packages: Awaited<ReturnType<typeof listSpaPackages>>,
  services: { id: string; name: string; price: number }[] | undefined,
  currency: string,
  start: (id: number) => Plan['start']
): Plan[] {
  return [...packages]
    .sort((a, b) => a.price - b.price)
    .map((p) => {
      const chosen = p.serviceIds?.length
        ? (services || []).filter((s) => p.serviceIds!.some((id) => String(id) === String(s.id)))
        : services || [];
      const names = p.serviceIds?.length
        ? p.serviceIds.map((id) => services?.find((s) => String(s.id) === String(id))?.name)
        : [];
      const priciest = Math.max(0, ...chosen.map((s) => s.price));
      const perSession = p.freeSessionsCount ? p.price / p.freeSessionsCount : 0;
      const saving = priciest > 0 ? Math.floor((1 - perSession / priciest) * 100) : 0;
      const validity = validityText(p.validityDays);
      return {
        key: `spa-${p.id}`,
        tier: p.tierLabel || titleCase(p.level),
        name: p.title || `${titleCase(p.level)} plan`,
        tagline: p.tagline || undefined,
        description: p.description || undefined,
        amountMinor: Math.round(p.price * 100),
        currency,
        sessions: p.freeSessionsCount,
        validityDays: p.validityDays,
        highlighted: !!p.highlighted,
        savingPct: saving >= 5 ? saving : undefined,
        includes: [
          `${p.freeSessionsCount} ${p.freeSessionsCount === 1 ? 'session' : 'sessions'}`,
          ...(p.inclusions || []),
          names.length
            ? names.every(Boolean)
              ? names.join(' / ')
              : `${names.length} chosen treatments`
            : 'Any treatment on the menu',
          validity ? `Valid for ${validity}` : 'No expiry date',
          'Use at this spa only'
        ],
        photo: pexelsPhoto(packagePhotoId(p.tierLabel || p.level || '', `spa-${p.id}`)),
        mine: true,
        start: start(p.id)
      };
    });
}

/**
 * Nirvana's own packages as plan cards, cheapest first, with the lowest price per session marked
 * as the best value. `atSpa` words the checklist for one spa's page rather than the catalog.
 */
export function nirvanaPlans(
  catalog: Awaited<ReturnType<typeof listPackages>>,
  start: (id: number) => Plan['start'],
  atSpa = true
): Plan[] {
  const plans = [...catalog]
    .sort((a, b) => a.amountCents - b.amountCents)
    .map((p) => {
      const validity = validityText(p.validityDays);
      const others = Math.max(0, p.eligibleSpaCount - 1);
      return {
        key: `nirvana-${p.id}`,
        tier: titleCase(p.packageType),
        name: `${titleCase(p.packageType)} package`,
        description: p.description || undefined,
        amountMinor: p.amountCents,
        currency: p.currency,
        sessions: p.sessions,
        validityDays: p.validityDays,
        highlighted: false,
        includes: [
          `${p.sessions} ${p.sessions === 1 ? 'session' : 'sessions'}`,
          validity ? `Valid for ${validity}` : 'No expiry date',
          // The catalog page says where with its own "Available at N spas" control.
          ...(atSpa ? [others ? `Use here or at ${others} other Nirvana spas` : 'Use at this spa'] : [])
        ],
        photo: pexelsPhoto(packagePhotoId(p.packageType, `nirvana-${p.id}`)),
        mine: false,
        start: start(p.id)
      };
    });
  return markBestValue(plans);
}

/** Who sells the package: the spa itself, or Nirvana across many spas. */
type PackageTab = 'spa' | 'nirvana';

/**
 * A spa's packages and memberships: plan cards, why buy one, how it works, and questions.
 * Buying goes through the usual package checkout.
 */
export function SpaPackages({ spaId }: { spaId: string }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const spa = useQuery({ queryKey: ['spa', spaId], queryFn: () => getSpaDetails(spaId), staleTime: 60_000 });
  const own = useQuery({ queryKey: ['spa-packages', spaId], queryFn: () => listSpaPackages(spaId) });
  const services = useQuery({
    queryKey: ['spa-services', spaId],
    enabled: !!own.data?.length,
    queryFn: () => getSpaServices(spaId)
  });
  // Only the Nirvana packages usable here, not the whole catalog with every spa.
  const catalog = useQuery({
    queryKey: ['packages', 'spa', spaId],
    queryFn: () => listPackages(spaId),
    staleTime: 5 * 60_000
  });
  const [bought, setBought] = useState<{ key: string; message: string }>();
  const buy = useMutation({
    mutationFn: async (plan: Plan) => payForPackage(await plan.start(), plan.mine),
    onMutate: () => setBought(undefined),
    onSuccess: (purchase, plan) =>
      setBought({ key: plan.key, message: `Your package is ${purchase.status.toLowerCase()}.` }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['my-packages'] });
    }
  });
  const currency = spa.data?.defaultCurrency || 'INR';
  const spaName = spa.data?.name || 'this spa';
  const spaOffers = spaPlans(own.data || [], services.data, currency, (id) => () => startSpaPackage(spaId, id));
  const nirvanaOffers = nirvanaPlans(catalog.data || [], (id) => () => startPackage(id));
  const [chosen, setChosen] = useState<PackageTab>();
  // Open on the spa's own packages when it sells any; otherwise on Nirvana's.
  const tab: PackageTab = chosen ?? (spaOffers.length ? 'spa' : 'nirvana');
  const loading = own.isLoading || catalog.isLoading;
  const tabs: { id: PackageTab; label: string; count: number }[] = [
    { id: 'spa', label: "This spa's packages", count: spaOffers.length },
    { id: 'nirvana', label: 'Nirvana packages', count: nirvanaOffers.length }
  ];
  const plans = tab === 'spa' ? spaOffers : nirvanaOffers;
  const featured = plans.find((p) => p.highlighted) || plans[0];
  const bestSaving = Math.max(0, ...plans.map((p) => p.savingPct || 0));
  const select = (next: PackageTab) => {
    setChosen(next);
    document.getElementById(`package-tab-${next}`)?.focus();
  };
  const purchase = (plan: Plan) =>
    user
      ? buy.mutate(plan)
      : navigate(`/auth/login?redirect=${encodeURIComponent(location.pathname + location.search + '#packages')}`);
  const actionFor = (plan: Plan) => ({
    busy: buy.isPending,
    onClick: () => purchase(plan),
    label:
      buy.isPending && buy.variables?.key === plan.key
        ? 'Processing…'
        : user
          ? `Buy for ${formatPrice(plan.amountMinor, plan.currency)}`
          : 'Sign in to buy'
  });

  return (
    <div className="grid min-w-0 gap-10">
      <p className="max-w-2xl text-slate-600">
        Pay once for a set of sessions and spend less on every visit. Pick a plan, then book each session whenever it
        suits you.
      </p>
      {loading && <p role="status">Loading packages…</p>}
      {(own.isError || catalog.isError) && <p role="alert">{errorMessage(own.error || catalog.error)}</p>}

      <div className="grid min-w-0 gap-5">
        <div role="tablist" aria-label="Who sells the package" className="package-tabs flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`package-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls={`package-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setChosen(t.id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') select(t.id === 'spa' ? 'nirvana' : 'spa');
              }}
              className={`rounded-full border px-4 py-2 text-sm font-semibold ${
                tab === t.id
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-primary-200 bg-white text-primary-800'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`package-panel-${tab}`}
          aria-labelledby={`package-tab-${tab}`}
          tabIndex={0}
          className="grid min-w-0 gap-4"
        >
          <div>
            <h3 className="text-xl font-semibold text-slate-900">
              {tab === 'spa' ? `Packages from ${spaName}` : 'Nirvana packages'}
            </h3>
            <p className="text-sm text-slate-600">
              {tab === 'spa'
                ? 'Sold by this spa. Your sessions can only be used here.'
                : 'Sold by Nirvana. Your sessions can be used at this spa and at other Nirvana spas.'}
            </p>
          </div>
          {!loading && !plans.length && !own.isError && !catalog.isError && (
            <p>
              {tab === 'spa'
                ? 'This spa doesn’t sell its own packages yet.'
                : 'No Nirvana packages can be used at this spa yet.'}
            </p>
          )}
          {plans.length > 0 && (
            <PlanGrid>
              {plans.map((plan) => (
                <PlanCard
                  key={plan.key}
                  plan={plan}
                  action={actionFor(plan)}
                  priceNote={plan.mine ? 'Inclusive of all taxes' : 'The full price, nothing added'}
                  feedback={
                    <>
                      {buy.isError && buy.variables?.key === plan.key && (
                        <p role="alert" className="text-xs text-rose-700">
                          {errorMessage(buy.error)}
                        </p>
                      )}
                      {bought?.key === plan.key && (
                        <p role="status" className="rounded-xl bg-emerald-50 p-2 text-xs text-emerald-900">
                          {bought.message} Choose it at checkout when you book.
                        </p>
                      )}
                    </>
                  }
                />
              ))}
              <TermsCard
                lines={[
                  tab === 'spa'
                    ? 'Sessions can only be used at this spa.'
                    : 'Use sessions at any spa that accepts the package.',
                  tab === 'spa' ? 'Validity starts on the day you buy.' : 'Validity starts when the package is activated.',
                  'One session is used per visit.',
                  'Book each visit ahead, like any appointment.',
                  tab === 'spa' ? 'Prices include all taxes.' : 'The price shown is the full amount you pay.'
                ]}
              />
            </PlanGrid>
          )}
        </div>
      </div>

      <Benefits
        title="Why buy a plan?"
        items={[
          {
            icon: ICONS.percent,
            title: bestSaving ? `Save up to ${bestSaving}%` : 'Pay less per visit',
            text: 'Each session costs less than booking the same treatment on its own.'
          },
          {
            icon: ICONS.calendar,
            title: 'Book when it suits you',
            text: 'Use a session on any day with a free slot, through the usual booking page.'
          },
          {
            icon: ICONS.leaf,
            title: 'Treatments you choose',
            text: 'Every plan lists what it covers. Pick any of those treatments on each visit.'
          },
          {
            icon: ICONS.count,
            title: 'Sessions tracked for you',
            text: 'See how many sessions are left, and when your plan ends, in My packages.'
          }
        ]}
      />

      <Steps
        steps={[
          ['Choose a plan', 'Compare sessions, treatments and validity, and pick what fits how often you visit.'],
          ['Pay once', 'Pay securely online. Your sessions are ready as soon as the payment goes through.'],
          ['Book your visits', 'Book a treatment as usual and choose your plan at checkout to use a session.'],
          ['Relax and repeat', 'Enjoy your treatment. My packages always shows the sessions you have left.']
        ]}
      />

      <Questions
        title="Plans, answered"
        items={[
          {
            q: 'How long is a plan valid?',
            a: (
              <>
                Validity starts on the day you buy, and unused sessions end with the plan.
                <ValidityList plans={spaOffers} />
              </>
            )
          },
          {
            q: 'Which treatments can I use it for?',
            a: 'Each plan lists the treatments it covers. A plan without a list covers any treatment on this spa’s menu.'
          },
          {
            q: 'How do I use a session?',
            a: 'Book a treatment on this page and choose your plan at checkout. Each visit uses one session.'
          },
          {
            q: 'Is GST included in the price?',
            a: 'Yes. The price on each plan is the full amount you pay, with any taxes already included.'
          },
          {
            q: 'Can I hold two plans from this spa at once?',
            a: 'No. Use up your current plan, or let it expire, before buying another one from this spa.'
          }
        ]}
      />

      {featured && (
        <StickyActions>
          {spa.data?.phone && (
            <a
              href={`tel:${spa.data.phone}`}
              className="flex-1 rounded-full border-2 border-primary-600 px-3 py-2.5 text-center text-sm font-semibold text-primary-700"
            >
              Call spa
            </a>
          )}
          <button
            type="button"
            disabled={buy.isPending}
            onClick={() => purchase(featured)}
            className="flex-[2] truncate rounded-full bg-primary-700 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {user ? `Buy ${featured.name}` : 'Sign in to buy a plan'}
          </button>
        </StickyActions>
      )}
    </div>
  );
}

export default SpaPackages;
