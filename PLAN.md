# Gamefeed implementation plan

**Status — Proposed only.** No implementation or infrastructure changes are authorized by this plan.

## Goal

Find out whether personalized ranking and preloading improve meaningful engagement without slowing the current game, wasting resources, or confusing load time with play.

## Baseline to preserve

- Keep all 72 catalog entries, the captured Taskies order in Original mode, the current For you ranker, and the live Dev overlay.
- Keep the existing localStorage keys gamefeed.preferences.v1 and gamefeed.mode. Import existing preferences once per browser with an idempotent migration. Label these as legacy aggregates and never fabricate historical events.
- Treat iframe load and focus as estimates. A cross-origin game can fire load while blocked or keep downloading assets afterward. Record unknown outcomes separately from confirmed failures.

## Proposed architecture

Keep the existing frontend and local URL. Add a same-origin Node.js and TypeScript API using Fastify, Prisma migrations and PostgreSQL via Docker Compose. Bind locally for the experiment. Keep ranking in the browser initially and log its inputs and outputs. Defer a separate ranking service, Redis and ML infrastructure until measurements justify them.

## Milestones and completion checks

### 1. Local backend and durable identity

- Add health checks, migrations, catalog seeding by stable game ID, database backup and restore instructions, and a configurable local connection.
- Assign a random browser ID and a distinct session ID per tab session. Define an inactivity timeout and record separate visits to the same game.
- Keep the feed usable offline. Avoid raw keystrokes, emails, fingerprinting and full URLs. Define retention, deletion and export controls before collecting data from other people.
- **Done when** restarting the stack preserves data, repeating the import creates no duplicates, and existing likes, weights and Original order survive migration.

### 2. Event collection and replay

- Record session boundaries, impressions, navigation direction, frame requests and load events, visibility, focus changes, hover transitions, likes and unlikes, revisits, skips, preload lifecycle and errors. Emit transitions instead of polling records.
- Include event ID, schema version, browser/session/visit IDs, game ID, sequence, client time, monotonic elapsed time and server receipt time. Link the recommendation decision and experiment assignment.
- Batch writes through a validated events endpoint. Buffer unsent events in bounded IndexedDB storage, retry with backoff and deduplicate by event ID. Handle page exit and incomplete sessions without assuming a final event arrived.
- Derive load, visible, focused and weighted durations separately. Preserve the current confidence weights and thresholds as a versioned configuration. Track explicit likes separately.
- **Done when** scripted sessions replay to the expected totals after retries, reordered events, reloads and network loss. Hidden and preload-only intervals earn zero engagement.

### 3. Recommendation decision log

- Record algorithm version, catalog version, eligible candidates, tag contributions, scores, displayed positions, original/discovery/personalized source and any locked next game. Distinguish a proposed candidate from an impression actually shown.
- **Done when** a developer can reconstruct why a game appeared at a given position without consulting the current profile.

### 4. Historical dashboard and baseline

- Add /analytics alongside the live Dev overlay. Filter by date, game, mode, algorithm and experiment. Show sample counts, session timelines, per-game performance and CSV export.
- Measure weighted engagement per visible browsing minute, engagement per impression, quick skips, likes, revisits, genre diversity and abandonment before frame load. Count loading time in the browsing denominator. Separate focus-based estimates from confirmed gameplay.
- Show median and p95 time from selection to frame load, time to first focus, and unknown versus confirmed failures. Annotate known host issues using qa/report.csv. Keep slow or inconclusive checks distinct from failures.
- **Done when** dashboard totals reconcile with fixture events and SQL, including empty ranges and incomplete visits. Capture a no-preload baseline before changing loading behavior.

### 5. Preloading experiment

- Default to one live frame. Add a feature flag, immediate rollback and per-game policy. Start with all hidden iframe preloads disabled.
- Compare **control** (on demand), **A** (preconnect to the next eligible origin) and **B** (one verified-safe hidden iframe). Test connection warming first. Skip speculative work on hidden tabs, data-saving or constrained devices, and rapid scrolling.
- Allowlist hidden frames only after checking background audio, GPU and memory impact, unwanted network activity, creator analytics, multiplayer joins and embedding permissions. Exclude uncertain or heavy games. Never bypass embedding restrictions.
- Keep the next five positions locked. Warm at most one eligible game in the experiment. Re-rank later positions normally. Promote the existing iframe without reloading it, dispose of stale frames, and fall back to on-demand loading on failure. Preserve backward navigation.
- Start impressions only on visible selection. Track preload start, completion, promotion, cancellation and waste separately. Measure residual wait after selection and total loading cost. Do not count speculative focus or likes.
- **Done when** tests verify at most two mounted frames, no hidden engagement or audible background playback, safe cancellation and immediate rollback. If no game passes the safety checks, defer B.

### 6. Evaluate before changing ranking

- Run repeatable paired trials on the same games, device and network with cold and warm caches. Hold feed order constant and apply equivalent next-game locking across comparison arms. Log assigned arm and actual behavior separately.
- Compare median and p95 residual wait, abandonment, first focus, preload hits and waste, transferred bytes, memory, frame rate and active-game responsiveness. Use manual readiness checks for a sample where iframe load is misleading.
- Set performance budgets and success criteria from the baseline before enabling experiments. Reject variants that disrupt playback or materially increase resource use without meaningful latency gains. Treat single-user results as exploratory.
- For a later multi-user test, assign stable randomized cohorts and define sample size and stopping rules in advance. Test ranking separately from loading.
- Evaluate interest decay, tag normalization, diversity and performance-aware ranking through replay first. Consider collaborative filtering only when multiple users provide enough data.

## Proposed data model

| Entity | Purpose |
| --- | --- |
| users, sessions | Pseudonymous browser identity and session boundaries |
| games | Catalog metadata, stable IDs and preload policy |
| events | Deduplicated raw transitions for replay |
| game_impressions | Derived visit durations, outcomes and confidence version |
| user_interests | Rebuildable preference weights plus legacy baseline |
| recommendations | Candidate scores, selection reasons and delivered positions |
| game_performance | Derived per-game load and reliability summaries |
| experiments, assignments | Variant definitions, exposure and stable cohort membership |

## First implementation scope, once approved

Start with milestone 1 only. Verify the local environment and preserve the current profile before introducing persistent storage. Keep preloading disabled until the measurement and safety checks are in place.
