import { CITIES, TREATMENTS } from '../pages/Info/exploreData';

export interface PageMeta {
  title: string;
  summary: string;
  index?: boolean;
}
export const pageMeta: Record<string, PageMeta> = {
  '/about': {
    title: 'About Nirvana Wellness',
    summary:
      'Learn how Nirvana Wellness helps people find spas, compare treatments and book appointments across India.',
    index: true
  },
  '/packages': {
    title: 'Spa packages and wellness passes',
    summary:
      'Compare wellness passes, included sessions, participating spas and package prices before choosing a plan.',
    index: true
  },
  '/contact': {
    title: 'Contact Nirvana Wellness',
    summary:
      'Contact our team about appointments, payments, refunds or privacy, or open a booking support case.',
    index: true
  },
  '/privacy': {
    title: 'Privacy policy',
    summary:
      'Read how Nirvana handles account, appointment and payment information and how to make a privacy request.',
    index: true
  },
  '/terms': {
    title: 'Booking terms',
    summary:
      'Review the terms for appointments, spa services, cancellations, packages and payments on Nirvana.',
    index: true
  },
  '/refund-policy': {
    title: 'Cancellation and refund policy',
    summary:
      'How to cancel or reschedule a spa appointment on Nirvana, cancellation fees, and when and how refunds are paid.',
    index: true
  },
  '/faq': {
    title: 'Help centre and FAQs',
    summary:
      'Answers to common questions about booking spas, payments, cancellations, refunds, packages, gift cards and your account.',
    index: true
  },
  '/partners': {
    title: 'List your spa on Nirvana',
    summary:
      'Get online bookings, a spa page, scheduling and payouts. Create a free partner account and list your spa on Nirvana.',
    index: true
  },
  '/corporate-wellness': {
    title: 'Corporate wellness',
    summary:
      'Spa and massage benefits for your team: wellness passes, gift cards and company offers at spas across India.',
    index: true
  },
  '/offers': {
    title: 'Spa offers and discount codes',
    summary: 'Current offers and discount codes from spas on Nirvana. Copy a code and use it at checkout.',
    index: true
  },
  '/cities': {
    title: 'Spas by city',
    summary: 'Find spas and massage centres to book in Delhi, Gurugram, Noida, Mumbai, Bengaluru and more cities.',
    index: true
  },
  '/treatments': {
    title: 'Spa treatments guide',
    summary: 'A quick guide to common spa treatments, from Swedish and deep tissue massage to facials, and spas that offer them.',
    index: true
  },
  ...Object.fromEntries(CITIES.map((c) => ['/cities/' + c.slug, {
    title: `Spas in ${c.name}`,
    summary: `Compare spas in ${c.name}: treatments, prices, photos and reviews. Book a spa appointment online on Nirvana.`,
    index: true
  }])),
  ...Object.fromEntries(TREATMENTS.map((t) => ['/treatments/' + t.slug, {
    title: t.name,
    summary: `${t.short} What to expect from a ${t.name.toLowerCase()}, who it suits, and spas on Nirvana that offer it.`,
    index: true
  }])),
  '/auth/login': {
    title: 'Customer sign in',
    summary:
      'Sign in to continue a booking, view your appointments and manage your wellness passes.'
  },
  '/auth/register': {
    title: 'Create a customer account',
    summary: 'Verify your email or phone to create your Nirvana Wellness account.'
  },
  '/auth/otp': {
    title: 'Sign in with a code',
    summary: 'Verify your identity to continue to your Nirvana account.'
  },
  '/auth/password': {
    title: 'Reset your password',
    summary: 'Recover access to your Nirvana Wellness account.'
  },
  '/auth/email-link': {
    title: 'Verify your email link',
    summary: 'Complete your secure Nirvana email verification.'
  },
  '/auth/social/callback': {
    title: 'Complete sign-in',
    summary: 'Finish connecting your sign-in provider to Nirvana.'
  },
  '/owner/login': {
    title: 'Spa owner sign in',
    summary: 'Sign in to manage your spa, team and appointment schedule.'
  },
  '/owner/signup': {
    title: 'Register as a spa owner',
    summary: 'Create an owner account to manage your spa on Nirvana.'
  },
  '/support': {
    title: 'Booking support',
    summary: 'Ask for help with a booking, a payment or a refund.'
  },
  '/spas': {
    title: 'Browse spas and treatments',
    summary: 'Find spas by city and compare their services, prices and availability.'
  },
  '/404': {
    title: 'Page not found',
    summary: 'Return to Nirvana Wellness or browse spas and treatments.'
  }
};
export const staticPagePaths = Object.keys(pageMeta).filter(
  (path) => path !== '/spas' && path !== '/404'
);
