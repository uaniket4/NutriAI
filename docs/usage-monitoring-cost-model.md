# NutriTone — Usage Monitoring & Cost Controls (Sprint 7 Phase 6)

This document is the operational reference for AI usage telemetry, reporting,
alerting and cost modelling. Everything labelled **MEASURED** comes from real
provider-reported or database-recorded data. Everything labelled **ESTIMATE**
is a modelled figure with editable assumptions — never treat estimates as
accounting.

## 1. What is measured today

| Signal | Source | Authoritative? |
|---|---|---|
| Coach daily inference count | `coach_usage_counters` (atomic upsert in `reserve_coach_inference`) | Yes — enforced quota |
| Coach request events | `coach_usage_events` via `record_coach_usage` (service_role only) | Yes — best-effort telemetry; write failures are logged, never fatal |
| Recognition daily count | `food_recognition_daily_usage` via `claim_food_recognition_v2` | Yes — enforced quota |
| Recognition request lifecycle | `food_recognition_requests` (accepted/completed/duplicate/conflict/reconciliation) | Yes — replay/conflict source of truth |
| Recognition usage events | `food_recognition_usage_events` via `record_food_recognition_usage` (service_role only) | Yes — best-effort telemetry |
| Provider token/neuron usage | `provider_*` columns on both event tables | **Only when Workers AI returns it** — NULL means "not reported", never fabricated |
| Provider latency | `latency_ms` on usage events | Yes — edge-measured |

### What is NOT measured

- Exact per-request monetary cost. Workers AI bills in neurons; we only store
  neurons when the provider response includes `usage.neurons`. Coverage is
  partial and model/shape dependent — check `measured_provider_usage_rows` in
  the report before trusting cost figures.
- Edge Function CPU/billable time beyond what Supabase dashboards expose.
- Client-side failures that never reach the edge function (no telemetry exists
  for requests that fail before auth — by design, they carry no user identity).

## 2. Provider usage metadata findings (verified 2026-12)

Cloudflare Workers AI **can** return usage metadata:

- Response `usage` object with `prompt_tokens`, `completion_tokens`,
  `total_tokens`, and `neurons` — observed on chat-completions and streaming
  responses for `@cf/meta/llama-3.3-70b-instruct-fp8-fast`.
- Billing unit is **neurons** at **$0.011 / 1,000 neurons** (Workers Paid;
  10,000 neurons/day free allocation on both plans).
- Token-denominated prices are published equivalents:
  - `@cf/meta/llama-4-scout-17b-16e-instruct` (recognition):
    **$0.270/M input, $0.850/M output** (24,545 / 77,273 neurons per M tokens).
  - `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (coach):
    **$0.293/M input, $2.253/M output** (26,668 / 204,805 neurons per M tokens).
- Caveat: usage metadata is **not guaranteed** on every response shape. The
  edge functions extract it defensively (`src/lib/provider-usage.ts`) from
  `body.usage`, `body.result.usage`, and `body.result.response.usage`. Absent
  data is stored as NULL.

Do **not** estimate request cost from latency. Do **not** assume token counts.

## 3. Usage event model

Consistent statuses across both features:

| Status | Meaning | Counts as inference? |
|---|---|---|
| `completed` | Provider call succeeded and result persisted/replied | Yes |
| `provider_timeout` | Provider call exceeded edge timeout | Yes (provider may still bill) |
| `provider_error` | Provider/infra error during inference or catalogue match | Yes |
| `persist_failed` | Inference succeeded, result persistence failed | Yes |
| `rate_limited` | Daily quota limit reached before inference | No |
| `quota_unavailable` | Quota reservation infrastructure failed (fail-closed 503) | No |
| `duplicate_processing` | Same request already in-flight; no second inference | No |
| `replay` | Stored result returned for a completed request | No |
| `conflict` | Request ID reused with different payload fingerprint | No |
| `reconciliation` | Request flagged `needs_reconciliation` | No |
| `invalid_request` / `unauthorized` | Reserved for validation/auth rejections | No |

Recognition-specific notes: `replay` = claim returned `completed`;
`duplicate_processing` = in-flight duplicate; `conflict`/`reconciliation` map
directly from `claim_food_recognition_v2` statuses.

**Privacy:** events store user_id, request/conversation/message IDs, model,
status, latency, error category, usage_date, created_at, and optional provider
usage numbers. No prompts, message content, image bytes/base64, profile data,
or credentials are ever logged.

## 4. Reporting

Two service-role-only RPCs (migration `20261225000000_ai_usage_monitoring.sql`):

```sql
-- Platform-wide, trailing N days (1, 7, 30 supported; max 90)
select public.get_ai_usage_report(7);

