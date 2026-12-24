# NutriTone — Privacy & Data Protection (Sprint 7 Phase 7)

Engineering audit notes. This document records verified technical behaviour and
open items. It is **not** a legal compliance determination — items marked
"legal review" require qualified counsel before private beta.

## 1. Personal-data inventory

| Data category | Storage | Purpose | Access | Retention |
|---|---|---|---|---|
| Auth credentials (email, password hash, sessions, refresh tokens) | Supabase Auth (`auth.users`, `auth.sessions`, `auth.refresh_tokens`, `auth.identities`) | Sign-in, session management | GoTrue only; PostgREST roles cannot read `auth.*` | Until account deletion; backups per Supabase plan |
| Profile (display_name, DOB, sex, height, weight, goal, activity, diet, allergies, exclusions) | `public.profiles` | Personalisation, coach context, BMR | Owner via RLS; service_role for edge functions | Account lifetime; deleted on account deletion |
| Preferences (language, theme) | `public.user_preferences` | UI settings | Owner via RLS | Account lifetime |
| Meal logs + nutrient snapshots + items | `public.meal_logs`, `public.meal_log_items` | Nutrition tracking | Owner via RLS | Account lifetime |
| Idempotency keys | `public.meal_mutation_keys` | Duplicate-submit safety | Service role / owner-scoped RPCs | Account lifetime (cascades) |
| Food recognition requests (status lifecycle, fingerprint, result JSON) | `public.food_recognition_requests` | Request reliability, replay/conflict detection | Service role only via RPCs | Completed requests pruned after 7 days; `in_progress`/`needs_reconciliation` never auto-pruned (see §5) |
| Recognition quota + daily usage | `public.food_recognition_daily_usage` | Quota enforcement | Service role | Account lifetime (cascades) |
| Subscription state (entitlement, product, store, status, expiry, RevenueCat app user ID) | `public.subscriptions` | Premium entitlement mirror for paywall/quota gating | Owner SELECT via RLS; writes only via `revenuecat-webhook` (service role) | Account lifetime; `ON DELETE CASCADE` on `auth.users` |
| Coach conversations + messages | `public.coach_conversations`, `public.coach_messages` | Conversation history | Owner via RLS | Account lifetime |
| Coach usage counters/events | `public.coach_usage_counters`, `public.coach_usage_events` | Quota + monitoring | Service role only | Events: 400-day prune; counters: account lifetime |
| Recognition usage events | `public.food_recognition_usage_events` | Monitoring | Service role only | 400-day prune |
| Food photographs | Transient: client → edge function request body → Cloudflare Workers AI | Recognition | Not persisted in Supabase (no Storage bucket writes) | See §3 |

### Field-level notes

- `profiles` collects DOB/sex/height/weight because nutrition targets and BMR
  require them. `buildCoachContext` deliberately excludes raw DOB/sex/height/
  weight from the prompt (sex is used only inside the BMR calculation).
- `display_name`, goal, activity level, dietary preference, allergies and
  exclusions are sent to the coach provider as prompt context — minimised but
  not zero-knowledge. See §4.
- Email address is held by Supabase Auth and used for sign-in and
  password-reset delivery. It is not copied into `public.*` tables.
- No analytics, crash-reporting, or marketing SDKs are present in `package.json`.
  No IP addresses or device identifiers are stored in application tables.

## 2. Food photograph privacy (verified)

- Upload happens only inside `FoodRecognitionFlow.tsx` after explicit
  `privacyConsent` + `adultConfirmed` checkboxes; the request is rejected
  server-side (`400 INVALID_REQUEST`) without them, before any quota claim.
- The image travels client → Supabase Edge Function (`recognize-food`) →
  Cloudflare Workers AI in the request body. It is **not** written to Supabase
  Storage, **not** written to telemetry tables, and **not** logged (verified:
  no image bytes or base64 in function source or DB rows).
- `food_recognition_requests.request_fingerprint` is a hash used for replay /
  conflict detection; it cannot reconstruct the image.
- Consent copy states the image is processed by an external AI provider.
  Translations exist for en/hi/mr.
- **Provider caveat (unverified):** Cloudflare's Workers AI data-retention
  terms for the account's plan were not independently confirmed during this
  audit. The in-app copy asserts non-retention after processing — treat as a
  provider claim requiring legal/contract verification before beta. Do not
  strengthen the in-app claim without that verification.
- **Known issue:** requests with bodies >800 KB decoded can hang past 90 s
  instead of returning the intended 413 — see §8.

## 3. AI Coach privacy (verified)

