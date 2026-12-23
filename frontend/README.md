# Event Planner web app

Next.js app for planners. It talks to the API in `../backend` and signs in with Supabase.

## Run

You need Node.js 22 or newer, the API running, and a Supabase project.

```sh
npm install
cp .env.example .env.local
npm run dev
```

Fill in `.env.local` before starting. If a setting is missing, the page names it.

In the Supabase dashboard, under Authentication, URL Configuration, add this app's address followed
by `/**` to the redirect URLs, for example `http://localhost:3000/**`. Links in sign-up and password
emails open `/setup` and `/new-password`.

## Demo

Runs the whole app with sample data and a fake login, so no Supabase account is needed. It needs
uv, a local Postgres server with `psql`, and creates the database `event_planner_demo`:

```sh
npm run demo         # http://localhost:3100, prints the sign-ins; Ctrl+C stops everything
npm run demo:reset   # sample data back to the start, dated from today, while the demo runs
```

`DEMO_WEB_PORT`, `DEMO_API_PORT` and `DEMO_AUTH_PORT` change the ports. The fake login in
`tests/fake-auth/` listens on this machine only and refuses to start with production settings.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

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
public/         font licences
```

The look is defined in `../design/direction.md`. Sofia Sans and Sofia Sans Condensed are used under
the SIL Open Font License, kept in `public/licences/`.
