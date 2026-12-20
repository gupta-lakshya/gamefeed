# Gamefeed

Local game discovery and recommendation experiment based on the Taskies Games feed. The interface and catalog are adapted from https://taskies.tech/games. Games run in third-party frames and remain hosted by their creators.

## Run locally

With Node.js installed, run `node server.cjs` or double-click `start.cmd` on Windows. Open http://127.0.0.1:8173/ in a browser with internet access.

Use **For you** to personalize upcoming games, **Original** for the captured order, and **Dev** to inspect estimated engagement. Preferences are browser-local. See [PLAN.md](PLAN.md) for proposed backend and analytics work.

## Tests

From the project root, install test dependencies with `npm ci --prefix qa`. With Chrome installed and the server running, run `node qa/recommend.cjs` and `node qa/confidence.cjs`. These tests isolate external requests. The separate `node qa/check.cjs` audit loads live external sites and can use significant bandwidth. Generated audit results stay local.

## Recommendation playground

Open http://127.0.0.1:8173/playground. Choose a persona or like Awards Racing, then expand an upcoming game to inspect its score. Toggles change diversity, repeat penalties and discovery slots in the demo only. Changing personas starts a fresh demo. Simulations use the same tag weights and visit thresholds as the main feed. Playing a game here does not record real interactions. Run `node qa/playground.cjs` for a browser smoke test.

### Stable recommendations

Use **Lock next 5** under Up next in the playground or the For you Dev panel. Turning it off immediately reranks eligible games. The feed remembers this setting locally. The playground has its own toggle and Reset demo restores the default. With the lock on, the next five games stay in order while scores update. The sixth upcoming slot is the first that can move. Advancing consumes one reservation and fills the open slot. A new persona or reset starts a fresh queue. These reservations are logical only. No additional games are loaded.

### Adaptive discovery experiment

In the playground, switch Adaptive discovery on to compare against fixed 80/20 without resetting feedback. Disable Lock next 5 for an immediate comparison. Gold marks discovery slots in the next 20. Locked picks retain their selection method until consumed.

The experimental policy uses 60% discovery for a fresh profile, 40% while learning and 20% after feedback on four games or for presets. With eight positive games and at least 60% sharing a tag, discovery drops to 15%. Three skips among the last five feedback actions temporarily raise established profiles to 40%. Adaptive picks rotate between related interests, unfamiliar tags and repeatable wildcard choices, falling back to the available pool. This compares both the rate and the selection strategy. Run `node qa/adaptive.cjs` to test it.
