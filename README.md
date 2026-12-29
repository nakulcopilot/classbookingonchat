# ClassBookingOnChat

Node Express + pg. No Google Sheets.

## Run
```bash
npm install
cp .env.example .env # set DATABASE_URL
npm start
```
Without DATABASE_URL runs in-memory demo fallback.

## Deploy (VPS)
```bash
tar xzf classbooking-app.tar.gz -C /opt/classbooking --strip-components=1
cd /opt/classbooking && npm install --omit=dev
DATABASE_URL=postgres://classbooking:...@localhost:5432/classbooking PORT=3000 node server.js
```
Put behind nginx reverse proxy to 127.0.0.1:3000, systemd/pm2 for persistence.

## Accounts & studio console
- `/signup` — create owner account (email + password, scrypt-hashed) + studio + 14-day trial, then land in the private console.
- `/login` — log in. Session is an httpOnly, SameSite=Lax cookie (Secure on public hosts); only a SHA-256 hash of the session token is stored (`sessions` table / memory map).
- `/app` — private studio console (Overview / Schedule / Students / Bookings / Payments / Messages / ⚙ Settings), scoped to the signed-in user's `studio_id`. Redirects to `/login` when signed out.
- `/` — public marketing site with a clearly labelled **DEMO** console backed by `/api/demo/*` (seeded demo studio only, never customer data).
- Private data APIs (`/api/overview|students|classes|bookings|payments|messages|settings|studios`) require login and always use the session's studio — any `studio_id` in the request is ignored.
- Auth APIs: `POST /api/auth/signup|login|logout`, `GET /api/auth/me`.
- Test: `npm test` (E2E signup → setup → console → settings → logout + 2-studio isolation, in-memory).

## Self-serve setup
Minimal wizard at `/#setup`: studio name, login email/password, WhatsApp number and teacher number only, then a go-live checklist. Country/timezone auto-detected (browser timezone, phone dial code fallback).
- Setup collects login email + password: `POST /api/setup` creates the owner user + studio together and signs them in (or, when already logged in / credentials match an existing account, updates that user's studio). Passwords are never stored in setup data or the browser draft.
- Creates/updates studio + default settings (Mon–Fri 8:00/9:30/17:00/19:00, capacity 6, Plan A/B/C 8/12/20 @ ₹3,000/₹5,000/₹8,000, free demo, reminders, Growth monthly billing) + 14 days of classes + trial subscription in Postgres (in-memory fallback without DATABASE_URL); returns `ref`, `checklist`, `classes_created`, `resume_url`, `app_url`.
- `GET /api/setup/:ref` — resume state. `PATCH /api/setup/:ref` — update fields/checklist (e.g. `{"checklist":{"test_booking":true}}`). Once a studio has an owner account, resume/update require that owner's login.
- Resume link: `/?setup=CB-XXXXXX#setup`. Draft autosaves in browser localStorage (without the password).

Endpoints: /api/health, /api/auth/*, private /api/overview|students|classes|bookings|payments|messages|settings, public demo /api/demo/*, /api/leads, /api/setup, /api/setup/:ref, GET/POST /webhook/whatsapp, POST /webhook/razorpay (stub).

- Timetable, student plans, capacity, demo price, cancellation/carryforward, reminders, WhatsApp/teacher numbers and billing are edited in the console **⚙ Settings** gear (`GET/PATCH /api/settings`); a timetable edit regenerates the next 14 days of setup classes.
