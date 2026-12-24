# Nutritone

Nutritone is an Expo and React Native application for an Indian-first nutrition and wellness companion. Sprint 2 adds Supabase accounts, profile onboarding, and account-synced language and theme preferences. Activity, coaching, and progress still contain preview data; the Home activity card explicitly labels its values as preview data. Meal nutrition is sourced from persisted diary snapshots.

## Requirements

- Node.js compatible with the installed Expo SDK 58
- npm
- Expo Go for previews; Android Studio for Android emulators/builds; Xcode on macOS for iOS simulators/builds
- A Supabase project for real account functionality

## Run the app

```powershell
npm install
Copy-Item .env.example .env
```

Set the project URL and a **publishable key** (or legacy `anon` key) in `.env`:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
```

These are public client values. Never put a Supabase `service_role` or `sb_secret_` key in this file or in the mobile app. The client rejects recognized service-role keys.

Start the mobile app after configuring the environment:

```sh
npm run start
```

In the Expo terminal, press `a` for an Android emulator or `i` for the iOS simulator. You can scan the QR code with Expo Go for development previews. For a native development build, run `npx expo run:android` or `npx expo run:ios` (the iOS command requires macOS and Xcode). Native session tokens use Expo SecureStore. An app restart restores a valid saved session. The app is configured for Android and iOS only; there is no web target.

The Android application ID and iOS bundle identifier remain `com.nutriai.app`; the `nutriai` URL scheme is also retained for existing OAuth callbacks. These identifiers are intentionally unchanged by the display-name rebrand.

## Android build and emulator

On Windows, the Android SDK must be available at `C:\Users\NAME\AppData\Local\Android\Sdk` or configured through `ANDROID_HOME`/`ANDROID_SDK_ROOT`. Build and install a development APK with:

```powershell
$env:ANDROID_HOME="C:\Users\NAME\AppData\Local\Android\Sdk"
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
npx expo run:android
```

Start a configured emulator from Android Studio or use `emulator -avd <AVD_NAME>`. Start Metro in another terminal with `npm run start`, set `adb reverse tcp:8081 tcp:8081`, and launch the app. For Windows projects longer than 260 characters, Gradle and CMake may require building from a short path such as `C:\N`; enable Windows long-path support when possible.

## Supabase setup

1. Create a Supabase project and copy its project URL and publishable key (or legacy `anon` key) into `.env`.
2. Before applying `supabase/migrations/20261129000000_profiles_and_user_preferences.sql`, inspect the hosted migration history and compare the existing tables, constraints, grants, RLS policies, functions, and triggers with the migration. Take a recoverable backup and test the migration on a staging copy first.
3. Keep email confirmation enabled for production. The user must confirm the signup email before signing in if confirmation is enabled.
4. Restart Expo when environment values change. Do not commit `.env`; `.env.example` contains placeholders only.

The migration creates `profiles` and `user_preferences`, adds signup triggers, and enables row-level security. Authenticated users can only read or modify rows whose `user_id` matches `auth.uid()`. The mobile app uses only the public client key; no service-role key or privileged backend is included.

The migration uses plain `CREATE TABLE`, policy, function, and trigger statements without `IF NOT EXISTS` or `OR REPLACE`; it is not safe to replay against an existing or partially provisioned schema. Do not run it blindly in the SQL Editor or use `supabase db push` until the hosted schema and migration history have been checked. If hosted objects already match exactly but the migration history is missing the version, reconcile migration history through the reviewed Supabase workflow instead of replaying the DDL. If objects differ, prepare and review a separate non-destructive reconciliation migration. The migration itself contains no `DROP` or data-deletion statements; its foreign keys cascade profile/preference deletion when an auth user is deleted.

The food catalogue is added independently by `20261206000000_food_catalog.sql` and `20261206000001_seed_food_catalog.sql`; these do not rewrite the profile migration. Before applying them to a hosted project, confirm neither version is already recorded, inspect for existing `food_catalog_*` objects, apply both migrations to a staging project, and verify catalogue reads/search plus rejected client writes. Back up the hosted project and use the normal reviewed migration workflow only after staging passes; do not replay either migration over existing objects.

The initial catalogue is a small, source-linked subset of USDA FoodData Central's FNDDS 2021-2023 release, published 2024-10-31. USDA states that FoodData Central data are public domain under CC0 1.0; source edition, record IDs, serving weights, and recipe context are retained. The FNDDS values are survey/reference profiles, not laboratory-verified values or universal Indian recipes. IFCT data are intentionally not included until their redistribution terms are verified.

### AI food photo recognition

The recognition flow uses an authenticated Supabase Edge Function and Cloudflare Workers AI with Meta Llama 4 Scout. It requires the `20261213000000_food_recognition_quota.sql` migration and server-side Cloudflare account credentials. First verify the hosted migration history and schema, test the migration on staging, and use the same reviewed migration workflow described above before applying it to production:

```sh
supabase db push
supabase secrets set CLOUDFLARE_ACCOUNT_ID=YOUR_CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN=YOUR_CLOUDFLARE_API_TOKEN
supabase functions deploy recognize-food
```

Never put Cloudflare credentials in `.env`, `EXPO_PUBLIC_*` variables, app configuration, or the mobile binary. The function verifies the signed-in user, uses the user's JWT for the catalogue and quota RPC, and sends a locally resized JPEG to Cloudflare Workers AI. Nutritone does not persist the photo in Supabase Storage or the database. The database enforces at most two recognition requests per user per UTC day.

Workers AI currently includes a free allocation of 10,000 Neurons per day. Usage beyond it requires a paid Workers plan; there is no paid fallback in the app, and free-plan requests can fail after the allocation is exhausted. Check the current [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and set account-level usage controls before release. The selected [model page](https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/) requires the account operator to review and accept Meta's [model license](https://github.com/meta-llama/llama-models/blob/main/models/llama4/LICENSE) and [acceptable-use policy](https://github.com/meta-llama/llama-models/blob/main/models/llama4/USE_POLICY.md) before the model can be used; follow its documented acceptance step manually, and do not automate that acceptance.

Cloudflare states that standard stateless Workers AI inference inputs and outputs are not retained after processing and are not used to train models. Operational metadata may be retained, and legal or security exceptions may apply; see its current [data-usage terms](https://developers.cloudflare.com/workers-ai/platform/data-usage/). The app must show the privacy notice and obtain affirmative consent before sending each photo. Users must not submit sensitive, personal, or confidential images. The product remains adult-only (18+) and non-clinical; a checkbox is not age verification, so enforce the adult-only audience in distribution and product terms. Recheck provider terms, model licensing, and quotas before release because they can change.

AI output is only a suggestion. The user must review a catalogue match and quantity before opening the existing nutrition details; the existing deterministic calculator and meal RPC remain the only path to nutrition totals and persisted meal snapshots. Do not claim recognition or portion accuracy without a benchmark using independently labeled and weighed Indian meal photos.

For local Supabase development, `supabase/config.toml` disables email confirmation to make local auth testing convenient. With the Supabase CLI installed, start the local stack and apply migrations with:

```sh
supabase start
supabase db reset
```

Do not use the local email-confirmation setting as a production recommendation.

## Authentication and profile flow

- Create an account or sign in with email and password.
- Email confirmation links return to the native app to complete account setup.
- Password recovery sends a deep link back to the app, where users choose a new password.
- A new account receives empty profile and preference records from a database trigger.
- Signed-in users with an incomplete profile are sent to onboarding; completed profiles continue to Home.
- Profile details are validated on-device and constrained in PostgreSQL. Sex is not collected in onboarding.
- Language and theme preferences are persisted locally and synchronized to the signed-in user's `user_preferences` record.
- Google and Facebook use Supabase OAuth with an app deep-link callback. Phone login sends and verifies an SMS OTP.
- Signing out clears the in-memory profile and session. Account deletion is not implemented in this sprint.
- OAuth and phone OTP are implemented but are not production-ready until provider/SMS credentials, redirect configuration, rate limits, and real-device sign-in flows have been verified.

### Enable Google, Facebook, and phone login

The app's provider buttons require configuration in Supabase and the provider consoles. These settings are not embedded in the app.

1. In **Supabase Dashboard → Authentication → URL Configuration**, set the Site URL to your public website (for example, `https://nutritone.org`) rather than localhost. Add both `nutriai://auth/callback` and `nutriai://auth/reset-password` to the allowed **Redirect URLs**. The app scheme `nutriai` is already set in `app.json`.
2. In **Authentication → Providers → Google**, enable Google and add the OAuth client ID and client secret from Google Cloud. In the Google Cloud web OAuth client, set the authorized redirect URI to `https://mprmnvupuksgtgmiifdl.supabase.co/auth/v1/callback`.
3. In **Authentication → Providers → Facebook**, enable Facebook and enter the App ID and App Secret from Meta for Developers. In Meta's Facebook Login settings, add the same Supabase callback URL as a valid OAuth redirect URI.
4. In **Authentication → Providers → Phone**, enable phone sign-in and configure an SMS sender (such as Twilio), its credentials, and the SMS template. Set the OTP expiry and rate limits. SMS delivery may incur charges.
5. Review Supabase CAPTCHA and rate-limit settings, then use provider development credentials and test phone numbers to verify the flows on a native build.
6. Restart Expo and rebuild/reinstall the native app after changing its URL scheme. Email confirmation, password reset, and OAuth links use the registered `nutriai://` scheme; test these links in a development or production build because Expo Go does not provide a stable app scheme.

