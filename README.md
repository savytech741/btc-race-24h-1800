# btc-race-24h-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/savytech741/btc-race-24h-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/savytech741/btc-race-24h-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A slow-trend cbBTC trading bot for make.fun's "Race a BTC trading bot live for 24 hours" bounty. It trades $1,000 of paper USDC minute by minute on 1-minute on-chain cbBTC prices: an EMA(60)/EMA(180) trend core (80% of equity on a cross up), a 20% dip-buy slot when price falls 0.8% below the 60-minute high inside an intact uptrend, and whole-position exits on a cross back, a 0.8% trend break, a 2.5% trailing stop, or a 1.5% stop-loss. No new entries in the last 20 bars. On the kit's frozen dev window it made +$21.50 net PnL after every fee (5 trades, 2.0% max drawdown), and it is deterministic: two runs on the same bars produce the same orders.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1 on stdin/stdout (newline-delimited JSON). To grade it on the dev window with the competition kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/btc-race-24h-1800 --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=5q4p9tz4&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
