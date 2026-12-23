# nuomici-drift-chain

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/honeyboo7/nuomici-drift-chain/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/honeyboo7/nuomici-drift-chain/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Mochi Drift Chain: Your Line Picks Your Item.** A kart racer where the
line you drift decides the item you get. Hug the inside of a bend and the
preview chip over your kart reads BOOST; ride the wide outside line and it
reads SHIELD; link two or more drifts into a chain and the chain overrides
your line — you lock a BANANA instead. Release the drift to lock the
previewed item and fire a burst that scales with your drift tier and chain
length. Three numbered cards on the HUD always show the choice you are
making: 1 INSIDE → BOOST, 2 OUTSIDE → SHIELD, 3 CHAIN 2+ → BANANA, with
the card that will actually lock enlarged and marked ACTIVE. Hold a drift
long enough and it charges Spark → Flame → Rainbow; from chain x3 the HUD
slims to a focus view — cards, preview chip, speed/chain and minimap —
and the camera eases back so the burst stays in frame.

2 tracks (Sunset Coast, Neon Night Market) × forward/reverse = 4 layouts ·
3 items × 3 drift tiers (Spark / Flame / Rainbow) = 9 item variants ·
8 racers · 3 laps. Item boxes on the track grant items too, bananas spin
whoever hits them (including you), and a shield bubble blocks exactly one
spin.

## Controls

- ←→ / A D — steer · ↑ / W — accelerate · ↓ / S — brake
- SHIFT or SPACE + steer — drift; release to lock the previewed item
- E (or click the card fan / item slot) — use item
- ENTER — start / race again; title screen ↑↓ chooses the layout

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or serve `game/` with any static HTTP server. No build step, no network.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
