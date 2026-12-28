# How Gamefeed chooses the next game

**Management briefing and technical reference** · Public feed `x-v1` · [Gamefeed](https://gamefeed-omega.vercel.app/) · Build [a2864d2](https://github.com/gupta-lakshya/gamefeed/tree/a2864d29f0ad0d903637648eb4ddb81848bfc09b)

> **The pitch**
> Gamefeed adapts the way X’s published For You code combines predicted actions into a ranking score. We use it to decide which games a player is most likely to enjoy. The player’s browser estimates interest from likes, skips, focused time and repeat visits. When enough players have overlapping histories, their preferences also influence the order. The scoring rules run today. We still need to measure their impact and train a prediction model on real gameplay data.

**For a five-minute meeting**, show sections 1, 2, 5 and 8. Use sections 3, 4, 6 and 7 for questions about implementation. Section 9 gives the next decision. The appendix contains the exact formulas, database fields and source references.

## 1. What changes after one like?

A new player opens **Awards Racing** and taps the heart. The browser immediately updates the player’s racing preference and recalculates the remaining games. The current game stays mounted. With the default queue lock, the next five games stay in place. **Position 7 is the first slot that can change.**

```mermaid
flowchart LR
    A["1 · Awards Racing"] --> B["Player taps Like"]
    B --> C["Racing interest +5"]
    C --> D["Recalculate upcoming scores"]
    D --> E["2–6 · Keep positions"]
    D --> F["7 · HexGL moves up"]
    D --> G["8 · Storm Race moves up"]
    D --> H["9 · FULL SEND moves up"]
```

**Figure 1.** One action changes later recommendations without interrupting the current game.

| Feed position | Before the like | After the like | Explanation |
|---|---|---|---|
| 1 | Awards Racing | Awards Racing | Still playing |
| 2–6 | Godawful, Sunset City, FOLDWATER, Dirt Line, DroneSim | Same five games | The queue lock preserves their order |
| 7 | The Evolution of Trust | **HexGL** | First flexible position |
| 8 | CS Surf | **Storm Race** | Shares the racing tag |
| 9 | RetroGames | **FULL SEND** | Shares the racing tag |
| 10 | Betrayal.io | The Evolution of Trust | Fixed discovery slot uses the first remaining catalog game |

This order was reproduced with the ranking code in the cited build, a fresh profile, no community data, default settings and one like. It is a controlled example. The scores are ranking points, so doubling a score does not mean the player is twice as likely to play. Other profiles can produce different results.

### What moved HexGL?

| Estimate for HexGL | New profile | After the racing like |
|---|---:|---:|
| Like | 8.0% | 17.6% |
| Meaningful play | 35.0% | 50.6% |
| Replay | 6.0% | 11.1% |
| Quick skip | 32.0% | 20.6% |
| Expected share of 30 weighted seconds | 30.0% | 43.5% |
| **Score before optional queue penalties** | **1.82** | **3.63** |

These are estimates produced by the current rules. The team has yet to establish whether, for example, 50.6% of comparable recommendations lead to a meaningful play.

## 2. What happens when a player opens and scrolls?

The feed starts with a local decision. That keeps a database round trip off the critical path for displaying the first game. It also means a new visitor may initially see familiar catalog ordering. With few signals, many games tie.

```mermaid
sequenceDiagram
    participant P as Player
    participant B as Browser
    participant A as Gamefeed API
    participant G as Game host
    P->>B: Open Gamefeed
    B->>B: Read profile and rank 72 catalog entries
    B->>A: Request community signals
    B->>G: Load the current game in one iframe
    A-->>B: Return aggregate signals when available
    B->>B: Update flexible positions
    P->>B: Like a game
    B->>B: Update preferences and rerank immediately
    B->>A: Save feedback event
    P->>B: Scroll away
    B->>B: Classify visit and remove old iframe
    B->>A: Save visit outcome
    B->>G: Mount the next settled game
```

**Figure 2.** Loading a game and fetching community evidence happen independently. The diagram shows one possible response order.

1. **Identify the browser.** A random token persists across visits when storage is available. No sign-in is required. A different device or browser profile usually creates a separate history.
2. **Rank the catalog.** The browser fetches `catalog.json` and evaluates all eligible games. It creates feed cards, then loads one actual game at a time. The first eligible cards can be locked before the community response arrives.
3. **Wait for scrolling to settle.** After about 320 ms of stillness, a card near the top of the feed becomes active. Rapidly passing a card can skip loading it altogether.
4. **Observe the active game.** The browser watches the frame’s load event, tab visibility, pointer hover and focus. Third-party games own the interaction inside the frame.
5. **Finish the visit.** When the card moves far enough away, the browser removes the frame, stopping its audio and releasing resources. The browser classifies the visit, saves the event and updates eligible positions. It also tries to finish a visit when the page closes.
6. **Keep the feed stable.** The highest position reached marks the boundary for future reordering. Going back does not reshuffle earlier cards. At the end, navigation wraps to the existing list.

```mermaid
flowchart TB
    A["Current game · 1 running iframe"] --> B["Next 5 · order reserved"]
    B --> C["Remaining games · eligible to move"]
    C --> D["Ranked slots · highest available score"]
    C --> E["Discovery slots · separate selection rule"]
```

**Figure 3.** Reserving a position does not download the game. **Preloading is still pending.** Today, a slow third-party game can make a swipe feel slow even if its recommendation was ready instantly.

## 3. Where the work happens

Gamefeed uses a browser, a Vercel API and Neon PostgreSQL. Third-party sites serve the games. The API supplies shared evidence. The browser makes the final ordering decision.

```mermaid
flowchart TB
    subgraph Client["Player’s browser"]
        P["Local history and current session"]
        R["Ranking engine"]
        Q["Feed and queue"]
        T["Visit and feedback events"]
        P --> R --> Q --> T
        T --> P
    end
    V["Vercel · site and game catalog"] --> R
    Q --> G["One iframe on a third-party game host"]
    T -->|Save via HTTPS| A["Vercel · POST /api/community"]
    A -->|Write events| DB[("Neon PostgreSQL")]
    DB -->|Read recent sample| A
    A -->|Aggregate signals| R
```

**Figure 4.** The database stores interactions. No trained model runs on the server in this build.

| Component | Responsibility | What it does not do |
|---|---|---|
| `app.js` | Mount games, measure visits, handle likes and update the queue | Inspect game internals or verify a completed level |
| `engine.js` | Calculate personal interests, action estimates, ranking scores, discovery and diversity | Train a neural network |
| `community.js` | Manage the token, session interests, pending saves and shared signals | Send an entire browser history on every request |
| `api/community.js` | Validate requests, hash the browser token, read, save and reset records | Decide the final order of a player’s feed |
| `lib/signals.cjs` | Calculate votes, similarity, popularity, trends and per-game rates | Return other players’ raw histories to the browser |
| Neon PostgreSQL | Persist event rows and pseudonymous player IDs | Store the game files or a complete replay of every queue |
| External game host | Load and run the actual game | Supply a standard gameplay or completion signal to Gamefeed |

### What happens if the database is slow?

The browser continues using local signals and fallback estimates. A failing save goes into a per-tab retry queue. During an outage the feed remains usable, but other players cannot benefit from the missing events until they arrive. The start of a new feed can differ from a later refresh for this reason.

## 4. How we tell waiting from playing

A game can be visible while it is loading or while the player is away. Gamefeed converts elapsed time into **weighted seconds**. It adds the time since the previous update multiplied by the previous state’s weight. A single update credits at most one second, which limits overcounting after sleep or a suspended tab.

| State, in priority order | Credit per second | How it is detected |
|---|---:|---|
| Paused or loading | 0.0 s | Hidden tab, unfocused window, inactive card, interaction with Dev, or no iframe load event yet |
| Sustained focus | 0.8 s | Loaded game frame has held focus continuously for at least five seconds |
| Focused | 0.6 s | Loaded frame has focus for less than five seconds |
| Hover | 0.2 s | Pointer is over the frame without frame focus |
| Visible only | 0.1 s | Game is active and visible without focus or hover |

```mermaid
flowchart TD
    A["Visit ends"] --> B{"Loaded and visible ≥ 1.2 s?"}
    B -->|No| I["Ignored"]
    B -->|Yes| C{"Visible ≥ 5 s?"}
    C -->|No| K["Quick skip"]
    C -->|Yes| D{"Ever focused?"}
    D -->|No| N["No focus"]
    D -->|Yes| E{"At least 20 weighted s?"}
    E -->|Yes| L["Long view"]
    E -->|No| F{"At least 10 weighted s?"}
    F -->|Yes| Q["Qualified visit"]
    F -->|No| S["Short view"]
```

**Figure 5.** Exposure thresholds use active visible time. The play thresholds use weighted time. A like or unlike is a separate event that can occur during any visit.

| What the player does after load | Approximate weighted time | Outcome |
|---|---:|---|
| Scrolls away after 0.8 seconds | Under 0.8 s | Ignored |
| Leaves after 3 seconds | Under 3 s | Quick skip |
| Watches for 30 seconds without ever focusing or hovering | 3 s | No focus |
| Keeps focus for 15 seconds | 5 × 0.6 + 10 × 0.8 = 11 s | Qualified visit |
| Keeps focus for 30 seconds | 5 × 0.6 + 25 × 0.8 = 23 s | Long view |
| Leaves a game focused for 30 minutes | Database value capped at 30 s | One long view |

**Important limitation.** An iframe can report a load even if the game did not render correctly. Focus can remain on a game while the player steps away. A short skip could mean slow loading, disinterest or a broken game. The present data cannot distinguish those causes reliably.

## 5. How the system uses other players’ preferences

**Collaborative filtering is implemented.** The system looks for people who reacted positively to at least two of the same games. It asks whether those people also liked, played or skipped a game you have not yet tried. It can recommend a game even when the game shares no genres with your favourites.

```mermaid
flowchart LR
    U["You · liked A and B"] --> M["Compare positive histories"]
    B["Player B · liked A, B and C"] --> M
    C["Player C · liked A, B and C"] --> M
    D["Player D · liked chess and puzzles"] --> M
    M -->|B and C qualify| V["Two positive votes for C"]
    M -->|D has no overlap| X["No peer vote from D"]
    V --> R["Game C earns a peer boost"]
```

**Figure 6.** This is a worked illustration. Two matching players are the minimum for a peer signal. A positive boost does not guarantee a specific feed position.

### Example with actual numbers

Assume the histories above contain only the listed likes. When evaluating C, remove C from the histories used to find similar players. You, B and C then each have exactly A and B. Both similarities equal 1. Player D shares neither game.

- The two qualifying players each vote +1 for game C.
- The peer score is `(1 × 1 + 1 × 1) / (1 + 1 + 2) = 0.50`. The extra 2 reduces the influence of small samples.
- With a 20% peer coefficient, that adds **0.10 to affinity**, before the remaining inputs and action calculations.
- If only one similar player voted, there would be no peer contribution. A second player who skipped C could reduce the result.

| Shared measure | What question it answers | Minimum evidence |
|---|---|---|
| Peer preference | How did players with overlapping positive histories react? | Two other shared positive games per peer and at least two qualifying peers who voted on the candidate |
| Global popularity | How well does the game perform across other players? | Two other voters. Five neutral votes smooth the result |
| Trend | Is recent sentiment stronger than it was yesterday? | Two other voters in each of the two consecutive 24-hour windows |
| Action rates | How often do other players like, play, replay or skip this game? | Two other browsers with eligible visits. Each browser contributes once to each rate |

The API excludes the requesting browser from its own community evidence. Repeated visits can establish replay behaviour but cannot create dozens of independent votes. The API considers up to **5,000 events from the most recent 30 days across the whole feed**. At higher volume this sample may cover much less than 30 days.

**Why the feature may be quiet at launch.** Five visitors alone do not guarantee a useful peer signal. They need overlapping positive histories and feedback on the candidate. We have tested the logic with simulated profiles. We have not demonstrated a gain in player engagement from collaborative filtering.

## 6. From five signals to one ranking score

There are three separate decisions. First, estimate a player’s interest in a game. Second, estimate what the player may do. Third, combine those outcomes into a score and apply feed rules. A high score helps in ranked positions, but it cannot override an existing lock or a reserved discovery slot.

```mermaid
flowchart LR
    T["Personal taste · 55%"] --> A["Affinity"]
    P["Similar players · 20%"] --> A
    S["Current session · 10%"] --> A
    G["Global popularity · 10%"] --> A
    R["Trend · 5%"] --> A
    A --> E["Action estimates"]
    H["Observed game rates and fallback estimates"] --> E
    E --> V["Value score"]
    V --> Q["Queue rules"]
```

**Figure 7.** These percentages apply only to the affinity calculation. They do not allocate feed slots. If peer evidence is missing, its contribution is zero. The other coefficients stay unchanged.

### The personal profile and current session serve different purposes

| Evidence | Influence on matching tags |
|---|---|
| Active like | +5. An unlike removes that bonus |
| Long view | +1 each, up to +3 per game |
| Repeat qualifying play | +1 each after the first qualifying play, up to +2 per game |
| Quick skip | −0.35 each, with a maximum deduction of 1 per game |
| First qualified visit under 20 weighted seconds | Marks the game visited and influences the session and community signals. No long-view bonus |

The browser adds these points to each eligible tag. A like on Awards Racing adds interest in **racing**. It ignores technical tags such as `three.js`, `3d` and `webassembly`. The session profile separately remembers up to five distinct games with recent feedback. This lets a current burst of interest influence the order without erasing the longer history.

```mermaid
flowchart TD
    A["Estimated like, play and replay"] --> E["Engagement value"]
    B["Estimated skip"] --> S["Penalty multiplier"]
    C["Expected dwell"] --> T["Time multiplier"]
    E --> V["Combine the three values"]
    S --> V
    T --> V
    V --> F["Reduce repeated creators"]
    F --> D["Optional novelty and genre adjustments"]
    D --> Q["Final score for this slot"]
```

**Figure 8.** A game with a high potential play rate can still lose to a game that people are less likely to skip. These predictions are currently hand-designed estimates. The appendix gives the exact equations.

### How exploration changes the order

| Setting | Fresh-browser default | What it controls |
|---|---|---|
| Discovery | On, fixed 20% | Every fifth slot takes the first remaining catalog candidate. The other slots compete on score |
| Adaptive discovery | Off | When enabled, the target varies from 15% to 60% based on history and recent skips |
| Queue lock | On | Preserve the next five upcoming slots beyond the furthest reached game |
| Repeated creator adjustment | Active | Within the scored pool, the first three games from one creator receive multipliers of 1.00, 0.80 and 0.68 |
| Genre diversity | Off | If enabled, a positive candidate loses 4 points for matching the last game’s tags and 2 for matching the preceding one |
| Prefer unseen | Off | If enabled, a seen game loses 3 points |

```mermaid
flowchart LR
    A["Slots 1–4 · ranked"] --> B["5 · discovery"]
    B --> C["6–9 · ranked"]
    C --> D["10 · discovery"]
    D --> E["Repeat pattern"]
```

**Figure 9.** The default 80/20 split is a scheduling rule. Discovery does not guarantee an unfamiliar genre or a random pick. With adaptive discovery enabled, the feed can rotate related interests, unfamiliar tags and repeatable wildcard choices.

## 7. What we collect and what we can prove

The live feed records feedback and completed visits automatically. A first-use notice explains tracking. The same browser can return with its identity and history. The test playground uses its own simulated profile and sends no Gamefeed activity events.

```mermaid
flowchart TB
    M["In memory · focus, visibility, load and hover"] --> O["Visit outcome and capped time"]
    L["Local storage · random token and personal history"] --> R["Local ranking"]
    R --> D["Position, mode, score and discovery flag"]
    O --> B["Per-tab queue · up to 100 pending events"]
    D --> B
    B --> A["API validates event and hashes token"]
    A --> P[("PostgreSQL · event history")]
    P --> C["Community aggregates"]
    C --> R
```

**Figure 10.** The API receives a browser token, stores its SHA-256 hash and returns aggregate recommendation data. This is pseudonymous tracking. A browser ID does not establish a unique person.

| Data boundary | Examples | What management can conclude |
|---|---|---|
| Saved to PostgreSQL | Hashed browser ID, game, event type, weighted milliseconds, time received, position, algorithm, discovery and final score | Compare recorded behaviour by game, position and feed type |
| Local browser storage | Browser token, likes, skips, repeat counts, visit history, ranking settings | Personalisation survives a return on the same browser when storage is available |
| Temporary memory | Frame load delay, visibility, focus count, hover, raw timer values and scoring components | The live dashboard can explain current behaviour. Those details cannot be reconstructed later from event rows |
| Outside Gamefeed event logging | Network speed, device model, IP address in the activity database, location, exact game inputs, scores, levels and completions | A skip does not identify a slow network or prove the player disliked a game |

Hosting services and game publishers can process technical request information independently. This inventory covers Gamefeed’s own implementation.

### Reliability and deletion

- **Save delivery.** Each event gets a UUID. Duplicate submissions for the same player and event are ignored. A failed request times out after 12 seconds. Retries start at 1.5 seconds and back off to 60 seconds.
- **Loss cases.** Up to 100 unsent events stay in tab session storage. The oldest can drop if the buffer fills. Closing an offline tab can lose unsent records. The server timestamp reflects insertion time.
- **Refresh.** Community data is requested at startup, about 900 ms after the save queue drains, and about once a minute in an active public tab. The current game is not remounted for a ranking update.
- **Reset.** Dev → Reset feed deletes linked event rows, clears local preferences and pending events, and rotates the token after confirmation. The old hash remains marked revoked to block late writes. Clearing browser storage first can break the link required for deletion.
- **Retention.** The 30-day query window limits ranking reads. No scheduled deletion of older records appears in the reviewed application.

### What counts as success?

The dashboard counts Qualified visit and Long view as plays. Counted visits also include Quick skip, Short view and No focus. It omits Ignored, Like and Unlike. The ratio **plays ÷ counted visits** is an estimate of engagement. It can miss failures before load, and it cannot measure actual completed games.

## 8. What came from X and what we built

**The strongest direct connection to X is the scoring code.** Gamefeed’s `xValue` and creator adjustment adapt the multiplicative scoring branch and repeated-author logic in [X’s published value model](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/xai-value-model/scoring.rs). We changed the actions, estimates and coefficients for games. The diagram compares one published path with the current product. It does not describe every experiment running at X.

```mermaid
flowchart TB
    subgraph X["Published X architecture"]
        X1["Posts from followed accounts and retrieved candidates"] --> X2["Phoenix predicts actions from learned patterns"]
        X2 --> X3["Value scoring and author diversity"]
        X3 --> X4["Select and serve posts"]
    end
    subgraph GF["Gamefeed x-v1"]
        G1["All eligible games"] --> G2["Rules estimate actions from tags and community data"]
        G2 --> G3["Adapted scoring and creator diversity"]
        G3 --> G4["Reserve discovery and lock upcoming games"]
    end
    X3 -.->|Scoring logic adapted| G3
```

**Figure 11.** The link is narrow and specific. We can point to the scoring implementation. We do not use Phoenix’s trained model, X’s private data or X’s live configuration.

| Capability | X’s published approach | Gamefeed today | Relationship |
|---|---|---|---|
| Candidate selection | Thunder, Phoenix retrieval and additional sources such as SimClusters | Evaluate every eligible game from a catalog of 72 | Different implementation, appropriate for a small catalog |
| Behavioural history | User interactions feed learned prediction systems | Browser profile, current session and saved events | Same purpose, simpler representation |
| Collaborative preferences | Learned relationships and community-based retrieval | Positive-game overlap and cosine similarity | Our own implementation |
| Action estimates | Transformer-based predictions for many post interactions | Hand-set rules for likes, plays, replays, skips and expected dwell | Adapted concept |
| Action scoring | Configurable value model includes multiplicative and additive paths | Multiplicative scoring with gaming-specific inputs | Direct adaptation of one branch |
| Repeated creators | Author repetition reduces value | Same decay shape applied to game creators | Adapted formula with our own settings |
| Final feed | Filtering, selection and blending across sources | Stable positions, fixed or adaptive discovery, optional novelty and genre penalties | Gamefeed-specific rules |
| Training and evaluation | Published model and training infrastructure | No trained prediction model, automated retraining or randomized production experiment | Open work |

### How to answer the comparison in a meeting

**“Did we use X’s code?”** Yes. We studied the published repository and adapted specific scoring and diversity formulas into JavaScript. We built the game interaction model, browser tracking, community calculations and delivery system ourselves.

**“Does it learn?”** The feed adapts when a player acts and when community evidence changes. Its coefficients do not retrain automatically. The distinction matters because updating a profile is much cheaper than training a model and proves a different capability.

**“Is it as accurate as X?”** We cannot make that claim. The products predict different outcomes, X’s production settings are unavailable, and Gamefeed has no controlled evidence of improvement over a baseline yet.

**“How complete is it?”** The team can demonstrate the full path from interaction to reordered queue. The remaining questions are whether the signals represent enjoyable play, whether recommendations improve measured outcomes and how the system performs under real traffic.

## 9. What management should decide next

**Fund measurement and a controlled pilot before a neural-model project.** Scoring 72 games is practical today. The largest uncertainty is whether the predicted outcomes correspond to actual player satisfaction.

```mermaid
flowchart LR
    A["Now · functioning feed"] --> B["Measure exposure and loading"]
    B --> C["Compare against a baseline"]
    C --> D{"Reliable improvement?"}
    D -->|Yes| E["Expand rollout and monitor"]
    D -->|Unclear| F["Investigate signals and retest"]
    F --> C
```

**Figure 12.** Proposed evaluation plan. The current production release has one public ranking mode. No randomized test is running as part of this implementation.

| Priority | Proposed change | Decision it enables |
|---|---|---|
| 1. Validate measurement | Add an impression ID, session ID, exposure timestamp, load status, raw visible time and decision version. Where possible, ask game hosts for ready and start events | Separate slow loading and broken games from genuine skips |
| 2. Establish a baseline | Randomly assign participating browsers consistently to x-v1 or a baseline. Hold the catalog, discovery and lock rules constant | Determine whether ranking increases meaningful plays rather than benefiting from position or catalog differences |
| 3. Track quality and coverage | Compare plays per eligible impression, early exits, time to readiness, return behaviour, and share of candidates with real peer evidence | Decide whether a gain comes with unacceptable latency, reduced variety or sparse evidence |
| 4. Prepare to grow | Review event retention, abuse controls, observability, aggregation costs and the latest-5,000-event limit | Decide when to precompute aggregates or change the serving design |
| 5. Train only when justified | Compare learned action predictions against current estimates on later, held-out events. Consider embeddings and retrieval when catalog size or measured latency warrants them | Establish whether additional model complexity is worth operating |

**Avoid three claims in a pitch.** We have no evidence yet of a specific uplift, parity with X or confirmed gameplay inside every third-party game. A deployment and passing functional tests demonstrate that the system operates. A controlled experiment would answer whether it performs better.

### Suggested live demonstration

1. Open the [public feed](https://gamefeed-omega.vercel.app/) and select **Dev**. Show the active X-style ranker, upcoming games and first unlocked score breakdown.
2. Point out the five reserved slots. Like a racing game and compare the titles farther down. A returning profile and real community data can produce different titles from the worked example.
3. Show **Community ranking** to explain the difference between a player’s local history and aggregate evidence. The profile count represents other profiles with votes in the read sample, not concurrent visitors.
4. For a repeatable simulation, switch to the [playground](https://gamefeed-omega.vercel.app/playground), enable X-style scoring and use the demo feedback buttons. Playground actions do not enter the live activity database.
5. Close with one question for the team. **Which baseline and minimum improvement would justify a wider pilot?**

---

## Appendix A. Calculation reference

### A1. From preferences to affinity

The persistent profile and the session use the same tag-scoring function with different histories. The session gives a like-equivalent boost to qualified or long visits and a small penalty to skips. An unlike removes that game from the session map. This map is separate from the last five feedback actions used for adaptive discovery.

```text
personal points per game =
    (5 if liked, otherwise 0)
  + min(long views, 3)
  + min(qualified returns, 2)
  - min(0.35 × quick skips, 1)

personal tag score = sum of the candidate’s eligible tag weights
taste  = tanh(personal tag score / 10)
recent = tanh(session tag score / 10)

A = 0.55 × taste + 0.20 × peer + 0.10 × recent
  + 0.10 × global popularity + 0.05 × trend
```

The browser maps `sport` to `sports` and `explore` to `exploration`. A game can receive credit for multiple matching tags. The playground can model an explicit dislike worth −5. The public heart button only likes or removes a like.

### A2. How a vote differs from an action rate

A vote and a play rate answer different questions. A vote captures the most relevant current feedback per player and game. Rates describe the share of eligible browsers that demonstrated each behaviour in the sample.

| Quantity | Calculation |
|---|---|
| Vote | Latest active like wins at +1. Otherwise use the latest long view (+0.8), qualified visit (+0.5) or quick skip (−0.35). Unlike removes like precedence |
| Global popularity | Sum of other players’ votes divided by (voter count + 5) |
| Similarity | Shared positive games divided by the square root of the product of the positive game counts. Exclude the candidate from both sets |
| Peer score | Sum of (similarity × candidate vote) divided by (sum of similarities + 2) |
| Trend | Smoothed vote score for the last 24 hours minus the smoothed score for 24–48 hours ago |
| Eligible browsers n | Other profiles with at least one eligible visit for this game. Ignore Ignored and No focus. Like alone does not qualify a browser for action rates |
| Like, play and replay rates | Fractions of n with an active like, at least one qualifying play, or at least two qualifying plays, respectively |
| Skip and dwell rates | Fraction whose latest eligible visit was a quick skip, and mean of each latest eligible visit’s capped milliseconds divided by 30,000 |

### A3. Action estimates and value

For each outcome use its own observed rate and starting assumption, called a prior. Blend the observed data with the equivalent of eight prior observations. With insufficient data, use the prior alone. Limit each estimate to the range 0–1.

```text
B = (n × observed rate + 8 × prior) / (n + 8)
```

| Estimate | Prior | Adjustment to its own B |
|---|---:|---|
| Like | 0.08 | + 0.32 × A |
| Play | 0.35 | + 0.52 × A |
| Replay | 0.06 | + 0.17 × A + 0.08 × min(returns, 2) |
| Skip | 0.32 | − 0.38 × A + 0.12 × min(skips, 3) |
| Dwell fraction | 0.30 | + 0.45 × A |

```text
E = 0.5 + 6 × like + 4 × play + 3 × replay − 5 × explicit negative
S = 1 / (1 + skip)²
T = 1 + 0.8 × dwell

For E >= 0, value = E × S × T + 0.001
For E < 0,  value = ((E + 5) / 18) × 0.001

k = higher-ranked games from this creator before creator adjustment
creator multiplier = 0.5 + 0.5 × (0.6 ^ k)
slot score = value × creator multiplier + novelty + diversity
```

For HexGL in section 1, the fresh-profile calculation gives `2.56 × 1.24 / 1.32² + 0.001 = 1.822855`. After the like, `taste` and `recent` both equal `tanh(0.5)`. Affinity becomes about 0.3004. The new engagement value is 3.9147, the skip multiplier is 0.6877 and the time multiplier is 1.3481. With no creator or queue penalty, the result is **3.630443**.

### A4. Optional adaptive discovery

Apply the first matching rule. With discovery disabled the target is 0%. With adaptive mode disabled and discovery enabled it is always 20%.

| Priority | Profile condition | Adaptive target |
|---|---|---:|
| 1 | No game with a rating, qualified visit or skip | 60% |
| 2 | At least four distinct games with signals and at least three skips in the last five feedback actions | 40% |
| 3 | One to three games with signals | 40% |
| 4 | At least eight positive games and a shared tag across at least 60% of them | 15% |
| 5 | Other established profiles | 20% |

## Appendix B. Database fields and evidence

The API accepts `read`, `save` and `reset` actions. Each request includes the browser token. Only a save includes the event payload. The player hash, sequence and timestamp are supplied on the server side.

| Table | Fields | Purpose |
|---|---|---|
| `gf_players` | `player`, `revoked` | Hashed identity and revocation status |
| `gf_events` | `seq`, `player`, `id`, `created` | Database sequence, linked identity, event UUID and server timestamp |
| `gf_events` | `game`, `kind`, `ms` | Catalog ID, one of eight event labels, and 0–30,000 weighted milliseconds |
| `gf_events` | `position`, `mode`, `discovery`, `score` | One-based feed position, ranking mode, discovery flag and score |

The public mode is `x-v1`. `personal`, `hybrid` and `original` remain valid for older data and local comparisons. The alternative ranking modes are restricted to loopback hosts for developer testing. The separate playground uses synthetic state. Neither a complete candidate list nor each prediction component is stored per production decision.

### Implementation references

The links below pin the reviewed revisions. The Gamefeed links require repository access. The guide itself can be read offline.

| Topic | Source |
|---|---|
| Live feed lifecycle, timers and queue | [Gamefeed app.js](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/app.js) |
| Personal model, X-style scoring and discovery | [Gamefeed engine.js](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/engine.js) |
| Browser token, session state, retries and mode | [Gamefeed community.js](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/community.js) |
| PostgreSQL schema, read window and deletion | [Gamefeed API](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/api/community.js) |
| Similarity, vote thresholds and rates | [Community signal calculations](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/lib/signals.cjs) |
| Functional test coverage | [Five-profile simulation](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/qa/community.cjs) and [public feed checks](https://github.com/gupta-lakshya/gamefeed/blob/a2864d29f0ad0d903637648eb4ddb81848bfc09b/qa/public-feed.cjs) |
| Published X system design | [X For You repository](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/README.md) and [candidate pipeline](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/candidate-pipeline/candidate_pipeline.rs) |
| Direct scoring reference | [X value model](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/xai-value-model/scoring.rs) |
| Neural retrieval and prediction reference | [Two-tower retrieval](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/phoenix/xrex/models/recsys_two_tower_model.py) and [Phoenix ranking model](https://github.com/xai-org/x-algorithm/blob/7e15606a396122627075f34345461fa9090c8ac2/phoenix/xrex/models/recsys_model.py) |

*Scope. This guide describes the cited software revisions. The worked examples are reproducible calculations, not an engagement study or a statement of current user counts. The diagrams are Mermaid source in Markdown and embedded graphics in the companion HTML.*
