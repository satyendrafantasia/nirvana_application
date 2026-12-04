import { Link } from 'react-router-dom';
import Button from '../../components/common/Button';
import { ProductAttribution, SupportEmailLink } from '../../components/common/CompanyInfo';
import ContactForm from './ContactForm';

const GUEST_FEATURES = [
  {
    symbol: '◎',
    title: 'Find the right spa',
    text: 'Search by area, city, spa name or treatment. Narrow it down by rating, price or what is open now, or see spas near you on Google Maps.'
  },
  {
    symbol: '✦',
    title: 'See it before you go',
    text: 'Photos, every treatment with its duration and price, the therapists, guest reviews and exactly where the spa is.'
  },
  {
    symbol: '◷',
    title: 'Book in minutes',
    text: 'Pick a treatment, how many guests, a therapist if you like, and a free time. Some spas confirm straight away; others accept a request or reply to an enquiry.'
  },
  {
    symbol: '₹',
    title: 'Pay your way',
    text: 'Pay securely online, or pay at the spa where it offers that. The total is shown before you confirm.'
  },
  {
    symbol: '✳',
    title: 'Packages and gift cards',
    text: 'Wellness packages for regular visits, and gift cards to send someone a little time for themselves.'
  },
  {
    symbol: '∞',
    title: 'Everything in one place',
    text: 'My Bookings keeps every appointment, with calendar invites and reminders. Reschedule or cancel within the spa’s policy, save favourite spas, leave reviews and earn rewards.'
  }
];

const OWNER_FEATURES = [
  'List treatments, prices, photos and opening hours',
  'Set therapists, rooms and the times you take bookings',
  'Accept bookings and take payments online or at the desk',
  'Run discount codes and wellness packages',
  'Issue GST invoices and track payouts',
  'Reply to reviews and keep guests coming back'
];

export function AboutPage() {
  return (
    <div className="about-page mx-auto max-w-6xl px-4">
      <section className="about-hero">
        <p className="about-eyebrow">About us</p>
        <h1>About Nirvana Wellness</h1>
        <p className="about-lead">
          Nirvana Wellness is a simpler way to find and book spa time. Search by city, spa name or treatment, compare
          services and prices side by side, and book a time that suits you, without the calls back and forth.
        </p>
        <div className="about-attribution"><ProductAttribution /></div>
        <div className="about-actions">
          <Button as={Link} to="/spas">Browse spas <span aria-hidden="true">↗</span></Button>
          <Button as={Link} to="/packages" variant="secondary">Wellness packages</Button>
        </div>
      </section>

      <section className="about-section" aria-labelledby="about-guests">
        <p className="about-eyebrow">For guests</p>
        <h2 id="about-guests">What you can do on Nirvana</h2>
        <ul className="about-grid">
          {GUEST_FEATURES.map((f) => (
            <li key={f.title} className="about-card">
              <span aria-hidden="true" className="about-symbol">{f.symbol}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="about-owners" aria-labelledby="about-owners">
        <div>
          <p className="about-eyebrow">For spa owners</p>
          <h2 id="about-owners">Nirvana Partners</h2>
          <p>
            A calm workspace for running your spa online. Guests find you, see your menu and book, and you manage the
            day from one dashboard. New spas stay unpublished until our team has checked them.
          </p>
          <div className="about-actions">
            <Button as={Link} to="/owner/signup">List your spa</Button>
            <Link to="/owner/login" className="about-link">Owner sign in</Link>
          </div>
        </div>
        <ul className="about-checklist">
          {OWNER_FEATURES.map((f) => <li key={f}>{f}</li>)}
        </ul>
      </section>

      <section className="about-section" aria-labelledby="about-how">
        <p className="about-eyebrow">How we work</p>
        <h2 id="about-how">Clear, and on your side</h2>
        <div className="about-grid about-grid-3">
          <div className="about-card">
            <h3>Prices from the spa</h3>
            <p>Treatments, prices and free times come from each spa, and are checked again when you book.</p>
          </div>
          <div className="about-card">
            <h3>More choice, clearly marked</h3>
            <p>Nearby search also shows spas from Google Maps, so you see more options. Spas you can book on Nirvana are marked.</p>
          </div>
          <div className="about-card">
            <h3>Your details stay yours</h3>
            <p>We use your contact details to sign you in and manage your appointments. Read our <Link className="underline" to="/privacy">privacy policy</Link>.</p>
          </div>
        </div>
      </section>

      <section className="about-cta">
        <div>
          <p className="about-eyebrow">Questions?</p>
          <h2>We’re happy to help.</h2>
          <p>Email <SupportEmailLink /> or open a booking support case.</p>
        </div>
        <div className="about-actions">
          <Button as={Link} to="/contact">Contact us</Button>
          <Button as={Link} to="/support" variant="secondary">Booking support</Button>
        </div>
      </section>
    </div>
  );
}

export function ContactPage() {
  return (
    <div className="about-page contact-page mx-auto max-w-6xl px-4">
      <section className="about-hero contact-hero">
        <p className="about-eyebrow">Contact us</p>
        <h1>Talk to the Nirvana team</h1>
        <p className="about-lead">
          Questions about Nirvana, your data, or listing your spa? Send us a message and a real person will reply,
          usually within one working day.
        </p>
        <div className="about-attribution"><ProductAttribution /></div>
      </section>

      <div className="contact-layout">
        <ContactForm />
        <aside className="contact-aside" aria-label="Other ways to reach us">
          <div className="contact-option">
            <h2>Help with a booking</h2>
            <p>For an appointment, payment or refund, open a support case. Include your booking reference if you have one.</p>
            <Link to="/support" className="about-link">Contact booking support</Link>
          </div>
          <div className="contact-option">
            <h2>Email us</h2>
            <p>For general and privacy enquiries you can also write to <SupportEmailLink />.</p>
          </div>
          <div className="contact-option">
            <h2>Own a spa?</h2>
            <p>List your spa on Nirvana and take bookings online.</p>
            <Link to="/owner/signup" className="about-link">List your spa</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
