import { ReactNode, useState } from 'react';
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

/** One plan card, from the spa's own package or a Nirvana package usable here. */
export type Plan = {
  key: string;
  /** Small pill above the price, e.g. "Best value" or the level. */
  tier: string;
  name: string;
  tagline?: string;
  description?: string;
  /** The full price in minor units (paise), taxes included. */
  amountMinor: number;
  currency: string;
  sessions: number;
  validityDays?: number | null;
  /** The checklist, in order. */
  includes: string[];
  highlighted: boolean;
  /** Up to how much a guest saves per session against paying for one visit, in whole percent. */
  savingPct?: number;
  mine: boolean;
  start: () => ReturnType<typeof startPackage>;
};

const titleCase = (s: string) =>
  s.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** "₹" and "1,49,999" apart, so the symbol can sit small beside a big number. */
export function priceParts(amountMinor: number, currency: string) {
  const parts = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: amountMinor % 100 ? 2 : 0,
    maximumFractionDigits: 2
  }).formatToParts(amountMinor / 100);
  return {
    symbol: parts.filter((p) => p.type === 'currency').map((p) => p.value).join(''),
    number: parts
      .filter((p) => p.type !== 'currency' && p.type !== 'literal')
      .map((p) => p.value)
      .join('')
  };
}
export const formatPrice = (amountMinor: number, currency: string) => {
  const { symbol, number } = priceParts(amountMinor, currency);
  return symbol + number;
};

/** 90 → "3 months", 365 → "1 year", 45 → "45 days". */
export function validityText(days?: number | null) {
  if (!days) return undefined;
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (days % 365 === 0) return plural(days / 365, 'year');
  if (days % 30 === 0) return plural(days / 30, 'month');
  if (days % 7 === 0) return plural(days / 7, 'week');
  return plural(days, 'day');
}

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
        mine: true,
        start: start(p.id)
      };
    });
}

/** Nirvana's own packages that can be used here, as plan cards. */
export function nirvanaPlans(
  catalog: Awaited<ReturnType<typeof listPackages>>,
  start: (id: number) => Plan['start']
): Plan[] {
  return [...catalog]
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
          others ? `Use here or at ${others} other Nirvana spas` : 'Use at this spa'
        ],
        mine: false,
        start: start(p.id)
      };
    });
}