- `buildCoachContext` sends only the authenticated user's own context:
  displayName, goal, activityLevel, dietaryPreference, allergies, exclusions,
  nutrition targets, and 7-day meal aggregates. Cross-user leakage is blocked
  by `auth.uid()` scoping and RLS; live staging test confirmed user B cannot
  read user A's conversation (`NOT_FOUND`).
- Conversation history is windowed; prompts/messages are never written to
  usage telemetry (telemetry stores status, latency, provider neuron counts
  only).
- Provider calls use server-side `CLOUDFLARE_API_TOKEN` secret; the token is
  never shipped to the client.
- Error paths return generic messages; no prompt or message content is logged.

## 4. Database access controls (verified)

- RLS enabled on all user-data tables; `anon` has no grants on telemetry
  tables; reporting RPCs are `service_role`-only.
- Live staging + local tests: anon → `42501`; authenticated users can only
  reach their own rows; two disposable users confirmed isolated.
- `export_own_data` / `delete_own_account` are `SECURITY DEFINER`, `search_path`
  pinned, executable by `authenticated` only, and take **no** user-id parameter —
  they can only ever act on `auth.uid()`.

## 5. Retention policy

| Category | Period | Mechanism | Automatic? | Backups |
|---|---|---|---|---|
| Usage telemetry events (coach + recognition) | 400 days | Prune inside record RPCs | On next write only — **no scheduler/cron exists**; retention advances lazily | Backup copies persist per Supabase plan until backup expiry |
| Completed recognition requests | 7 days | Lifecycle pruning inside claim RPC | On next write only — no scheduler | Same |
| `in_progress` / `needs_reconciliation` recognition requests | Indefinite | **None — deliberate** | No | Never auto-delete; unresolved reconciliation needs operator recovery |
| Meal logs, profile, preferences, coach history | Account lifetime | `ON DELETE CASCADE` on `auth.users` delete | On deletion | Backup copies persist until expiry |
| Auth sessions/refresh tokens | Until logout/expiry/deletion | GoTrue | Yes | n/a |
| Edge function / gateway logs | Provider-managed | Supabase/Cloudflare retention | Provider | Provider-managed |
| Export files | Not stored | RPC returns JSON inline; client-side only | n/a | n/a |

The 400-day telemetry window is justified for cost/quota reporting; it contains
no message content or images, only operational metadata + `user_id`.

## 6. Account deletion (implemented + verified)

`delete_own_account()` deletes the caller's `auth.users` row. Every user table
FKs to `auth.users` with `ON DELETE CASCADE`, so profile, preferences, meals,
coach data, recognition lifecycle, quota rows, and telemetry are removed
atomically; `auth.sessions`/`refresh_tokens`/`identities` cascade too, so all
credentials are revoked. Sign-in after deletion returns `invalid_credentials`;
admin lookup returns 404. Verified locally (row counts → 0) and on staging
with a disposable account.

Caveats:
- A still-valid access JWT (≤1 h lifetime) remains cryptographically valid
  after deletion, but every user row is gone and all user tables FK to
  `auth.users`, so it can neither read nor write anything. Refresh tokens are
  destroyed. This matches standard Supabase behaviour.
- Physical erasure from backups follows the Supabase plan's backup retention —
  document in the privacy notice if required.
- No financial records exist yet; revisit retention if payments are added.

## 7. User data export (implemented + verified)

`export_own_data()` returns JSON: `profile`, `preferences`, `subscription`,
`meal_logs` (with `items`), `coach_conversations` (with `messages`),
`food_recognition_requests`, `exported_at`. Excluded by design: usage
telemetry (operational metadata, not user content), auth credentials, and
service-role data. Generated inline — nothing is persisted server-side, so
there is no export-file expiry concern. Client wrapper:
`src/features/account/account-service.ts`; UI on `ProfileScreen.tsx`.

## 8. Oversized-image follow-up — client mitigated, gateway limitation documented

Root cause proven on staging (2026-12-25): the Supabase edge gateway stalls
(`HTTP 100 Continue`, then silence) on request bodies above ~800 KiB instead
of returning an error. Boundary measured: 790 KiB → fast 4xx; 820 KiB →
>60 s hang; 1.31 MB → >120 s hang. The stall happens **before** the Edge
Function handler runs, so no in-function check can reject these requests —
the function's own 800 KiB `readRequestBody` limit is unreachable for
honest `Content-Length` headers and remains only as defence-in-depth.

