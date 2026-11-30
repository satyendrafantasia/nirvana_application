# Build the Nirvana Android app

A brief for an AI coding agent or a developer. Hand it over as is.

## Goal
Ship an Android app for Nirvana Wellness (spa discovery and booking, live at https://nirvana-spa.in)
on Google Play. Guests must be able to do everything they can on the website: search spas, view a spa,
book and pay, manage bookings, reviews, saved spas, gift cards, packages, notifications and their account.
Spa owners and front-desk staff should also be able to use the owner dashboard (/owner) in the app.
Admin screens can stay available but need no special mobile work.

## Approach (do not rewrite the app)
Wrap the existing React frontend with **Capacitor 6** and add native plugins where a WebView falls short.
One codebase must keep serving both the website and the app. Every change must leave the website working
exactly as today: gate native-only code behind `Capacitor.isNativePlatform()`.

## The codebase
- Repository root: Spring Boot backend (`src/main/java/com/nirvana/application`, Java 17, MariaDB, Flyway).
- `frontend/`: React 18, TypeScript, Vite 6, Tailwind 3, React Router 7, TanStack Query 5, axios, Firebase 13.
  - Build: `npm run build` → `frontend/dist`. Tests: `npx vitest run`, `npx tsc --noEmit -p tsconfig.json`, `npx eslint src`.
  - API client: `frontend/src/api/client.ts`. It already detects Capacitor (`globalThis.Capacitor.isNativePlatform()`)
    and then keeps the refresh token in memory and sends a bearer token instead of cookies.
    `VITE_API_BASE_URL` sets the API origin (empty on the web = same origin).
  - `vite.config.ts` pre-renders SEO pages for the website; the app doesn't need them, but the build must still pass.
- Backend CORS: `CORS_ALLOWED_ORIGINS` (application.yaml `cors.allowed-origins`).

## Requirements
1. **Project setup**
   - Add Capacitor to `frontend/`: app id `in.nirvanaspa.app`, name "Nirvana", `webDir: dist`.
   - Add an `android/` project with minSdk 24 and target/compile SDK 35.
   - Add an npm script, `build:android`, that builds with `VITE_API_BASE_URL=https://nirvana-spa.in` and runs `cap sync android`.
2. **API and sign-in**
   - The app talks to `https://nirvana-spa.in/api`.
   - Add the WebView origin (`https://localhost`) to the production CORS allow-list. Don't open CORS to everything.
   - Keep the memory auth transport. To keep guests signed in between launches, store the refresh token with an
     encrypted store: Android Keystore through a maintained plugin such as `capacitor-secure-storage-plugin`.
     Never use plain Preferences or localStorage for it.
   - Sign-out must clear it.
   - The backend's refresh-token rotation and device fingerprint header must keep working.
3. **Google sign-in**
   - Firebase popup or redirect sign-in doesn't work in a WebView. Use `@capacitor-firebase/authentication`
     (native Google sign-in), then send the Firebase ID token to the same backend endpoint the website uses
     (see `frontend/src/pages/Auth/GoogleSignIn.tsx` and `authApi.ts`).
   - Phone OTP and email/password sign-in must work unchanged.
   - Email-link sign-in (`/auth/email-link`) must open the app through App Links.
4. **Payments (Razorpay)**
   - Checkout is loaded in `frontend/src/api/paymentApi.ts` and `packageApi.ts` (`loadRazorpay`).
   - Make it work in the app: either confirm the web checkout works inside the WebView, UPI intents included
     (opening GPay, PhonePe and Paytm), or use the Razorpay Android SDK through a Capacitor plugin.
   - Payment verification stays on the backend exactly as today. Test with Razorpay test keys only.
5. **Deep links**
   - Android App Links for `https://nirvana-spa.in`, so these open in the app when it's installed:
     `/spas/:id`, `/s/:id/...`, `/me/bookings?review=…`, `/owner/booking-alerts/:id`, `/auth/email-link`.
   - Serve `/.well-known/assetlinks.json` from the website (add it to `frontend/public/.well-known/`).
6. **Native behaviour**
   - **Hardware back button:** go back in router history, and exit only from the home screen.
   - **External links** (WhatsApp `wa.me`, Google Maps directions, phone `tel:`, email): open in the matching app
     or the system browser through `@capacitor/app-launcher` / `@capacitor/browser`, never inside the WebView.
   - **"Spas near me":** use `@capacitor/geolocation`, asking for location permission only when tapped.
   - **Files** (invoice PDFs, CSV exports, data download): save with `@capacitor/filesystem` and open with
     `@capacitor/share` or the file opener. Blob downloads don't work in a WebView.
   - **Look:** status bar and splash screen in the brand colours (Tailwind `primary` palette); adaptive icons made
     from `frontend/public/icon-512.png`.
   - **Offline:** show a clear "You're offline" screen with a Retry button instead of a blank page.
7. **Push notifications (FCM)**
   - Add `@capacitor/push-notifications`.
   - Backend: add an endpoint to register and unregister a device's FCM token for the signed-in user (new table via
     a Flyway migration, unique per token).
   - Send FCM pushes wherever the app already notifies by email/SMS/WhatsApp: booking confirmed, reminder,
     cancelled or moved, review request (`BookingLifecycleService`, `NotificationService` implementations), and the
     spa-owner new-booking alerts (`OwnerPush` / `PushAlerts`).
   - Tapping a notification opens the matching screen.
   - The in-app bell (`NotificationBell.tsx`) must stay in step.
8. **Play Store readiness**
   - Release signing config read from environment or CI secrets, never committed.
   - `versionCode` and `versionName` from `package.json`.
   - The privacy policy URL is https://nirvana-spa.in/privacy.
   - Draft the Data safety answers: account data, phone/email, approximate and precise location, payment
     handled by Razorpay, crash logs if added.
   - Add a GitHub Actions workflow that builds a signed AAB on tags.

## Constraints
- Don't change backend behaviour beyond the additions listed (CORS origin, device token endpoint and table,
  FCM sending). Every backend change needs tests and must pass the existing suite.
- Don't commit secrets: keystores, `google-services.json` values, Razorpay keys or Firebase keys.
  Document which values to set and where.
- Keep the web build, tests, lint and type check green. Native-only code goes behind platform checks or in
  small `native/` modules with web fallbacks.
- Accessibility: keep the existing labels; tap targets at least 48dp; works at 200% font size.

## Done when
- A debug APK runs on an Android 8+ emulator and a real device, against production APIs, with a test account.
- On the device:
  - A guest can sign in (password, OTP, Google), search, open a spa, book, pay with Razorpay in test mode,
    see the booking, cancel it, rate a visit, save a spa, and get a push notification.
  - An owner can open /owner and accept a booking from a push notification.
- App Links open the app from a link on nirvana-spa.in.
- A signed release AAB is produced by CI.
- A README section in `frontend/README.md` explains: setup, environment values, building, running on a device,
  release signing and publishing.

## What the project owner provides before release
- A Play Console account and a release keystore.
- The Firebase project's Android app (`google-services.json`).
- Razorpay live keys.
