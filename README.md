# SupTrack

Personal PWA: supplements, reminders, fitness/workouts, networking. Plain HTML/JS + Supabase backend (no build step).

## Sign-in
No login screen in normal use. Data is protected by Supabase Row Level Security (`enable_rls.sql`); the app signs in silently (see header of `auth.js`):
1. saved browser session, 2. git-ignored `local-config.js` (PC only; copy `local-config.example.js`), 3. one-time `#pair=` link per device, 4. fallback sign-in screen (`auth-login.js`).

Never commit credentials: this repo is public. The previous always-on-login version lives on branch `backup/login-version`.

## Run locally
`npx serve -l 5500 .`