-- Single user, trailing N days — service_role only, never user-callable
select public.get_user_ai_usage('<uuid>', 30);
```

`get_ai_usage_report` returns per-feature totals, completed/failure counts,
replays, duplicates, provider timeouts, quota failures, rate-limit hits,
avg latency and **p50/p95/p99 latency** (`percentile_cont` over non-null
samples), a `by_status` breakdown, and `measured_provider_usage_rows` (how many
events actually carry provider-reported neurons — your coverage gauge).

`get_user_ai_usage` returns per-user per-feature counts, failure/replay/
duplicate/rate-limit counts, avg latency, summed `provider_neurons_total`, and
last activity. **Cross-user isolation:** both functions are executable only by
`service_role`; `authenticated` and `anon` have no grant, and RLS on the event
tables denies all client reads.

Windows are computed in UTC (`created_at`, `usage_date` are UTC on Supabase).
All queries are index-driven (`(user_id, usage_date)`, `(status, usage_date)`,
`created_at`) — no unbounded event scans.

## 5. Alerting

`public.evaluate_usage_alerts()` (service_role only) evaluates the last 24h
and returns rows only for breached conditions:

| Alert | Severity | Condition |
|---|---|---|
| `quota_infrastructure_failures` | warning | >5 `quota_unavailable` events in 24h |
| `provider_error_rate` | critical | provider_error+timeout+persist_failed >20% of inference attempts (min 20 attempts) |
| `recognition_failure_spike` | warning | recognition failure rate >30% (min 10 attempts) |
| `provider_timeout_spike` | warning | >10 `provider_timeout` events in 24h |
| `excessive_latency` | warning | p95 latency >30s with ≥30 samples |
| `usage_spike` | warning | today >3× trailing 7-day daily average and >50 events |

**Limitation:** this environment cannot configure external alert delivery.
To operationalise: schedule `select * from public.evaluate_usage_alerts()`
(e.g. Supabase pg_cron + pg_net, or an external poller with the service role)
and route non-empty results to Slack/email. Separately, edge-function logs
emit `*.usage_record_failed` events when telemetry writes fail — those are
only visible in Supabase Edge logs; a log-based alert is the only way to catch
them (a failed telemetry write cannot record itself).

Provider allocation watch: the Cloudflare Workers AI dashboard shows daily
neuron consumption against the 10,000-neuron/day free allocation. Alert
manually there or via Cloudflare notifications; it is the authoritative
source for allocation exhaustion, which precedes API errors.

## 6. Quota enforcement audit (unchanged, verified)

- Coach: `reserve_coach_inference` runs **before** inference, atomic upsert,
  fail-closed (2 attempts → 503). Replays (`completed`) and duplicates
  (`processing`/`pending`) return **before** reservation — no quota burn.
- Recognition: `claim_food_recognition_v2` takes a per-user/day advisory lock
  inside one transaction; count check + insert are atomic, so concurrent
  requests cannot bypass the limit of 2/day. `completed` replays and
  in-flight duplicates return before inference.
- Failed provider attempts **do** consume quota (documented policy: the
  reservation is taken before inference and is not refunded on provider
  failure — a retry is a new request). Recognition releases the claim only
  when nothing was persisted (provider/catalogue failure), allowing an
  immediate same-requestId retry.
- Per-user quotas are independent (`user_id` is part of every key).
- No new limits were added or lowered; no IP-based controls were introduced.

## 7. Cost model

`src/lib/cost-model.ts` + `tests/cost-model.test.ts`. Methodology:

1. **Measured provider usage** (preferred when available): sum
   `provider_neurons` per feature and price at $0.011/1k neurons, or sum token
   columns and price at the published per-token rates. Use
   `measuredCostUsd()`.
2. **Estimated provider usage** (fallback): `estimateRequestCostUsd()` uses
   `TOKEN_ASSUMPTIONS` — editable input/output token guesses per request.
   These are assumptions, clearly labelled; calibrate them against the
   `provider_*` columns once coverage is known.
3. **Fixed infrastructure**: `INFRA_ASSUMPTIONS_USD_PER_MONTH` (Supabase Pro
   $25, Workers Paid $5, misc $10) — plan-level estimates, not invoices.
4. `modelScenario()` combines per-user request volumes (`USAGE_PROFILES`:
   light/moderate/heavy/quota_max), active users, and paying share into
   monthly AI cost, infra cost, gross/net premium revenue, cost per active
   user, contribution margin per paying user, and break-even paying users.

### Scenario results (ESTIMATES — see assumptions)

Assumptions: ₹88/$, Premium ₹149/mo, ~2% payment fee, moderate usage
(60 coach + 30 recognition requests/user/month), 10% paying share.

| Scenario | Users | Monthly AI cost (est.) | Infra (est.) | Total (est.) | Cost/active user |
|---|---|---|---|---|---|
| A — private beta | 100 | ~$9 | ~$40 | ~$49 | ~$0.49 |
| B — early growth | 1,000 | ~$90 | ~$40 | ~$130 | ~$0.13 |
| C — initial scale | 10,000 | ~$900 | ~$40+ | ~$940+ | ~$0.09 |

(Exact figures depend on the editable assumptions; run the tests or call
`modelScenario` to reproduce.)

### Free vs Premium economics (ESTIMATES)

- AI cost per **Free** user at moderate usage ≈ $0.09/month (~₹8). At
  `quota_max` usage it can reach ~$2.7/month (~₹240) — exceeding the ₹149
  Premium price. Quotas bound but do not eliminate this tail risk.
- Premium net receipts ≈ ₹149 × (1 − ~2%) ≈ ₹146/month.
- Contribution margin per paying user is positive at light/moderate usage
  even when all AI cost (including free users') is conservatively allocated
  to paying users; it turns negative under `quota_max` abuse.
- The **₹19 / 2-day intro offer's billing sequence is unconfirmed** — it is
  not modeled as recurring revenue, and `modelScenario` only counts
  `premiumMonthlyPriceInr` (₹149) as recurring revenue.
- Break-even paying users = `ceil(totalMonthlyCost / netPricePerUser)` —
  e.g. scenario B needs roughly 8–10 paying users to cover ~$130/month.

## 8. Dashboard assessment

A dedicated dashboard was **not built** — the reporting RPCs are the
practical minimum, and a UI would expose operational data that must stay
restricted. Recommended near-term path: an internal tool (Retool/Supabase
Studio query, or a small admin page gated by a service-role-held edge
function) calling `get_ai_usage_report(1|7|30)` and `evaluate_usage_alerts()`.
Do **not** grant these RPCs to `authenticated` — that would leak cross-user
data.

## 9. Retention

Raw usage events are pruned after **400 days** inside both record RPCs
(indexed deletes on `created_at`). `coach_usage_counters` daily rows older
than 400 days are pruned at the same time. Quota tables
(`food_recognition_daily_usage`, `food_recognition_requests` stale claims)
retain their existing lifecycle policies. Aggregates for reporting are
computed live over the retained window, so 24h/7d/30d reports are always
accurate; history beyond 400 days is intentionally discarded.