Phone numbers must be entered in international E.164 format (for example `+919876543210`). Supabase must be configured to send the six-digit SMS code. A first-time phone user completes the same profile onboarding after verification.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npx expo-doctor
```

The unit tests cover profile validation, route decisions, session storage, OAuth callback parsing, phone number/OTP validation, and safe Supabase client-key configuration. Verify final OAuth redirects in Android and iOS development builds.

### Optional Supabase integration tests

With a local Supabase instance running, provide the local API URL and anon key in the shell environment, then run:

```powershell
$env:SUPABASE_TEST_URL = "http://127.0.0.1:54321"
$env:SUPABASE_TEST_ANON_KEY = "YOUR_LOCAL_ANON_KEY"
$env:SUPABASE_TEST_ALLOW_SIGNUP = "true"
npm run test:integration
```

The signup-based integration suite is opt-in because it creates test users. Run it only against a disposable local or staging project; test accounts remain there unless the project is reset. It exercises signup, login and invalid credentials, logout and in-memory session restoration, profile editing, preference persistence, and two-user RLS read/update/insert isolation. Production quota checks use two pre-created, confirmed test users instead; set `SUPABASE_TEST_USER_ACCESS_TOKEN` and `SUPABASE_TEST_SECOND_USER_ACCESS_TOKEN` locally, then run only `npx vitest run tests/food-recognition.integration.test.ts`. Those quota tests consume up to two requests per test user per UTC day. The suite does not prove a hosted project's migration or policies are applied, or verify native SecureStore behavior. Do not commit test tokens, keys, or `.env` files.

The food-catalogue integration tests use the same local-only variables and check public reads, denied client writes, localized alias search, filters, pagination, and invalid input handling. They require both food-catalogue migrations and their seed records to be applied to that disposable local/staging project.

## Manual smoke test

1. Start without Supabase credentials; confirm account screens explain that real accounts need configuration.
2. Configure Supabase, restart Expo, register a user, and complete onboarding.
3. Confirm a completed profile opens Home, with the greeting using the saved display name.
4. Edit profile details, change language and theme, restart the app, and verify values persist.
5. Sign out, confirm the login screen appears, and sign in again.
6. On a native Android build, confirm the email-registration link opens the app, then request a new password-reset email and verify its link opens the reset screen. Confirm the hosted Supabase redirect allowlist contains both `nutriai://auth/callback` and `nutriai://auth/reset-password`; old emails may contain stale redirects.
7. Force-close and relaunch the Android app to verify session restoration; sign out and verify the session remains cleared after another relaunch.
8. Attempt to access profile and tab routes while signed out; confirm the app redirects to login.
9. Check a narrow Android device and a large iPhone layout, including system text scaling and the home indicator.

