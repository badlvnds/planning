# Planner

A personal 2027 planner: today, calendar and goals. It installs on an iPhone from Safari and works both ways with Google Calendar.

- `web/`: the app, published by GitHub Pages at https://badlvnds.github.io/planning/
- `web/app.js`: sign-in, saved items and the calendar connection
- `supabase/sql/planner.sql`: two tables. Each person sees only their own rows
- `supabase/functions/gcal/`: talks to Google Calendar and keeps the Google keys away from the browser
- `.github/workflows/deploy.yml`: on every push, updates the tables, the function and the site

It has a Supabase project and accounts of its own. `keepalive.yml` sends it one small request a day, because free projects pause when unused.

Repository secrets: `SUPABASE_ACCESS_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Never put them in a file here.
