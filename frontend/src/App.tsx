import { Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import HomeHero from './pages/Home/HomeHero';
import PageHead from './seo/PageHead';
import AppRouter from './routes/AppRouter';
import Navbar from './components/layout/Navbar';
import AuthShell from './components/layout/AuthShell';
import Footer from './components/layout/Footer';
import Toast from './components/common/Toast';
import PendingReferral from './components/rewards/PendingReferral';

function App() {
  const { pathname } = useLocation();
  // Admin and spa-owner tools share a calmer "console" look; sign-in and sign-up pages keep the public one.
  // Tool pages under /features opt in themselves, since some of them are for guests.
  const consoleArea = /^\/(admin|staff)(\/|$)/.test(pathname) ? 'admin'
    : /^\/owner(\/|$)/.test(pathname) && !/^\/owner\/(login|signup)/.test(pathname) ? 'owner' : undefined;
  // Sign-in pages share a split layout with a spa photo; a guest's own pages and the help and
  // company pages share the lighter "guest" look.
  const authPage = /^\/(auth\/(login|register|otp|password|email-link)|owner\/(login|signup))(\/|$)/.test(pathname);
  const guestArea = !consoleArea && !authPage &&
    /^\/(me|support|gift-cards|about|contact|privacy|terms|discover|refund-policy|faq|partners|corporate-wellness|offers|cities|treatments)(\/|$)/.test(pathname);
  const area = consoleArea ? 'console-area' : guestArea ? 'guest-area' : authPage ? 'auth-area' : '';
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f8f2]">
      <PageHead /><a className="sr-only focus:not-sr-only" href="#main">Skip to content</a>
      <Navbar />
      <main id="main" data-console={consoleArea} className={`${area} flex-1 min-w-0`.trim()}>
        <Suspense fallback={pathname === '/' ? (
          <div className="home-shell mx-auto max-w-6xl px-4 py-10"><HomeHero /></div>
        ) : <p className="min-h-screen p-6" role="status">Loading page…</p>}>
          {authPage ? <AuthShell owner={pathname.startsWith('/owner')}><AppRouter /></AuthShell> : <AppRouter />}
        </Suspense>
      </main>
      <Footer />
      <Toast />
      <PendingReferral />
    </div>
  );
}

export default App;