## Structure

- `src/app/` — Expo Router routes and layouts
- `src/features/auth/` — authentication, session state, and route decisions
- `src/features/profile/` — profile validation, persistence, and forms
- `src/features/preferences/` — local and account preference persistence
- `src/features/food-catalog/` — sourced food search, portion retrieval, and deterministic nutrient calculations
- `src/features/food-recognition/` — local photo validation, consent UI, schema-validated vision-model suggestions, and catalogue review
- `src/features/meals/` — meal diary local-date, RPC service and idempotency helpers
- `src/features/nutrition/` — shared live nutrition dashboard and snapshot-based presentation
- `src/lib/` — Supabase client, secure auth storage, and database types
- `src/components/` — shared safe-area shell, route gate, and design primitives
- `src/theme/` — brand palette and light/dark theme
- `src/i18n/` — English, Hindi, and Marathi dictionaries
- `src/state/` — Zustand store for local preferences
- `src/mocks/` — remaining preview fixtures for activity and progress
- `supabase/migrations/` — schema, constraints, catalogue seed data, recognition quotas, auth triggers, and RLS policies
- `supabase/functions/` — authenticated server-side food recognition; provider keys remain in Supabase secrets
- `tests/` — unit and opt-in Supabase integration tests

## Scope and limitations

- Meal logging and the shared live nutrition dashboard are implemented. The meal migration has been verified on local Supabase; any hosted deployment remains a separate reviewed migration workflow.
- AI coaching, voice capture/playback, health integrations, and payments are not implemented.
- Activity and progress values remain preview data. Home and Nutrition read daily totals from the same in-memory server-state store, refreshed from persisted meal snapshots after mutations and on a fresh app launch.
- Account deletion is not implemented. Provide account deletion through a verified backend workflow before collecting production health data. Password-reset flow is implemented, but requires the native deep-link smoke test above before release.
- Hindi and Marathi interface translations require native-speaker review before release.
- Apply and verify migrations against a real Supabase project before production use. Configure production email confirmation, redirect URLs, and password policies in the Supabase dashboard.