/** A small label with a thin rule either side, over a centred sub-heading. */
function SubHeading({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return (
    <div className="text-center">
      <p className="flex items-center justify-center gap-3 text-[11px] font-semibold tracking-[0.28em] text-primary-600">
        <span aria-hidden className="h-px w-8 bg-primary-300" />
        {eyebrow}
        <span aria-hidden className="h-px w-8 bg-primary-300" />
      </p>
      <h3 id={id} className="mt-2 text-2xl font-medium tracking-tight text-primary-900 sm:text-3xl">
        {title}
      </h3>
    </div>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg
    aria-hidden
    viewBox="0 0 24 24"
    className="h-7 w-7 text-primary-600"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={d} />
  </svg>
);
const ICONS = {
  percent: 'M19 5 5 19M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm9 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  calendar: 'M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 9 2 2 4-4',
  leaf: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14Zm0 0 7-7',
  count: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'
};

const Check = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2}>
    <path d="m4 10.5 4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function PlanCard({
  plan,
  action,
  feedback
}: {
  plan: Plan;
  action: { label: string; busy: boolean; onClick: () => void };
  feedback?: ReactNode;
}) {
  const { symbol, number } = priceParts(plan.amountMinor, plan.currency);
  const validity = validityText(plan.validityDays);
  // Whole rupees: "about ₹2,600", not "₹2,599.90".
  const perSession =
    plan.sessions > 1 ? formatPrice(Math.round(plan.amountMinor / plan.sessions / 100) * 100, plan.currency) : undefined;
  const hi = plan.highlighted;
  return (
    <article
      aria-label={plan.name}
      data-highlighted={hi || undefined}
      className={`flex min-w-0 flex-col overflow-hidden rounded-[22px] border-2 bg-white sm:rounded-[28px] ${
        hi ? 'border-primary-700 shadow-card' : 'border-primary-300'
      }`}
    >
      <div
        className={`flex flex-col items-center gap-1 px-2.5 pb-4 pt-4 text-center sm:px-5 sm:pt-6 ${
          hi ? 'bg-primary-700 text-white' : 'text-primary-900'
        }`}
      >
        <span
          className={`max-w-full truncate rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] sm:text-[11px] ${
            hi ? 'bg-white text-primary-700' : 'bg-primary-50 text-primary-700'
          }`}
        >
          {plan.tier}
        </span>
        <p className="mt-2 flex items-start justify-center leading-none" aria-label={`${symbol}${number}`}>
          <span aria-hidden className={`mr-0.5 mt-1 text-sm sm:text-base ${hi ? 'text-primary-100' : 'text-primary-600'}`}>
            {symbol}
          </span>
          <span aria-hidden className="text-[26px] font-medium tracking-tight sm:text-4xl">
            {number}
          </span>
        </p>
        <p className={`text-xs sm:text-sm ${hi ? 'text-primary-100' : 'text-slate-500'}`}>
          {validity || 'No expiry'} · {plan.sessions} {plan.sessions === 1 ? 'session' : 'sessions'}
        </p>
        <h4 className="mt-1 break-words text-base font-medium sm:text-xl">{plan.name}</h4>
        {plan.tagline && (
          <p className={`break-words text-xs sm:text-sm ${hi ? 'text-primary-100' : 'text-slate-600'}`}>{plan.tagline}</p>
        )}
        {(perSession || plan.savingPct) && (
          <p className={`mt-1 text-[11px] font-semibold sm:text-xs ${hi ? 'text-white' : 'text-primary-700'}`}>
            {perSession && `about ${perSession} a session`}
            {perSession && plan.savingPct ? ' · ' : ''}
            {plan.savingPct ? `save up to ${plan.savingPct}%` : ''}
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 px-2.5 pb-4 sm:px-5 sm:pb-5">
        <ul className="divide-y divide-primary-100 text-xs text-slate-700 sm:text-sm">
          {plan.includes.map((line, i) => (
            <li key={i} className="flex gap-1.5 break-words py-2 text-primary-600 sm:gap-2">
              <Check />
              <span className="min-w-0 text-slate-700">{line}</span>
            </li>
          ))}
        </ul>
        {plan.description && (
          <p className="whitespace-pre-line break-words text-xs text-slate-500">{plan.description}</p>
        )}
        <div className="mt-auto space-y-1.5 pt-1 text-center">
          <button
            type="button"
            disabled={action.busy}
            onClick={action.onClick}
            className={`w-full rounded-full border-2 px-2 py-2.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm ${
              hi
                ? 'border-primary-700 bg-primary-700 text-white hover:bg-primary-800'
                : 'border-primary-200 text-primary-800 hover:border-primary-600 hover:bg-primary-50'
            }`}
          >
            {action.label}
          </button>
          <p className="text-[10px] text-slate-500 sm:text-xs">Inclusive of all taxes</p>
          {feedback}
        </div>
      </div>
    </article>
  );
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
  const validities = spaOffers.filter((p) => p.validityDays);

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
            <div id="package-plans" className="grid min-w-0 grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
              {plans.map((plan) => (
                <PlanCard
                  key={plan.key}
                  plan={plan}
                  action={actionFor(plan)}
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
              <aside
                aria-labelledby="package-terms-heading"
                className="flex min-w-0 flex-col gap-3 rounded-[22px] border-2 border-primary-300 bg-white p-3 sm:rounded-[28px] sm:p-5"
              >
                <h4 id="package-terms-heading" className="text-base font-semibold text-primary-700 sm:text-xl">
                  Good to know
                </h4>
                <ul className="divide-y divide-primary-100 text-xs text-slate-700 sm:text-sm">
                  {[
                    tab === 'spa' ? 'Sessions can only be used at this spa.' : 'Use sessions at any spa that accepts the package.',
                    'Validity starts on the day you buy.',
                    'One session is used per visit.',
                    'Book each visit ahead, like any appointment.',
                    'Prices include all taxes.'
                  ].map((line) => (
                    <li key={line} className="flex gap-2 py-2">
                      <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-primary-500" />
                      {line}
                    </li>
                  ))}
                </ul>
                <a
                  href="#package-faq"
                  className="mt-auto rounded-full border-2 border-primary-700 px-2 py-2.5 text-center text-xs font-semibold uppercase tracking-[0.14em] text-primary-700 hover:bg-primary-50 sm:text-sm"
                >
                  Know more
                </a>
              </aside>
            </div>
          )}
        </div>
      </div>

      <section aria-labelledby="package-benefits-heading" className="grid gap-5">
        <SubHeading id="package-benefits-heading" eyebrow="BENEFITS" title="Why buy a plan?" />
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {[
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
          ].map((b) => (
            <div
              key={b.text}
              className="flex min-w-0 flex-col items-center gap-2 rounded-3xl border border-primary-100 bg-white p-4 text-center sm:p-6"
            >
              <Icon d={b.icon} />
              <h4 className="text-sm font-semibold text-primary-900 sm:text-base">{b.title}</h4>
              <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">{b.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="package-steps-heading" className="grid gap-5">
        <SubHeading id="package-steps-heading" eyebrow="SIMPLE PROCESS" title="How does it work?" />
        <ol className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {[
            ['Choose a plan', 'Compare sessions, treatments and validity, and pick what fits how often you visit.'],
            ['Pay once', 'Pay securely online. Your sessions are ready as soon as the payment goes through.'],
            ['Book your visits', 'Book a treatment as usual and choose your plan at checkout to use a session.'],
            ['Relax and repeat', 'Enjoy your treatment. My packages always shows the sessions you have left.']
          ].map(([title, text], i) => (
            <li
              key={title}
              className="flex min-w-0 flex-col items-center gap-2 rounded-3xl border border-primary-100 bg-white p-4 text-center sm:p-6"
            >
              <span
                aria-hidden
                className="grid h-10 w-10 place-items-center rounded-full bg-primary-600 text-base font-semibold text-white sm:h-12 sm:w-12 sm:text-lg"
              >
                {i + 1}
              </span>
              <h4 className="text-sm font-semibold text-primary-900 sm:text-base">{title}</h4>
              <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="package-faq" aria-labelledby="package-faq-heading" className="grid scroll-mt-40 gap-5">
        <SubHeading id="package-faq-heading" eyebrow="QUESTIONS?" title="Plans, answered" />
        <div className="mx-auto grid w-full max-w-3xl divide-y divide-primary-100 rounded-3xl border border-primary-100 bg-white">
          {[
            {
              q: 'How long is a plan valid?',
              a: (
                <>
                  Validity starts on the day you buy, and unused sessions end with the plan.
                  {validities.length > 0 && (
                    <ul className="mt-2 list-disc pl-5">
                      {validities.map((p) => (
                        <li key={p.key}>
                          {p.name}: {validityText(p.validityDays)}
                        </li>
                      ))}
                    </ul>
                  )}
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
          ].map((item) => (
            <details key={item.q} className="group px-4 py-3 sm:px-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium text-primary-900">
                {item.q}
                <span aria-hidden className="text-xl text-primary-600 transition group-open:rotate-45">
                  +
                </span>
              </summary>
              <div className="pt-2 text-sm leading-relaxed text-slate-600">{item.a}</div>
            </details>
          ))}
        </div>
      </section>

      {featured && (
        <div className="sticky bottom-0 z-20 -mx-4 flex gap-2 border-t border-primary-100 bg-white/95 px-4 py-3 backdrop-blur sm:hidden">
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
        </div>
      )}
    </div>
  );
}

export default SpaPackages;
