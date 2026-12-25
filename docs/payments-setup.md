# NutriTone store subscriptions — setup

Code is wired for RevenueCat (`react-native-purchases`). Nothing charges
money until the steps below are done. Confirmed pricing: **₹19 / 2-day
intro offer, ₹149/month, ₹999/year**. The post-trial billing sequence
(what the ₹19 offer converts into) is **not yet confirmed** — see
"Open decision" below.

## How it works

- `src/features/premium/purchases-service.ts` configures RevenueCat with
  platform keys from env, identifies the user with their Supabase user id
  (`logIn`), and no-ops gracefully (dev-mode paywall) when keys are missing
  or the native module is absent (Expo Go / web).
- Entitlement: `premium`. Offering: `default` (current).
  Products: `nutritone_premium_monthly`, `nutritone_premium_annual`.
- Intro offer: ₹19 / 2 days (`TRIAL_OFFER` in `purchases-core.ts`).
  `productId` is `null` — **no store product exists yet** because the
  post-trial billing sequence is unconfirmed. Do not invent a product id.
- `usePremium()` (premium-store) exposes `isPremium` app-wide. Nothing is
  gated yet — decide which features are premium-only before launch.
- Server mirror: RevenueCat webhook → `supabase/functions/revenuecat-webhook`
  → `public.subscriptions` (RLS: users read only their own row).

## Remaining steps (Aniket)

1. **Store accounts**: Apple Developer Program ($99/yr) and Google Play
   Console ($25 one-time), app records for `com.nutriai.app` (rename bundle
   id first if NutriTone branding requires it — decide before creating).
2. **Create subscription products** in App Store Connect and Play Console:
   `nutritone_premium_monthly` (₹149/month) and `nutritone_premium_annual`
   (₹999/year), with localised names/descriptions, and (Apple) a
   subscription group + review screenshot.
3. **Open decision — ₹19 intro offer billing sequence.** The business must
   confirm what the ₹19 / 2-day offer actually is before any product is
   created. The options are materially different:
   - a standalone non-renewing 2-day purchase (maps to RevenueCat
     `NON_RENEWING_PURCHASE`; entitlement must then expire — verify the
     webhook grants only time-boxed access);
   - an introductory offer attached to the monthly subscription
     (store-side intro pricing; ₹19 then ₹149/month auto-renew);
   - a 2-day trial that converts into a user-selected monthly or annual
     plan (requires a post-trial plan-picker flow that does not exist yet).
   Only after this decision: create the product, set `TRIAL_OFFER.productId`,
   and wire the purchase path. Until then the paywall shows the offer as
   information only.
4. **RevenueCat project**: create project + iOS/Android apps, import the
   store products, create entitlement `premium`, attach both products,
   create offering `default` with monthly + annual packages, mark current.
5. **API keys**: copy the public SDK keys into `.env` (see `.env.example`):
   `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`.
   These are public keys, safe in the app; never put secret keys in env
   vars prefixed `EXPO_PUBLIC_`.
6. **Supabase**: apply migration `20261224000000_subscriptions.sql`
   (`supabase db push`), deploy the webhook
   (`supabase functions deploy revenuecat-webhook --no-verify-jwt`), set
   secret `REVENUECAT_WEBHOOK_SECRET` to a long random value, then in
   RevenueCat → Integrations → Webhooks add the function URL
   (`https://<project-ref>.functions.supabase.co/revenuecat-webhook`) with
   the same value as the Authorization header.
7. **Dev build**: RevenueCat needs native code — Expo Go will show the
   dev-mode paywall. Build with EAS:
   `npx eas-cli build --profile development` (add an `eas.json` development
   profile if missing), install on a device, sign in, open Profile →
   Go Premium.
8. **Test purchases**: use App Store sandbox tester / Play license tester
   accounts; verify purchase, restore, expiry, and that the
   `subscriptions` row updates via the webhook.
9. **Legal**: replace placeholder Terms/Privacy URLs in
   `PaywallScreen.tsx` with real pages (required by both stores), and add
   subscription terms to the store listings.

## Notes

- Digital subscriptions inside the store apps must use store billing
  (this setup). Do not add Razorpay checkout inside the app.
- Store commission is typically 15% (small-business programmes) to 30%.