Mitigation shipped client-side: `MAX_RECOGNITION_IMAGE_BYTES` lowered to
560 KiB decoded (encoded body ≈765 KiB, safely under the ~800 KiB gateway
boundary), `validateJpegBase64` additionally checks the estimated encoded
request-body size, and photo preparation retries at 1024 px/0.65 and
768 px/0.55 compression before rejecting with `imageTooLarge`. The app can
no longer produce a request that triggers the gateway hang. Server-side
protection beyond this is an infrastructure limitation of the managed
gateway — documented, not fabricated as fixed.

## 9. Third-party data flows

| Provider | Data sent | Purpose | Retention | Status |
|---|---|---|---|---|
| Supabase (auth, Postgres, edge functions, logs) | All account data, request metadata | Backend | Plan-dependent; PITR/backups per plan | Verified architecturally; plan terms to confirm |
| Cloudflare Workers AI | Food images; coach prompts incl. minimised profile context + conversation window | Recognition + coaching | **Unverified** — confirm account/plan terms | Provider claim only |
| Email provider (Supabase Auth SMTP) | Email address, reset links | Auth emails | Provider-managed | Unverified terms |
| RevenueCat + app stores (Google Play / App Store) | Supabase user UUID (`app_user_id`), product ID, store, entitlement events, expiry | Subscription management, webhook → `public.subscriptions` | RevenueCat/store-managed | **Unverified** — confirm RevenueCat retention terms |
| Google Play / Apple | Store listing, purchases | Distribution/IAP | Store-managed | No payment code beyond RevenueCat SDK |

No other SDKs or analytics vendors are in the dependency tree.

## 9a. Subscription webhook notes (added post-merge)

`revenuecat-webhook` (deployed with `--no-verify-jwt`, authorised by a shared
`REVENUECAT_WEBHOOK_SECRET` header) upserts `public.subscriptions` via
service role, keyed by the Supabase user UUID sent as RevenueCat
`app_user_id`. Audit notes:

- The webhook trusts any UUID in a correctly-authenticated payload; the
  shared secret is the only authenticity check (standard for RevenueCat;
  consider RevenueCat's supported authorization-header scheme and keep the
  secret rotated).
- Header comparison uses a constant-time-style loop (`secretsMatch`).
- Unknown event types are acknowledged but never mutate state (prevents an
  unrecognised type from mapping to `inactive`).
- `event_timestamp_ms` is required; deliveries older than or equal to the
  stored `last_event_at` are skipped, so retries and out-of-order events
  cannot regress subscription state.
- Error logging emits the Supabase error object only, not the event payload.
- `subscriptions` rows cascade-delete with the account; entitlement data is
  included in `export_own_data` (`subscription` key, plus `last_event_at`)
  via migrations `20261228000000_export_subscriptions.sql` and
  `20261229000000_subscription_event_ordering.sql`.
- `REVENUECAT_WEBHOOK_SECRET` must be set via `supabase secrets` and matched
  in the RevenueCat dashboard; until then the endpoint rejects everything
  with 401 (verified live). RevenueCat SDK keys are also required client-side
  before purchases function — currently unconfigured.
- Purchase consent is mediated by the app stores' native purchase sheets;
  NutriTone itself does not collect payment credentials. The RevenueCat
  `app_user_id` is the Supabase user UUID — a pseudonymous identifier shared
  with RevenueCat and the stores.

## 10. India DPDP readiness — engineering vs legal

Engineering controls now in place: consent gate for image processing, data
minimisation in coach context, export + deletion self-service, RLS isolation,
retention limits on telemetry.

Requires qualified legal review before beta:
- Whether the current consent copy satisfies DPDP "notice" requirements
  (purpose, items, rights, grievance contact).
- Lawful basis for processing health-adjacent nutrition data; whether explicit
  consent or a different basis is needed.
- Minors: `adultConfirmed` checkbox exists for recognition; confirm policy for
  account holders under 18.
- Grievance-officer contact and breach-notification process.
- Whether `display_name`/profile fields constitute "personal data" needing
  additional notice.
- Subscription records: confirm retention obligations for purchase/entitlement
  data under DPDP and store tax rules before enabling real billing.
- Backup-retention disclosure and erasure timelines.
- Cloudflare Workers AI terms as a "data processor" arrangement.

## 11. Test coverage added

`tests/user-data-rights.test.ts` (10 tests): RPC signatures in
`database.types.ts`, service uses `auth.uid()`-scoped RPCs with timeout,
ProfileScreen wiring, translation keys in all 3 locales, migration grants
(authenticated-only, no anon), security-definer + pinned search_path, cascade
coverage assertion. Live verification: local psql + REST round-trip; staging
export/delete with disposable account (deleted afterwards).
