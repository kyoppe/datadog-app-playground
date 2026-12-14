# Minecraft Leaderboard

A Datadog App that turns Minecraft Family Day gameplay into a live, retro-style leaderboard.

## What it does

- Shows overall and category high scores for 3-minute and 5-minute rounds.
- Plots cumulative score progression from the start to the end of each round.
- Automatically switches between high scores and score progression, or lets you pin either view in settings.
- Filters results by date range and tags, and lets you exclude players.
- Shows the source of points, such as mining, building, crafting, and movement.

The app queries the `test.minecraftdog.points` metric, grouped by player and session. The Minecraft server sends cumulative scores as DogStatsD metrics.

## Run locally

Requires Node.js 20.19+ or 22.13+ and access to a Datadog organization.

```bash
npm install
npm run dev -- --org <datadog-org-id>
```

The Datadog Apps CLI handles local authentication. If you have only one saved Datadog login, the `--org` option can be omitted.

## Check and build

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Upload

```bash
npm run upload -- --org <datadog-org-id>
```

This builds the app and publishes it to the selected Datadog organization. `npm run build` alone does not upload anything.
