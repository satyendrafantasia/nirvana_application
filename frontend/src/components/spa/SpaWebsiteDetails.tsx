import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import client from '../../api/client';

export type WebsiteService = { name: string; category: string; duration: string; price: string; description: string };
export type WebsitePlan = { name: string; price: string; validity: string; includes: string };
export type WebsiteOffer = { title: string; discount: string; code: string; validFrom: string; validUntil: string; conditions: string };
type YesNo = 'yes' | 'no' | '';
export type SpaWebsiteInfo = {
  websiteUrl: string;
  checkedAt?: string;
  summary: string;
  services: WebsiteService[];
  memberships: WebsitePlan[];
  packages: WebsitePlan[];
  offers: WebsiteOffer[];
  contact: {
    phones: string[]; emails: string[]; whatsapp: string; address: string;
    bookingUrl: string; instagram: string; facebook: string;
  };
  hours: string[];
  therapists?: { genders: ('female' | 'male')[]; crossGender: string; notes: string };
  facilities?: string[];
  policies?: { cancellation: string; advanceBooking: string; gst: YesNo; ageLimit: string; other: string[] };
  paymentMethods?: string[];
  giftCards?: { available: YesNo; details: string };
  homeService?: { available: YesNo; areas: string; details: string };
  photos?: string[];
};

const webUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};
const telHref = (p: string) => 'tel:' + p.replace(/[^\d+]/g, '');
const whatsappHref = (w: string) => webUrl(w) ?? (w.replace(/\D/g, '').length >= 10 ? 'https://wa.me/' + w.replace(/\D/g, '') : undefined);
const day = (iso: string) => {
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Services grouped by category, in the order the website lists them. */
function byCategory(services: WebsiteService[]) {
  const groups = new Map<string, WebsiteService[]>();
  for (const s of services) {
    const key = s.category || 'Services';
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()];
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

function Plans({ title, plans }: { title: string; plans: WebsitePlan[] }) {
  if (!plans.length) return null;
  return (
    <Block title={title}>
      <ul className="grid gap-3 sm:grid-cols-2">
        {plans.map((p, i) => (
          <li key={i} className="card p-4">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">{p.name}</span>
              {p.price && <span className="font-semibold text-primary-700">{p.price}</span>}
            </p>
            {p.validity && <p className="text-sm text-slate-600">{p.validity}</p>}
            {p.includes && <p className="mt-1 text-sm">{p.includes}</p>}
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Offers({ offers }: { offers: WebsiteOffer[] }) {
  if (!offers.length) return null;
  return (
    <Block title="Offers and discounts">
      <ul className="grid gap-3 sm:grid-cols-2">
        {offers.map((o, i) => (
          <li key={i} className="card space-y-1 border-primary-200 p-4">
            <p className="flex flex-wrap items-start justify-between gap-2">
              <span className="font-semibold">{o.title}</span>
              {o.discount && <span className="rounded-full bg-primary-100 px-2.5 py-0.5 text-sm font-semibold text-primary-800">{o.discount}</span>}
            </p>
            {o.conditions && <p className="text-sm">{o.conditions}</p>}
            {o.code && (
              <p className="text-sm">
                Code <span className="rounded border border-dashed border-primary-400 px-1.5 py-0.5 font-mono font-semibold">{o.code}</span>
              </p>
            )}
            {(o.validFrom || o.validUntil) && (
              <p className="text-sm text-slate-600">
                {o.validFrom && o.validUntil ? `Valid ${day(o.validFrom)} – ${day(o.validUntil)}` : o.validUntil ? `Valid until ${day(o.validUntil)}` : `From ${day(o.validFrom)}`}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Photos({ photos, site }: { photos: string[]; site?: string }) {
  const [broken, setBroken] = useState<string[]>([]);
  const shown = photos.filter((p) => /^https:\/\//i.test(p) && !broken.includes(p));
  if (!shown.length) return null;
  return (
    <Block title="Photos from their website">
      <ul className="flex snap-x gap-3 overflow-x-auto pb-2">
        {shown.map((p) => (
          <li key={p} className="shrink-0 snap-start">
            <img src={p} alt={`Photo from ${site ? host(site) : "the spa's website"}`} loading="lazy" referrerPolicy="no-referrer"
              className="h-36 w-52 rounded-xl object-cover" onError={() => setBroken((b) => [...b, p])} />
          </li>
        ))}
      </ul>
    </Block>
  );
}

const therapistLine = (genders: ('female' | 'male')[]) =>
  genders.length === 2 ? 'Female and male therapists' : genders[0] === 'female' ? 'Female therapists' : genders[0] === 'male' ? 'Male therapists' : '';
const yesNoText = (v: YesNo | undefined, yes: string, no: string) => (v === 'yes' ? yes : v === 'no' ? no : '');

/**
 * "From the spa's website": what the spa's own website says — services and prices, memberships,
 * packages, offers, therapists, facilities, policies, payment, gift cards, home service, hours,
 * contact details and photos. Contact details the spa gave Nirvana itself are shown elsewhere on
 * the page and are not repeated here.
 */
export default function SpaWebsiteDetails({ spaId, ownPhone, ownEmail }: { spaId: string; ownPhone?: string; ownEmail?: string }) {
  const info = useQuery({
    queryKey: ['spa-website-info', spaId],
    enabled: Boolean(spaId),
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await client.get<SpaWebsiteInfo | ''>(`/api/spas/${encodeURIComponent(spaId)}/website-info`, { signal });
      return res.status === 204 || !res.data ? null : res.data;
    }
  });
  const raw = info.data;
  // Only an answer with the website's details is shown; anything else (an empty or unexpected reply) shows nothing.
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.services)) return null;
  const d: SpaWebsiteInfo = { ...raw, memberships: raw.memberships ?? [], packages: raw.packages ?? [], offers: raw.offers ?? [], hours: raw.hours ?? [] };
  const site = webUrl(d.websiteUrl);
  const contact: Partial<SpaWebsiteInfo['contact']> = d.contact ?? {};
  const phones = ownPhone ? [] : contact.phones ?? [];
  const emails = ownEmail ? [] : contact.emails ?? [];
  const whatsapp = whatsappHref(contact.whatsapp ?? '');
  const booking = webUrl(contact.bookingUrl);
  const social = [['Instagram', webUrl(contact.instagram)], ['Facebook', webUrl(contact.facebook)]].filter(([, u]) => u) as [string, string][];
  const hasContact = phones.length || emails.length || whatsapp || booking || social.length || contact.address;
  const checked = d.checkedAt ? new Date(d.checkedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : undefined;

  const t = d.therapists;
  const therapists = [t ? therapistLine(t.genders ?? []) : '', t?.crossGender, t?.notes].filter(Boolean) as string[];
  const p = d.policies;
  const policies = [
    p?.cancellation && ['Cancellation', p.cancellation],
    p?.advanceBooking && ['Booking', p.advanceBooking],
    yesNoText(p?.gst, 'Prices include GST', 'GST is added to the prices') && ['GST', yesNoText(p?.gst, 'Prices include GST', 'GST is added to the prices')],
    p?.ageLimit && ['Age', p.ageLimit],
    ...(p?.other ?? []).map((o) => ['Also', o])
  ].filter(Boolean) as [string, string][];
  const gift = d.giftCards?.available === 'yes' ? (d.giftCards.details || 'Gift cards and vouchers are available.') : d.giftCards?.available === 'no' ? 'Gift cards are not offered.' : '';
  const home = d.homeService;
  const homeLines = home?.available === 'yes'
    ? ['Treatments at your home are available.', home.areas && `Areas: ${home.areas}`, home.details].filter(Boolean) as string[]
    : home?.available === 'no' ? ['Treatments are at the spa only, not at home.'] : [];

  return (
    <section id="website" className="spa-section" aria-labelledby="website-details-heading">
      <p className="eyebrow"><span /> FROM THEIR WEBSITE</p>
      <h2 id="website-details-heading">From the spa's website</h2>
      <div>
        <p className="text-sm text-slate-600">
          {site ? <>Read from <a className="underline" href={site} target="_blank" rel="noopener noreferrer nofollow">{host(site)}</a></> : 'Read from the spa\'s website'}
          {checked ? ` on ${checked}` : ''}. Prices and offers may have changed; please confirm with the spa.
        </p>
        {d.summary && <p className="mt-2">{d.summary}</p>}
      </div>

      <Offers offers={d.offers ?? []} />

      {d.services.length > 0 && (
        <Block title="Treatments and prices">
          {byCategory(d.services).map(([category, list]) => (
            <div key={category} className="card overflow-hidden">
              <p className="border-b border-primary-100 bg-primary-50 px-4 py-2 text-sm font-semibold">{category}</p>
              <ul className="divide-y divide-primary-100">
                {list.map((s, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
                    <span className="min-w-0">
                      <span className="font-medium">{s.name}</span>
                      {s.duration && <span className="text-sm text-slate-600"> · {s.duration}</span>}
                      {s.description && <span className="block text-sm text-slate-600">{s.description}</span>}
                    </span>
                    {s.price && <span className="shrink-0 font-semibold">{s.price}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Block>
      )}

      <Plans title="Memberships" plans={d.memberships ?? []} />
      <Plans title="Packages" plans={d.packages ?? []} />

      {therapists.length > 0 && <Block title="Therapists">{therapists.map((l, i) => <p key={i}>{l}</p>)}</Block>}

      {(d.facilities?.length ?? 0) > 0 && (
        <Block title="Facilities">
          <ul className="flex flex-wrap gap-2">
            {d.facilities!.map((f) => <li key={f} className="rounded-full border border-primary-200 px-3 py-1 text-sm">{f}</li>)}
          </ul>
        </Block>
      )}

      {homeLines.length > 0 && <Block title="Home service">{homeLines.map((l, i) => <p key={i}>{l}</p>)}</Block>}
      {gift && <Block title="Gift cards"><p>{gift}</p></Block>}

      {policies.length > 0 && (
        <Block title="Policies">
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
            {policies.map(([k, v], i) => <div key={i} className="contents"><dt className="font-medium">{k}</dt><dd className="mb-1 sm:mb-0">{v}</dd></div>)}
          </dl>
        </Block>
      )}

      {(d.paymentMethods?.length ?? 0) > 0 && <Block title="Payment"><p>{d.paymentMethods!.join(' · ')}</p></Block>}

      {d.hours.length > 0 && <Block title="Hours">{d.hours.map((h, i) => <p key={i}>{h}</p>)}</Block>}

      {hasContact ? (
        <Block title="Contact">
          {contact.address && <p>{contact.address}</p>}
          {phones.map((ph) => <p key={ph}><a className="underline" href={telHref(ph)}>{ph}</a></p>)}
          {emails.map((e) => <p key={e}><a className="underline" href={'mailto:' + e}>{e}</a></p>)}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {whatsapp && <a className="underline" href={whatsapp} target="_blank" rel="noopener noreferrer nofollow">WhatsApp</a>}
            {booking && <a className="underline" href={booking} target="_blank" rel="noopener noreferrer nofollow">Book on their website</a>}
            {social.map(([label, u]) => <a key={label} className="underline" href={u} target="_blank" rel="noopener noreferrer nofollow">{label}</a>)}
          </p>
        </Block>
      ) : null}

      <Photos photos={d.photos ?? []} site={site} />
    </section>
  );
}
