# Gamefeed

Local game discovery and recommendation experiment based on the Taskies Games feed. The interface and catalog are adapted from https://taskies.tech/games. Games run in third-party frames and remain hosted by their creators.

## How Gamefeed works

[Read the architecture guide](docs/Gamefeed-Architecture.md) for the player journey, 12 diagrams, ranking formulas and a comparison with X. For presentations, download the [offline HTML version](docs/Gamefeed-Architecture.html) and open it in a browser.

## Run locally

With Node.js 24 installed, run `npm ci`, then `node server.cjs` or double-click `start.cmd` on Windows. Open http://127.0.0.1:8173/ in a browser with internet access.

The public feed uses X-style ranking for everyone. Dev shows the active ranker, estimated engagement and queue, and provides Reset feed. Previous algorithm selections are ignored while the browser identity, likes and visit history are preserved. The personal profile stays in local storage. All live feed modes automatically send new feedback and completed visits to PostgreSQL. A dismissible first-use notice explains tracking. **Dev → Community ranking** shows connection status, pending saves and aggregate results.

## Community experiment

Set DATABASE_URL in the ignored project .env to a Neon PostgreSQL connection string. The local server loads it at startup. Vercel needs its own server-side environment variable. The first API request creates gf_players and gf_events. For offline tests set EMBEDDED_DB=1 before starting the server to use PGlite in .gamefeed-db instead.

Tracking starts without opening Dev, including for browsers with the former sharing switch off. Existing local feedback is never backfilled. On localhost, open Dev and select Hybrid ranking to compare the same upcoming games. Clear both ranker checkboxes for Personal. Original keeps catalog order and labels its visits separately. Disable Lock next 5 to see immediate movement. Community signals refresh after writes and every minute in an active X-style or Hybrid tab. The current game stays mounted.

- Each live feed browser gets a random token. Only its hash is stored on the server. A reset revokes that hash and deletes its events. Clearing browser storage first loses access to the remote reset.
- Events are sent when feedback changes or a visit ends. Up to 100 unsent events are buffered per tab in session storage and retried with the same IDs. Closing a disconnected tab can lose unsent events. The feed remains usable during outages. Reset requires the database to confirm deletion before the browser rotates its identity.
- Completed views and like changes include position, rank score, discovery status, ranking mode and up to 30 seconds of estimated engagement. The profile uses confidence thresholds. No iframe contents are collected.
- The read window is the newest 5,000 events within 30 days. Older rows remain until reset. A player contributes at most one vote per game, using the latest like state and latest qualifying visit or skip. Other players supply popularity with five neutral prior votes. Trend compares two consecutive 24-hour windows.
- With all inputs available the weights are 40% personal, 25% peers, 15% popularity, 10% recent session and 10% trend. Missing inputs are excluded and weights rescaled. Peer similarity uses shared positive games divided by the geometric mean of positive counts, excluding the candidate. At least two shared games and two matching peers are required.
- Try five separate Chrome profiles. Have three like the same two games as you, then like a third game you haven't seen. Check its score in Hybrid. Use a fifth profile with different likes as a control.
- The dashboard compares observed qualified visits by mode. Users choose their mode, so this comparison cannot establish causality. Anonymous clients can fabricate votes. Add abuse controls and a retention policy before a public rollout.

Run `node qa/community.cjs` to test five identities, ranking and reset with in-memory PostgreSQL and Chrome. This test never uses the Neon connection.

## Default X-style ranking

The main feed starts with X-style scoring, including while shared signals load. Original, Personal and Hybrid comparisons are available in Dev only on localhost or a loopback IP. These overrides last for the current tab session. The standalone playground still allows simulated comparisons. The main feed uses shared aggregates when available. The playground works from its demo profile alone. Both keep the existing discovery, diversity, seen and lock controls.

The JavaScript implementation in engine.js adapts the multiplicative branch of [X's value model](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/xai-value-model/scoring.rs) at 7e15606. Gamefeed supplies its own estimates and settings.

1. Score the full eligible catalog. Estimate like, play, replay, skip and normalized dwell using tag affinity and optional peer, popularity, trend and recent activity. Shrink per-game observations toward eight prior observations. Each other browser contributes at most once per game. The percentages are heuristic estimates until evaluated on held-out traffic.
2. Combine 0.5 + 6 × like + 4 × play + 3 × replay − 5 × explicit negative feedback. For nonnegative results multiply by (1 + skip)⁻² and (1 + 0.8 × dwell), then add 0.001. Route negative values through the small offset range. Dwell is a fraction of 30 weighted seconds.
3. In descending score order, multiply by 0.5 + 0.5 × 0.6ᵏ for k higher-ranked games from the same creator. Apply Gamefeed's queue rules. The dashboard explains the first flexible pick. Playground rows show individual calculations.
4. The backend records x-v1 separately. Compare estimated plays per visit against Personal, Hybrid and Original. No X weights, private data, trained Phoenix model or production settings are included.

Run `node qa/x-ranker.cjs` with the local server running.

## Tests

From the project root, install test dependencies with `npm ci --prefix qa`. With Chrome installed and the server running, run `node qa/recommend.cjs` and `node qa/confidence.cjs`. These tests isolate external requests. The separate `node qa/check.cjs` audit loads live external sites and can use significant bandwidth. Generated audit results stay local.

## Recommendation playground

Open http://127.0.0.1:8173/playground. Choose a persona or like Awards Racing, then expand an upcoming game to inspect its score. Toggles change diversity, repeat penalties and discovery slots in the demo only. Changing personas starts a fresh demo. Simulations use the same tag weights and visit thresholds as the main feed. Playing a game here does not record real interactions. Run `node qa/playground.cjs` for a browser smoke test.

### Stable recommendations

Use **Lock next 5** under Up next in the playground or the For you Dev panel. Turning it off immediately reranks eligible games. The feed remembers this setting locally. The playground has its own toggle and Reset demo restores the default. With the lock on, the next five games stay in order while scores update. The sixth upcoming slot is the first that can move. Advancing consumes one reservation and fills the open slot. A new persona or reset starts a fresh queue. These reservations are logical only. No additional games are loaded.

### Adaptive discovery experiment

In the playground, switch Adaptive discovery on to compare against fixed 80/20 without resetting feedback. Disable Lock next 5 for an immediate comparison. Gold marks discovery slots in the next 20. Locked picks retain their selection method until consumed.

The experimental policy uses 60% discovery for a fresh profile, 40% while learning and 20% after feedback on four games or for presets. With eight positive games and at least 60% sharing a tag, discovery drops to 15%. Three skips among the last five feedback actions temporarily raise established profiles to 40%. Adaptive picks rotate between related interests, unfamiliar tags and repeatable wildcard choices, falling back to the available pool. This compares both the rate and the selection strategy. Run `node qa/adaptive.cjs` to test it.
