# NutriTone store subscriptions — setup

Code is wired for RevenueCat (`react-native-purchases`). Nothing charges
money until the steps below are done. Confirmed pricing:

- **Monthly**: ₹19 intro phase (2 days) → auto-renews at ₹149/month until cancelled.
- **Annual**: ₹999/year direct, no intro offer, renews at ₹999/year unless cancelled.

The ₹19 offer is an **introductory pricing phase on the monthly subscription**
— not a standalone product.

## How it works

- `src/features/premium/purchases-service.ts` configures RevenueCat with
  platform keys from env, identifies the user with their Supabase user id
  (`logIn`), and no-ops gracefully (dev-mode paywall) when keys are missing
  or the native module is absent (Expo Go / web).
- Entitlement: `premium`. Offering: `default` (current).
  Products: `nutritone_premium_monthly`, `nutritone_premium_annual`.
- `purchases-core.ts` derives the intro offer from the store product
  (`introPrice` on Apple / `subscriptionOptions[].pricingPhases[]` on
  Google Play). `INTRO_OFFER_FALLBACK` (₹19 / 2 days) is display-only when
  products aren't configured.
- `usePremium()` (premium-store) exposes `isPremium` app-wide. Premium state
  comes from RevenueCat `CustomerInfo` entitlements, never from the client.
- Server mirror: RevenueCat webhook → `supabase/functions/revenuecat-webhook`
  → `public.subscriptions` (RLS: users read only their own row; ordering
  guard via `last_event_at` prevents stale events regressing state).
- `supabase/functions/sync-entitlement` closes the purchase→webhook gap: the
  app calls it after purchase/restore, it verifies the entitlement against
  the RevenueCat REST API with `REVENUECAT_SECRET_API_KEY`, and upserts the
  same `subscriptions` row. The user id comes only from the verified JWT.
- Server-side enforcement lives in migration `20261230000000_premium_enforcement.sql`:
  `public.is_premium()` (unexpired row in active/cancelled/billing_issue),
  `public.plan_limits` (Free 2 scans/5 coach msgs, Premium 10/50 — update
  rows via service role to retune), and per-plan caps inside
  `claim_food_recognition`, `claim_food_recognition_v2` and
  `reserve_coach_inference`.

## Platform compatibility findings

**Google Play**: subscription "offers" support offer phases with a
`SINGLE_PAYMENT` (non-recurring) payment mode using ISO-8601 billing
periods. Play Console's offer-phase model should allow a ₹19 / 2-day
single-payment phase followed by the ₹149/month recurring base phase.
However, minimum intro/offer durations have historically been constrained
(3-day minimum in older Play Billing Library docs); the current Play
Console offer-phase UI must be verified during product creation. If Play
rejects a 2-day phase, flag it — do not silently substitute 3 days.

**Apple App Store**: introductory offers are limited to three types —
free trial (min 3 days), pay-as-you-go (recurring discounted price), or
pay-up-front (one-time price, **minimum 1 month**). **Apple cannot express
a ₹19 / 2-day intro price.** No 2-day intro is possible on iOS without a
code workaround. Reported as a hard platform limitation.

**RevenueCat**: surfaces the intro via `PurchasesStoreProduct.introPrice`
(iOS) and `subscriptionOptions` pricing phases (Android). The app reads
whichever the SDK provides; renewal prices come from the store, not
hardcoded strings.

## Remaining steps (Aniket)

1. **Store accounts**: Apple Developer Program ($99/yr) and Google Play
   Console ($25 one-time), app records for `com.nutriai.app` (rename bundle
   id first if NutriTone branding requires it — decide before creating).
2. **Create subscription products**:
   - `nutritone_premium_monthly` (₹149/month) with an introductory offer
     phase of ₹19 / 2 days (Google Play: offer phase, SINGLE_PAYMENT mode;
     Apple: **blocked** — pay-up-front intro minimum is 1 month, see above).
   - `nutritone_premium_annual` (₹999/year), no intro offer.
   With localised names/descriptions, and (Apple) a subscription group +
   review screenshot.
3. **RevenueCat project**: create project + iOS/Android apps, import the
   store products, create entitlement `premium`, attach both products,
   create offering `default` with monthly + annual packages, mark current.
4. **API keys**: copy the public SDK keys into `.env` (see `.env.example`):
   `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`.
   These are public keys, safe in the app; never put secret keys in env
   vars prefixed `EXPO_PUBLIC_`.
5. **Supabase**: apply migrations `20261227000000_subscriptions.sql`,
   `20261228000000_export_subscriptions.sql`,
   `20261229000000_subscription_event_ordering.sql` and
   `20261230000000_premium_enforcement.sql`
   (`supabase db push`), deploy the functions
   (`supabase functions deploy revenuecat-webhook --no-verify-jwt` and
   `supabase functions deploy sync-entitlement`), set secrets
   `REVENUECAT_WEBHOOK_SECRET` (long random value, also the webhook
   Authorization header) and `REVENUECAT_SECRET_API_KEY` (RevenueCat secret
   API key for the REST verify call), then in
   RevenueCat → Integrations → Webhooks add the webhook function URL
   (`https://<project-ref>.functions.supabase.co/revenuecat-webhook`) with
   the same secret value.
6. **Dev build**: RevenueCat needs native code — Expo Go will show the
   dev-mode paywall. Build with EAS:
   `npx eas-cli build --profile development`, install on a device,
   sign in, open Profile → Go Premium.
7. **Test purchases**: use App Store sandbox tester / Play license tester
   accounts; verify purchase, intro→renewal conversion, restore, expiry,
   cancellation before renewal, and that the `subscriptions` row updates
   via the webhook.
8. **Legal**: replace placeholder Terms/Privacy URLs in
   `PaywallScreen.tsx` with real pages (required by both stores), and add
   subscription terms to the store listings.
9. **iOS decision (blocking)**: decide whether to ship iOS without the ₹19
   intro (monthly at ₹149 directly), use a 1-month pay-up-front intro, or
   gate iOS launch until a workaround exists. Do not advertise the ₹19
   intro on iOS if it cannot be delivered.

## Notes

- Digital subscriptions inside the store apps must use store billing
  (this setup). Do not add Razorpay checkout inside the app.
- Store commission is typically 15% (small-business programmes) to 30%.
- Indian recurring-payment rules (RBI e-mandate for auto-debit) apply to
  card-based renewals; store billing handles this — disclose renewal
  terms clearly on the paywall (done via `disclosureMonthly` /
  `disclosureAnnual` strings).
