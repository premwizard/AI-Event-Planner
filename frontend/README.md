# Event Planner web app

Next.js app for planners. It talks to the API in `../backend`, which also handles accounts and signing in.

## Run

You need Node.js 22 or newer and the API running (see [Setup](../docs/setup.md)).

```sh
npm ci
cp .env.example .env.local
npm run dev         # http://localhost:3000
```

The API accepts this address by default. For another one, add it to `CORS_ORIGINS` in `backend/.env`
and restart the API.

Without `.env.local` the app runs as a preview: every main screen opens, with empty lists, and
nothing can be saved. The sign-in screen is at `/sign-in`.

## Demo

Runs the whole app with sample data and two ready accounts. It needs uv and a local Postgres server,
version 15 or later, with `psql` and the [pgvector](../docs/setup.md#pgvector) extension. Run `npm ci`
first. It creates the database `event_planner_demo`:

```sh
npm run demo         # http://localhost:3100, prints the sign-ins; Ctrl+C stops everything
npm run demo:reset   # sample data back to the start, dated from today, while the demo runs
```

The demo reads uploaded quotes with `AI_MODEL` and `AI_API_KEY` from `backend/.env`. To try the screens without
a key, `npm run demo -- --sample-ai` uses simple stand-ins: one reads plain price lists, the other
answers with the first passage it finds, and suggests something when a question has the word task, message or
choose. Uploaded files go to a temporary folder.

`DEMO_WEB_PORT` and `DEMO_API_PORT` change the ports. `DEMO_DATABASE_URL` names another server, for
example Postgres on port 5433 (see [Postgres version](../docs/setup.md#postgres-version)):

```sh
DEMO_DATABASE_URL=postgresql://localhost:5433/event_planner_demo npm run demo
```

Give `npm run demo:reset` the same variables as the demo it resets.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

On Windows, if every unit test fails with "failed to find the current suite", the terminal is in `c:\...`
with a small letter. Go to the same folder with a capital `C:\` and run them again.

`npm run test:e2e` builds the app, starts it with the demo's API and database, and drives it in the
installed Google Chrome at 1440 and 390 pixels wide. It needs what the demo needs and takes the same
`DEMO_` variables. If a demo already answers on the web port, the tests use it as it is and add their
accounts to its database. The tests:

- go from a new account to a finished event, with an import, a price and a one-page client quote
- upload a vendor quote, correct and confirm it, compare it and use it in the price, with a stand-in for the AI
- ask about a contract, open the passage, and approve, edit and reject what the assistant suggests
- let a login expire while a price is being typed
- check every screen with [axe](https://github.com/dequelabs/axe-core) and for sideways scroll, and
  save a picture of each in `test-results/screens/`

The build it leaves in `.next/` points at the demo. Run `npm run build` again before `npm start`.

## API types

`src/lib/api-types.ts` is generated from the backend's code. Run this whenever the API changes. It
needs [uv](https://docs.astral.sh/uv/), but no running server or database:

```sh
npm run api-types
```

## Structure

```
src/
  app/          pages and layouts
  components/   shared interface pieces
  features/     one folder per area of the app
  lib/          settings, login, API client, money and dates
  styles/       design tokens and base styles
tests/unit/     Vitest and Testing Library
tests/e2e/      Playwright, in a real browser
public/         font licences
```

The look is defined in `../design/direction.md`. Sofia Sans and Sofia Sans Condensed are used under
the SIL Open Font License, kept in `public/licences/`.
