# NutriAI

NutriAI is an Expo and React Native foundation for an Indian-first nutrition and wellness companion. Sprint 1 is a frontend-only experience: screens use local mock data, and no account, health, or conversation data is sent to a service.

## Requirements

- Node.js compatible with the installed Expo SDK 58
- npm
- Expo Go for device previews, or Android Studio / Xcode for native simulators

## Run the app

```sh
npm install
npm run start
```

In the Expo terminal, press `a` to open an Android emulator or `i` for the iOS simulator. You can also scan the QR code with Expo Go. iOS simulator builds require macOS and Xcode; a physical iPhone can use Expo Go.

## Checks

```sh
npm run typecheck
npm run lint
npx expo-doctor
```

The manual smoke-test checklist:

1. Start at the NutriAI splash and complete Welcome → Language → Onboarding → Home.
2. Visit all five tabs; confirm profile and the language selector open from their controls.
3. Switch between English, Hindi, and Marathi and verify labels update.
4. Toggle dark appearance in Profile and check that all screen backgrounds and text update.
5. Add the sample sprouts chaat meal; send a coach message and toggle the voice preview state.
6. Check a narrow Android device and a large iPhone layout, including system text scaling and the home indicator.

## Structure

- `src/app/` — Expo Router routes and layouts
- `src/features/` — onboarding and feature screens
- `src/components/` — shared safe-area shell and design primitives
- `src/theme/` — brand palette and light/dark theme
- `src/i18n/` — English, Hindi, and Marathi dictionaries
- `src/state/` — small Zustand store for local preferences
- `src/mocks/` — frontend-only sample nutrition and activity data
- `src/components/FeedbackState.tsx` — reusable empty, loading, and error presentation for future data-backed flows

## Sprint 1 limitations

- AI coaching, voice capture/playback, food recognition, persistence, authentication, health integrations, and payments are intentionally not implemented.
- Meal, activity, profile, and progress details are illustrative mock data; meal additions and coach messages only live in screen memory.
- Preferences reset when the app process is restarted. Hindi and Marathi are sample interface translations and should receive native-speaker review before release.
- Mock screens do not simulate network loading or failure; the shared feedback component is ready for those states when real services are added.
- Automated component tests and backend integration tests are not included yet; use the smoke-test checklist above alongside TypeScript, lint, and Expo diagnostics.
