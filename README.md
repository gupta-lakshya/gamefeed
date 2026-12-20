# Gamefeed

Local game discovery and recommendation experiment based on the Taskies Games feed. The interface and catalog are adapted from https://taskies.tech/games. Games run in third-party frames and remain hosted by their creators.

## Run locally

With Node.js installed, run `node server.cjs` or double-click `start.cmd` on Windows. Open http://127.0.0.1:8173/ in a browser with internet access.

Use **For you** to personalize upcoming games, **Original** for the captured order, and **Dev** to inspect estimated engagement. Preferences are browser-local. See [PLAN.md](PLAN.md) for proposed backend and analytics work.

## Tests

From the project root, install test dependencies with `npm ci --prefix qa`. With Chrome installed and the server running, run `node qa/recommend.cjs` and `node qa/confidence.cjs`. These tests isolate external requests. The separate `node qa/check.cjs` audit loads live external sites and can use significant bandwidth. Generated audit results stay local.

## Recommendation playground

Open http://127.0.0.1:8173/playground. Choose a persona or like Awards Racing, then expand an upcoming game to inspect its score. Toggles change diversity, repeat penalties and discovery slots in the demo only. Changing personas starts a fresh demo. Simulations use the same tag weights and visit thresholds as the main feed. Playing a game here does not record real interactions. Run `node qa/playground.cjs` for a browser smoke test.
