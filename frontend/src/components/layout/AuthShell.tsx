import type { ReactNode } from 'react';

/**
 * Sign-in, sign-up and verification pages: the form on a soft card, beside a spa photo with a short
 * welcome. The photo is decoration only and hides on small screens, where the form comes first.
 */
export default function AuthShell({ owner = false, children }: { owner?: boolean; children: ReactNode }) {
  return (
    <div className="auth-shell mx-auto max-w-6xl px-4">
      <div className="auth-form">{children}</div>
      <aside className="auth-art" aria-hidden="true">
        <picture>
          <source type="image/webp" sizes="(max-width: 1023px) 0px, 520px"
            srcSet="/hero-spa-480.webp 480w, /hero-spa-800.webp 800w, /hero-spa.webp 1100w" />
          <img src="/hero-spa-800.jpg" alt="" loading="lazy" decoding="async" sizes="(max-width: 1023px) 0px, 520px"
            srcSet="/hero-spa-480.jpg 480w, /hero-spa-800.jpg 800w, /hero-spa.jpg 1100w" />
        </picture>
        <div className="auth-art-copy">
          <p className="auth-art-eyebrow">{owner ? 'Nirvana Partners' : 'Your everyday escape'}</p>
          <p className="auth-art-title">{owner ? <>Fill your rooms.<br />Run your spa.</> : <>Less rush.<br />More ritual.</>}</p>
          <p className="auth-art-note">
            {owner ? 'Bookings, payments, payouts and reviews in one calm workspace.' : 'Book spa and massage time in minutes, and keep every visit in one place.'}
          </p>
        </div>
        <span className="auth-art-symbol">✳</span>
      </aside>
    </div>
  );
}
