import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Button from '../../components/common/Button';
import { ProductAttribution, SupportEmailLink } from '../../components/common/CompanyInfo';

/** The shared opening band of an information page. */
function InfoHero({ eyebrow, title, children, actions }: { eyebrow: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="about-hero">
      <p className="about-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {children && <div className="about-lead">{children}</div>}
      {actions && <div className="about-actions">{actions}</div>}
    </section>
  );
}

function HelpBand() {
  return (
    <section className="about-cta">
      <div>
        <p className="about-eyebrow">Still need help?</p>
        <h2>We’re happy to help.</h2>
        <p>Email <SupportEmailLink /> or open a booking support case with your booking reference.</p>
      </div>
      <div className="about-actions">
        <Button as={Link} to="/support">Booking support</Button>
        <Button as={Link} to="/contact" variant="secondary">Contact us</Button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Refund policy */

const REFUND_SECTIONS: { title: string; body: ReactNode }[] = [
  {
    title: 'Cancelling an appointment',
    body: (
      <>
        <p>
          You can cancel an upcoming appointment from <Link className="underline" to="/me/bookings">My Bookings</Link> until
          the spa’s cancellation cut-off. Unless the spa sets a longer window for a treatment, the cut-off is 15 minutes
          before the start time. After the cut-off, once the appointment has started, or after it has ended, it can no
          longer be cancelled online.
        </p>
        <p>
          Before you confirm a cancellation, Nirvana shows the amount you will get back, any cancellation fee and where the
          refund will go. Nothing is charged or refunded until you confirm.
        </p>
      </>
    )
  },
  {
    title: 'Cancellation fees',
    body: (
      <p>
        Each spa sets its own policy for its treatments. Many spas charge no fee; some keep a percentage of the price when
        you cancel close to the appointment. The policy that applies is the one shown when you booked, and the exact fee is
        shown before you confirm a cancellation.
      </p>
    )
  },
  {
    title: 'How refunds are paid',
    body: (
      <>
        <p>
          Refunds for online payments go back to the card, UPI account, wallet or bank account you paid with, through our
          payment partner Razorpay. Where the spa’s policy says so, the refund is added to your Nirvana credit instead, and
          you can use it on your next booking. The cancellation screen tells you which applies.
        </p>
        <p>
          Once a refund is issued, the time it takes to reach your account depends on your bank or payment provider. If it
          has not arrived after a week, open a support case with your booking reference and we will trace it.
        </p>
      </>
    )
  },
  {
    title: 'If the spa cancels',
    body: (
      <p>
        If a spa cancels your appointment, you get a full refund of what you paid online, with no fee, and any package
        session you used is returned to your package.
      </p>
    )
  },
  {
    title: 'Pay-at-spa bookings',
    body: (
      <p>
        If you chose to pay at the spa, nothing is charged online, so there is nothing to refund. Please still cancel from
        My Bookings if you cannot make it, so the spa can offer the time to someone else.
      </p>
    )
  },
  {
    title: 'Unpaid and missed appointments',
    body: (
      <p>
        An online booking that is not paid in time is cancelled automatically and its time is released, with no charge. If
        you miss an appointment without cancelling, the spa can mark it as a no-show; it can no longer be cancelled, and a
        refund is at the spa’s discretion. Contact support if you think a booking was marked by mistake.
      </p>
    )
  },
  {
    title: 'Packages and gift cards',
    body: (
      <p>
        Sessions from a package go back to the package when a booking that used them is cancelled within the policy. Gift
        card balances can be used over as many bookings as you like for one year; refunds of a gift card purchase are
        handled through support and come off the card’s remaining balance.
      </p>
    )
  }
];

export function RefundPolicyPage() {
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <InfoHero eyebrow="Policies" title="Cancellation & refund policy">
        <p>How cancelling works on Nirvana, what you get back and when. This page sits alongside our{' '}
          <Link className="underline" to="/terms">booking terms</Link>.</p>
      </InfoHero>
      <div className="info-columns">
        <nav aria-label="On this page" className="info-toc">
          <p className="about-eyebrow">On this page</p>
          <ol>{REFUND_SECTIONS.map((s, i) => <li key={s.title}><a href={`#refund-${i}`}>{s.title}</a></li>)}</ol>
        </nav>
        <div className="info-sheet">
          {REFUND_SECTIONS.map((s, i) => (
            <section key={s.title} id={`refund-${i}`} aria-labelledby={`refund-${i}-title`}>
              <h2 id={`refund-${i}-title`}>{s.title}</h2>
              {s.body}
            </section>
          ))}
          <div className="info-attribution"><ProductAttribution /></div>
        </div>
      </div>
      <HelpBand />
    </div>
  );
}

/* ------------------------------------------------------------------ FAQ */

export const FAQ: { group: string; items: { q: string; a: ReactNode }[] }[] = [
  {
    group: 'Booking',
    items: [
      { q: 'How do I book a spa?', a: <>Find a spa on <Link className="underline" to="/spas">Browse Spas</Link>, open it, choose a treatment and press Book. Pick how many guests, a therapist if you like, and a free time, then review and confirm.</> },
      { q: 'Is my booking confirmed straight away?', a: 'It depends on the spa. Some confirm instantly; others accept a request and confirm it shortly after, or reply to an enquiry. The button on the spa page tells you which: Book now, Request to book or Enquire. You get a message when a request is accepted.' },
      { q: 'Can I book for more than one person?', a: 'Yes. Choose the number of guests while booking. For larger groups, you can also share a group link so everyone books their own treatment together.' },
      { q: 'Can I choose my therapist?', a: 'Where the spa lists its therapists, you can pick one while booking, or leave it to the spa.' },
      { q: 'Do I get a reminder?', a: 'Yes. Booking updates come by message and email, and you can add the appointment to your calendar from My Bookings.' }
    ]
  },
  {
    group: 'Payments',
    items: [
      { q: 'How can I pay?', a: 'Pay online with a card, UPI, wallet or net banking through Razorpay, or pay at the spa where it offers that. The total is shown before you confirm.' },
      { q: 'Can I use a discount code?', a: 'Yes. Enter it at checkout. The discount is checked and shown before you pay.' },
      { q: 'Can I get a GST invoice?', a: 'Invoices for your bookings are available from My Bookings once the payment is complete.' }
    ]
  },
  {
    group: 'Changes and cancellations',
    items: [
      { q: 'How do I reschedule or cancel?', a: <>Open <Link className="underline" to="/me/bookings">My Bookings</Link> and choose the appointment. You can change or cancel it up to the spa’s cut-off, which is 15 minutes before the start unless the spa sets a longer window.</> },
      { q: 'Will I get a refund?', a: <>If you cancel within the policy, yes, less any fee the spa’s policy sets. The amount is shown before you confirm. See the <Link className="underline" to="/refund-policy">cancellation & refund policy</Link>.</> },
      { q: 'What if the spa cancels?', a: 'You get a full refund of what you paid online, and any package session you used is returned.' }
    ]
  },
  {
    group: 'Packages, gift cards and rewards',
    items: [
      { q: 'How do wellness packages work?', a: <>A package gives you a set number of sessions to use within its validity at the spas it covers. Buy one on <Link className="underline" to="/packages">Packages</Link> and choose it when you book.</> },
      { q: 'How do gift cards work?', a: <>Buy one on <Link className="underline" to="/gift-cards">Gift cards</Link>. The recipient gets a code by email, which they can use at checkout over as many bookings as they like until the balance runs out, for one year.</> },
      { q: 'Do I earn rewards?', a: 'Yes. Your account collects points and you can invite friends with a referral link. See Profile, points & referrals in your account menu.' }
    ]
  },
  {
    group: 'Your account',
    items: [
      { q: 'How do I sign in?', a: 'With your email or mobile number and password, a one-time code or email link, or with Google.' },
      { q: 'I forgot my password.', a: <>Use <Link className="underline" to="/auth/password">Forgot password</Link> on the sign-in page, or sign in with a one-time code instead.</> },
      { q: 'How do I delete my account?', a: 'Go to your account settings and choose to delete your account. Our privacy policy explains what happens to your data.' }
    ]
  },
  {
    group: 'For spa owners',
    items: [
      { q: 'How do I list my spa?', a: <>Create a spa owner account from <Link className="underline" to="/partners">List your spa</Link>. If your spa is already on Google Maps, you can claim it and we fill in most details for you.</> },
      { q: 'When does my spa go live?', a: 'New spas stay unpublished until our team has checked them and verification is complete.' }
    ]
  }
];

export function FaqPage() {
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <InfoHero eyebrow="Help centre" title="Frequently asked questions">
        <p>Quick answers about booking, payments, changes, packages and your account.</p>
      </InfoHero>
      <nav aria-label="Topics" className="faq-topics">
        {FAQ.map((g, i) => <a key={g.group} href={`#faq-${i}`}>{g.group}</a>)}
      </nav>
      {FAQ.map((g, i) => (
        <section key={g.group} id={`faq-${i}`} className="faq-group" aria-labelledby={`faq-${i}-title`}>
          <h2 id={`faq-${i}-title`}>{g.group}</h2>
          <div className="faq-list">
            {g.items.map((item) => (
              <details key={item.q} className="faq-item">
                <summary>{item.q}</summary>
                <div className="faq-answer">{item.a}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
      <HelpBand />
    </div>
  );
}

/* ------------------------------------------------------------------ List your spa */

const PARTNER_STEPS = [
  { title: 'Create your account', text: 'Sign up as a spa owner with your email or mobile number.' },
  { title: 'Add your spa', text: 'Claim your Google Maps listing to fill in most details, or add your spa by hand: treatments, prices, photos and hours.' },
  { title: 'Get verified', text: 'Upload your business details. Your spa stays unpublished until our team has checked it.' },
  { title: 'Go live', text: 'Guests can find you, see your menu and book. You run the day from your dashboard.' }
];

const PARTNER_FEATURES = [
  { symbol: '◷', title: 'Bookings your way', text: 'Confirm bookings instantly, accept requests, or take enquiries. Set therapists, rooms, hours and the times you take bookings.' },
  { symbol: '₹', title: 'Payments and payouts', text: 'Guests pay online or at your desk. Track every payment, refund and payout to your bank account in one place.' },
  { symbol: '✦', title: 'A storefront that sells', text: 'Photos, your full treatment menu with prices and durations, therapists and reviews, plus a shareable link for WhatsApp and social.' },
  { symbol: '✳', title: 'Offers and packages', text: 'Run discount codes and wellness packages to bring guests back.' },
  { symbol: '◎', title: 'Front desk ready', text: 'Add front-desk staff to run the day’s appointments and take payments, without access to your settings.' },
  { symbol: '∞', title: 'Reports and invoices', text: 'GST invoices, financial reports, reviews to reply to, and alerts when a booking needs you.' }
];

export function PartnersPage() {
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <InfoHero eyebrow="Nirvana Partners" title="List your spa on Nirvana"
        actions={<>
          <Button as={Link} to="/owner/signup">Create a spa owner account <span aria-hidden="true">↗</span></Button>
          <Link to="/owner/login" className="about-link">Already a partner? Sign in</Link>
        </>}>
        <p>Reach guests looking for spa and massage time near them, and run bookings, payments and payouts from one calm
          workspace.</p>
      </InfoHero>

      <section className="about-section" aria-labelledby="partner-features">
        <p className="about-eyebrow">What you get</p>
        <h2 id="partner-features">Everything to run your spa online</h2>
        <ul className="about-grid">
          {PARTNER_FEATURES.map((f) => (
            <li key={f.title} className="about-card">
              <span aria-hidden="true" className="about-symbol">{f.symbol}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="about-owners" aria-labelledby="partner-steps">
        <div>
          <p className="about-eyebrow">How it works</p>
          <h2 id="partner-steps">Live in four steps</h2>
          <p>Creating an account is free. Nirvana earns a commission on bookings made through Nirvana; your rate is agreed
            with you before your spa goes live.</p>
          <div className="about-actions">
            <Button as={Link} to="/owner/signup">Get started</Button>
            <Link to="/contact" className="about-link">Talk to us first</Link>
          </div>
        </div>
        <ol className="partner-steps">
          {PARTNER_STEPS.map((s, i) => (
            <li key={s.title}>
              <span aria-hidden="true">{i + 1}</span>
              <div><strong>{s.title}</strong><p>{s.text}</p></div>
            </li>
          ))}
        </ol>
      </section>
      <HelpBand />
    </div>
  );
}

/* ------------------------------------------------------------------ Corporate wellness */

const CORPORATE_POINTS = [
  { symbol: '◎', title: 'Sessions for your team', text: 'Set up a corporate plan with a number of spa sessions for your employees to use at participating spas.' },
  { symbol: '✦', title: 'Simple for employees', text: 'Employees book like any guest and use their corporate benefit at checkout. They see their benefits in their account.' },
  { symbol: '₹', title: 'Clear for you', text: 'We set up your company, your employee list and the plan with you, and keep track of every session used.' },
  { symbol: '✳', title: 'Gift cards for occasions', text: 'Send gift cards for birthdays, milestones and thank-yous, usable at spas on Nirvana for a year.' }
];

export function CorporatePage() {
  return (
    <div className="about-page info-page mx-auto max-w-6xl px-4">
      <InfoHero eyebrow="For companies" title="Corporate wellness with Nirvana"
        actions={<>
          <Button as={Link} to="/contact">Talk to our team <span aria-hidden="true">↗</span></Button>
          <Button as={Link} to="/gift-cards" variant="secondary">Gift cards</Button>
        </>}>
        <p>Give your people time to rest and reset. Nirvana sets up spa and massage sessions your team can book
          themselves, at spas near home or work.</p>
      </InfoHero>
      <section className="about-section" aria-labelledby="corporate-how">
        <p className="about-eyebrow">How it works</p>
        <h2 id="corporate-how">A wellness benefit people actually use</h2>
        <ul className="about-grid about-grid-2">
          {CORPORATE_POINTS.map((f) => (
            <li key={f.title} className="about-card">
              <span aria-hidden="true" className="about-symbol">{f.symbol}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="about-cta">
        <div>
          <p className="about-eyebrow">Get in touch</p>
          <h2>Tell us about your team.</h2>
          <p>Email <SupportEmailLink /> with your company name, city and team size, and we will put a plan together with you.</p>
        </div>
        <div className="about-actions">
          <Button as={Link} to="/contact">Contact us</Button>
        </div>
      </section>
    </div>
  );
}
