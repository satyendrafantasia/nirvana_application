import { ReactNode } from 'react';
import { BENEFIT_PHOTOS, pexelsPhoto, STEP_PHOTOS } from '../spa/treatmentPhotos';
import { responsiveImage } from '../../api/responsiveImage';

/**
 * The pieces of a membership-style packages page, shared by a spa's own page and Nirvana's
 * /packages page: plan cards, a terms card, benefits, numbered steps and questions.
 */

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

export const titleCase = (s: string) =>
  s.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** What a plan card shows. */
export type PlanView = {
  key: string;
  /** Small pill above the price, e.g. "Best value" or the level. */
  tier: string;
  name: string;
  tagline?: string;
  description?: string;
  /** The full price in minor units (paise). */
  amountMinor: number;
  currency: string;
  sessions: number;
  validityDays?: number | null;
  /** The checklist, in order. */
  includes: string[];
  highlighted: boolean;
  /** Up to how much a guest saves per session, in whole percent. */
  savingPct?: number;
  /** An illustrative photo behind the card's header. */
  photo?: string;
};

/** A small label with a thin rule either side, over a centred heading. */
export function SubHeading({
  id,
  eyebrow,
  title,
  as: Tag = 'h3'
}: {
  id: string;
  eyebrow: string;
  title: string;
  as?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className="text-center">
      <p className="flex items-center justify-center gap-3 text-[11px] font-semibold tracking-[0.28em] text-primary-600">
        <span aria-hidden className="h-px w-8 bg-primary-300" />
        {eyebrow}
        <span aria-hidden className="h-px w-8 bg-primary-300" />
      </p>
      <Tag
        id={id}
        className={`mt-2 font-medium tracking-tight text-primary-900 ${
          Tag === 'h1' ? 'text-3xl sm:text-5xl' : 'text-2xl sm:text-3xl'
        }`}
      >
        {title}
      </Tag>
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
export const ICONS = {
  percent: 'M19 5 5 19M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm9 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  calendar: 'M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 9 2 2 4-4',
  leaf: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14Zm0 0 7-7',
  count: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  pin: 'M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Zm5-4.5h.01'
};

const Check = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2}>
    <path d="m4 10.5 4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The grid the plan cards and the terms card sit in: two columns on a phone, three on wide screens. */
export function PlanGrid({ children }: { children: ReactNode }) {
  return (
    <div id="package-plans" className="grid min-w-0 grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
      {children}
    </div>
  );
}

export function PlanCard({
  plan,
  action,
  priceNote = 'Inclusive of all taxes',
  extra,
  feedback
}: {
  plan: PlanView;
  action: { label: string; busy: boolean; disabled?: boolean; onClick: () => void; expanded?: boolean };
  priceNote?: string;
  /** Shown under the checklist, e.g. where the package can be used. */
  extra?: ReactNode;
  feedback?: ReactNode;
}) {
  const { symbol, number } = priceParts(plan.amountMinor, plan.currency);
  const validity = validityText(plan.validityDays);
  // Whole rupees: "about ₹2,600", not "₹2,599.90".
  const perSession =
    plan.sessions > 1 ? formatPrice(Math.round(plan.amountMinor / plan.sessions / 100) * 100, plan.currency) : undefined;
  const hi = plan.highlighted;
  // Light text over the photo's dark overlay, as on the highlighted card's green.
  const dark = hi || !!plan.photo;
  const photo = plan.photo ? responsiveImage(plan.photo, 600) : undefined;
  return (
    <article
      aria-label={plan.name}
      data-highlighted={hi || undefined}
      className={`flex min-w-0 flex-col overflow-hidden rounded-[22px] border-2 bg-white sm:rounded-[28px] ${
        hi ? 'border-primary-700 shadow-card' : 'border-primary-300'
      }`}
    >
      <div
        data-photo={photo ? true : undefined}
        className={`plan-card-head relative isolate flex flex-col items-center gap-1 overflow-hidden px-2.5 pb-4 text-center sm:px-5 ${
          photo ? 'pt-16 text-white sm:pt-28' : 'pt-4 sm:pt-6'
        } ${!photo && hi ? 'bg-primary-700 text-white' : !photo ? 'text-primary-900' : ''}`}
      >
        {photo && (
          <img {...photo} sizes="(min-width:1024px) 360px, 50vw" alt="" loading="lazy" decoding="async"
            className="plan-card-photo absolute inset-0 -z-10 h-full w-full object-cover" />
        )}
        <span
          className={`max-w-full truncate rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] sm:text-[11px] ${
            dark ? 'bg-white text-primary-700' : 'bg-primary-50 text-primary-700'
          }`}
        >
          {plan.tier}
        </span>
        <p className="mt-2 flex items-start justify-center leading-none" aria-label={`${symbol}${number}`}>
          <span aria-hidden className={`mr-0.5 mt-1 text-sm sm:text-base ${dark ? 'text-primary-100' : 'text-primary-600'}`}>
            {symbol}
          </span>
          <span aria-hidden className="text-[26px] font-medium tracking-tight sm:text-4xl">
            {number}
          </span>
        </p>
        <p className={`text-xs sm:text-sm ${dark ? 'text-primary-100' : 'text-slate-500'}`}>
          {validity || 'No expiry'} · {plan.sessions} {plan.sessions === 1 ? 'session' : 'sessions'}
        </p>
        <h3 className="mt-1 break-words text-base font-medium sm:text-xl">{plan.name}</h3>
        {plan.tagline && (
          <p className={`break-words text-xs sm:text-sm ${dark ? 'text-primary-100' : 'text-slate-600'}`}>{plan.tagline}</p>
        )}
        {(perSession || plan.savingPct) && (
          <p className={`mt-1 text-[11px] font-semibold sm:text-xs ${dark ? 'text-white' : 'text-primary-700'}`}>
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
        {extra && <div className="min-w-0 text-xs sm:text-sm">{extra}</div>}
        <div className="mt-auto space-y-1.5 pt-1 text-center">
          <button
            type="button"
            disabled={action.busy || action.disabled}
            aria-expanded={action.expanded}
            onClick={action.onClick}
            className={`w-full rounded-full border-2 px-2 py-2.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm ${
              hi
                ? 'border-primary-700 bg-primary-700 text-white hover:bg-primary-800'
                : 'border-primary-200 text-primary-800 hover:border-primary-600 hover:bg-primary-50'
            }`}
          >
            {action.label}
          </button>
          <p className="text-[10px] text-slate-500 sm:text-xs">{priceNote}</p>
          {feedback}
        </div>
      </div>
    </article>
  );
}

/** The terms card that sits in the plan grid, with a link down to the questions. */
export function TermsCard({ lines }: { lines: string[] }) {
  return (
    <aside
      aria-labelledby="package-terms-heading"
      className="flex min-w-0 flex-col gap-3 rounded-[22px] border-2 border-primary-300 bg-white p-3 sm:rounded-[28px] sm:p-5"
    >
      <h3 id="package-terms-heading" className="text-base font-semibold text-primary-700 sm:text-xl">
        Good to know
      </h3>
      <ul className="divide-y divide-primary-100 text-xs text-slate-700 sm:text-sm">
        {lines.map((line) => (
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
  );
}

/** A card photo, sized for a grid of two on phones and four on wide screens. */
const CardPhoto = ({ id }: { id: number }) => (
  <img
    src={pexelsPhoto(id, 600)}
    srcSet={`${pexelsPhoto(id, 400)} 400w, ${pexelsPhoto(id, 800)} 800w`}
    sizes="(min-width:1024px) 300px, 50vw"
    alt=""
    loading="lazy"
    decoding="async"
    className="aspect-[4/3] w-full object-cover"
  />
);

export function Benefits({ title, items }: { title: string; items: { icon: string; title: string; text: string }[] }) {
  const photoFor = (icon: string) => {
    const name = Object.entries(ICONS).find(([, d]) => d === icon)?.[0];
    return name ? BENEFIT_PHOTOS[name] : undefined;
  };
  return (
    <section aria-labelledby="package-benefits-heading" className="grid gap-5">
      <SubHeading id="package-benefits-heading" eyebrow="BENEFITS" title={title} />
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {items.map((b) => {
          const photo = photoFor(b.icon);
          return (
            <div
              key={b.text}
              className="package-benefit flex min-w-0 flex-col items-center overflow-hidden rounded-3xl border border-primary-100 bg-white text-center"
            >
              {photo ? (
                <div className="relative w-full">
                  <CardPhoto id={photo} />
                  <span className="absolute bottom-0 left-1/2 grid h-12 w-12 -translate-x-1/2 translate-y-1/2 place-items-center rounded-full bg-white shadow-sm ring-1 ring-primary-100 sm:h-14 sm:w-14">
                    <Icon d={b.icon} />
                  </span>
                </div>
              ) : (
                <div className="pt-5 sm:pt-6"><Icon d={b.icon} /></div>
              )}
              <div className={`flex flex-col items-center gap-2 px-4 pb-5 sm:px-6 sm:pb-6 ${photo ? 'pt-8 sm:pt-10' : 'pt-2'}`}>
                <h4 className="text-sm font-semibold text-primary-900 sm:text-base">{b.title}</h4>
                <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">{b.text}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function Steps({ steps }: { steps: [title: string, text: string][] }) {
  return (
    <section aria-labelledby="package-steps-heading" className="grid gap-5">
      <SubHeading id="package-steps-heading" eyebrow="SIMPLE PROCESS" title="How does it work?" />
      <ol className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {steps.map(([title, text], i) => {
          const photo = STEP_PHOTOS[i % STEP_PHOTOS.length];
          return (
            <li
              key={title}
              className="package-step flex min-w-0 flex-col items-center overflow-hidden rounded-3xl border border-primary-100 bg-white text-center"
            >
              <div className="package-step-photo relative w-full">
                <CardPhoto id={photo} />
                <span
                  aria-hidden
                  className="absolute bottom-0 left-1/2 grid h-10 w-10 -translate-x-1/2 translate-y-1/2 place-items-center rounded-full bg-primary-600 text-base font-semibold text-white ring-4 ring-white sm:h-12 sm:w-12 sm:text-lg"
                >
                  {i + 1}
                </span>
              </div>
              <div className="flex flex-col items-center gap-2 px-4 pb-5 pt-8 sm:px-6 sm:pb-6 sm:pt-9">
                <h4 className="text-sm font-semibold text-primary-900 sm:text-base">{title}</h4>
                <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">{text}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Questions({ title, items }: { title: string; items: { q: string; a: ReactNode }[] }) {
  return (
    <section id="package-faq" aria-labelledby="package-faq-heading" className="grid scroll-mt-40 gap-5">
      <SubHeading id="package-faq-heading" eyebrow="QUESTIONS?" title={title} />
      <div className="mx-auto grid w-full max-w-3xl divide-y divide-primary-100 rounded-3xl border border-primary-100 bg-white">
        {items.map((item) => (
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
  );
}

/** Actions pinned to the bottom of a phone screen while the packages are in view. */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 flex gap-2 border-t border-primary-100 bg-white/95 px-4 py-3 backdrop-blur sm:hidden">
      {children}
    </div>
  );
}

/** Validity per plan, for the "how long is it valid" answer. */
export function ValidityList({ plans }: { plans: PlanView[] }) {
  const dated = plans.filter((p) => p.validityDays);
  if (!dated.length) return null;
  return (
    <ul className="mt-2 list-disc pl-5">
      {dated.map((p) => (
        <li key={p.key}>
          {p.name}: {validityText(p.validityDays)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Marks the plan with the lowest price per session as the best value, when there is a real
 * choice: two or more plans, and one strictly cheaper per session than all the others.
 */
export function markBestValue<T extends PlanView>(plans: T[]): T[] {
  if (plans.length < 2 || plans.some((p) => p.highlighted)) return plans;
  const rate = (p: T) => p.amountMinor / Math.max(1, p.sessions);
  const best = Math.min(...plans.map(rate));
  const winners = plans.filter((p) => rate(p) === best);
  if (winners.length !== 1) return plans;
  return plans.map((p) => (p === winners[0] ? { ...p, highlighted: true, tier: 'Best value' } : p));
}
