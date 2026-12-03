# NutriAI

NutriAI is an Expo and React Native application for an Indian-first nutrition and wellness companion. Sprint 2 adds Supabase accounts, profile onboarding, and account-synced language and theme preferences. Food, activity, coaching, and progress screens still contain clearly labelled Sprint 1 preview data.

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

The Android application ID is `com.nutriai.app` and the iOS bundle identifier is `com.nutriai.app`. These are permanent identifiers; choose identifiers owned by the publisher before store release and do not change them after publication.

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
2. Apply `supabase/migrations/20261129000000_profiles_and_user_preferences.sql` using the Supabase SQL Editor, or link the project with the Supabase CLI and run `supabase db push`.
3. Keep email confirmation enabled for production. The user must confirm the signup email before signing in if confirmation is enabled.
4. Restart Expo when environment values change. Do not commit `.env`; `.env.example` contains placeholders only.

The migration creates `profiles` and `user_preferences`, adds signup triggers, and enables row-level security. Authenticated users can only read or modify rows whose `user_id` matches `auth.uid()`. The mobile app uses only the public client key; no service-role key or privileged backend is included.

For local Supabase development, `supabase/config.toml` disables email confirmation to make local auth testing convenient. With the Supabase CLI installed, start the local stack and apply migrations with:

```sh
supabase start
supabase db reset
```

Do not use the local email-confirmation setting as a production recommendation.

## Authentication and profile flow

- Create an account or sign in with email and password.
- If email confirmation is enabled, confirm the email before signing in.
- A new account receives empty profile and preference records from a database trigger.
- Signed-in users with an incomplete profile are sent to onboarding; completed profiles continue to Home.
- Profile details are validated on-device and constrained in PostgreSQL. Sex is not collected in onboarding.
- Language and theme preferences are persisted locally and synchronized to the signed-in user's `user_preferences` record.
- Google and Facebook use Supabase OAuth with an app deep-link callback. Phone login sends and verifies an SMS OTP.
- Signing out clears the in-memory profile and session. Account deletion and password reset are not implemented in this sprint.

### Enable Google, Facebook, and phone login

The app's provider buttons require configuration in Supabase and the provider consoles. These settings are not embedded in the app.

1. In **Supabase Dashboard → Authentication → URL Configuration**, add `nutriai://auth/callback` to the allowed **Redirect URLs**. The app scheme `nutriai` is already set in `app.json`.
2. In **Authentication → Providers → Google**, enable Google and add the OAuth client ID and client secret from Google Cloud. In the Google Cloud web OAuth client, set the authorized redirect URI to `https://mprmnvupuksgtgmiifdl.supabase.co/auth/v1/callback`.
3. In **Authentication → Providers → Facebook**, enable Facebook and enter the App ID and App Secret from Meta for Developers. In Meta's Facebook Login settings, add the same Supabase callback URL as a valid OAuth redirect URI.
4. In **Authentication → Providers → Phone**, enable phone sign-in and configure an SMS sender (such as Twilio), its credentials, and the SMS template. Set the OTP expiry and rate limits. SMS delivery may incur charges.
5. Review Supabase CAPTCHA and rate-limit settings, then use provider development credentials and test phone numbers to verify the flows.
6. Restart Expo. Native OAuth callbacks require a development or production build for a stable `nutriai://` scheme; Expo Go callback URLs are not stable for release use.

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
npm run test:integration
```

The integration suite exercises signup, login and invalid credentials, logout and session restoration, profile editing, preference persistence, and RLS isolation between two accounts. It uses disposable test accounts. The suite is skipped when these environment variables are absent; it does not prove a remote project's migration or policies have been applied. Do not commit test keys or `.env` files.

## Manual smoke test

1. Start without Supabase credentials; confirm account screens explain that real accounts need configuration.
2. Configure Supabase, restart Expo, register a user, and complete onboarding.
3. Confirm a completed profile opens Home, with the greeting using the saved display name.
4. Edit profile details, change language and theme, restart the app, and verify values persist.
5. Sign out, confirm the login screen appears, and sign in again.
6. Attempt to access profile and tab routes while signed out; confirm the app redirects to login.
7. Check a narrow Android device and a large iPhone layout, including system text scaling and the home indicator.

## Structure

- `src/app/` — Expo Router routes and layouts
- `src/features/auth/` — authentication, session state, and route decisions
- `src/features/profile/` — profile validation, persistence, and forms
- `src/features/preferences/` — local and account preference persistence
- `src/lib/` — Supabase client, secure auth storage, and database types
- `src/components/` — shared safe-area shell, route gate, and design primitives
- `src/theme/` — brand palette and light/dark theme
- `src/i18n/` — English, Hindi, and Marathi dictionaries
- `src/state/` — Zustand store for local preferences
- `src/mocks/` — Sprint 1 preview data for nutrition and activity
- `supabase/migrations/` — schema, constraints, auth triggers, and RLS policies
- `tests/` — unit and opt-in Supabase integration tests

## Scope and limitations

- Food logging, nutrition calculations, AI coaching, voice capture/playback, health integrations, and payments are not implemented.
- Meal, activity, and progress values remain preview data; meal additions and coach messages only live in screen memory.
- Account deletion and password reset are not implemented. Provide account deletion through a verified backend workflow before collecting production health data.
- Hindi and Marathi interface translations require native-speaker review before release.
- Apply and verify migrations against a real Supabase project before production use. Configure production email confirmation, redirect URLs, and password policies in the Supabase dashboard.
