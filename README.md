# RentX – peer-to-peer rental marketplace

Stack: Node/Express + Neon Postgres + Firebase Auth. Frontend is plain HTML/CSS/JS (no build step).

## Setup (10 minutes)
1. **Firebase**: create a project > Authentication > enable *Email/Password* and *Google*. Add your domain under Authentication > Settings > Authorized domains.
   - Project settings > Your apps > Web: copy config into `public/firebase-config.js`.
   - Project settings > Service accounts > Generate new private key: paste the JSON (one line) into `.env` as `FIREBASE_SERVICE_ACCOUNT`.
2. **Neon**: create a project, copy the connection string into `.env` as `DATABASE_URL`.
3. `cp .env.example .env` and fill it. Put your login email in `ADMIN_EMAILS` to get the Admin page.
4. `npm install && npm run migrate && npm start` then open http://localhost:3000

## Settings you control (.env)
- `ADMIN_EMAILS` who can open #/admin (ID approval, disputes, tickets, takedowns)
- `REQUIRE_VERIFIED` true = renters need admin-approved ID before booking
- `FEE_PERCENT` protection fee charged to renter

## How trust is handled
- Signup needs name, phone, city, ID type, last 4 digits and an ID photo. Admin approves, then the member gets a Verified badge.
- Listings need 2+ photos. Admin can take down fakes. Owners can mark items unavailable.
- Escrow: renter pays rent + fee + deposit, held by the platform. A private 6-digit code is shown only to the renter. The owner is paid only when they enter it (i.e. renter confirmed receiving the item).
- Owner no-show: renter can claim a full refund 24h after start date. Owner trust score drops.
- Deposit returns when owner confirms the item came back OK. Damage or fraud: "Report a problem" freezes funds and admin decides refund or payout.
- Reviews and trust score on every profile. Phone numbers appear only after a booking is paid.

## IMPORTANT before going live
- **Payments are recorded in a ledger table but no real money moves.** Integrate Razorpay/Stripe in `POST /api/bookings` (charge) and in handover/refund/dispute handlers (payouts/refunds). Use a gateway with marketplace/escrow support (e.g. Razorpay Route) to stay compliant.
- Photos are compressed and stored in Postgres for simplicity. For scale, move to Firebase Storage/Cloudinary/S3 and store URLs.
- ID photos are sensitive: move them to private storage, add Terms/Privacy pages and follow data-protection law.
- Add rate limiting (express-rate-limit) and HTTPS in production. Chat uses 4s polling; swap for websockets if needed.
