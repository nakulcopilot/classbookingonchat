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

Endpoints: /api/health /api/overview /api/students /api/classes /api/bookings /api/payments /api/messages /api/settings /api/leads, GET/POST /webhook/whatsapp, POST /webhook/razorpay (stub).
