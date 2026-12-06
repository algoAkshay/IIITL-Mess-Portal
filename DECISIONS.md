# Engineering Decisions (Phases 1–4)

## 1) Scanner Authorization (`requireScanner`)
- **Problem:** `POST /api/user/checkCoupon` only checked `req.isAuthenticated()`, so any signed-in student could invoke coupon redemption directly.
- **Fix:** Added `middleware/requireScanner.js` allowing only `ADMIN` or emails in `SCANNERS` (trimmed, case-insensitive; `401` unauthenticated, `403` otherwise).
- **Why this approach:** Keeps existing route URL `/api/user/checkCoupon` intact while separating scanner permission from general student routes.
- **Alternative considered:** Adding a `role` field to `User` in MongoDB; rejected to avoid schema migration and admin user-management UI changes.
- **Trade-off / limitation:** Scanner membership is static per env config and requires process restart to update; `MenuBar` still hides `/scan-qr` for non-admin scanners.
- **Proof:** Local HTTP probe returned `401` unauthenticated; authenticated student `403` and scanner `200` require live Google OAuth (see `scripts/CHECKS.md`).

## 2) Input Validation & NoSQL Injection (`sanitizeFilter`)
- **Problem:** `checkCoupon` passed `req.body` into `findOne({ email, secret })` (allowing `{ $ne: "" }` bypass), and `createOrder` accepted arbitrary keys in `selected`.
- **Fix:** Enabled `mongoose.set('sanitizeFilter', true)` at startup (wrapping internal `$ne`/`$nin` filters with `trusted()`), validated strings/enums on `checkCoupon`, and whitelisted `selected` to 7 weekdays x 3 boolean meals.
- **Why this approach:** Combining schema/type validation with `sanitizeFilter` stops query-operator objects even if a future query forgets a check.
- **Alternative considered:** Using `express-mongo-sanitize`; rejected to avoid adding extra middleware dependencies and mutating fields silently.
- **Trade-off / limitation:** Any future Mongoose query using `$ne`/`$nin`/`$lt` internally must wrap the operator in `mongoose.trusted()`.
- **Proof:** `scripts/injection-check.js` passed (`result=false, couponStillUnused=true`).

## 3) Production Session Secret & CORS Allowlist
- **Problem:** `express-session` fell back to `'IIITL MESS PORTAL'`, and `cors({ origin: true, credentials: true })` reflected any `Origin` header.
- **Fix:** Exits with status `1` when `NODE_ENV === 'production'` and `SESSION_SECRET` is empty; warns with a random secret in dev; restricts CORS `origin` to `process.env.FRONTEND` allowlist while allowing no-`Origin` requests.
- **Why this approach:** Fails fast on misconfigured production deploys and blocks cross-origin reads without breaking same-origin or `curl` requests (`callback(null, false)` avoids 500s).
- **Alternative considered:** Throwing an error inside the CORS callback; rejected because same-origin `POST` requests include an `Origin` header and would fail with 500 if `FRONTEND` only lists dev ports.
- **Trade-off / limitation:** Dev restarts with unset `SESSION_SECRET` invalidate active dev sessions; CORS allows origins listed in `FRONTEND`.
- **Proof:** Local test startup with `NODE_ENV=production` and blank `SESSION_SECRET` exited `1`; `GET /api/data/menu` returned `ACAO: null` for `https://evil.example` and `http://localhost:3000` for allowed origin.

## 4) Cryptographic QR Secrets, `POST /resetSecret`, & Rate Limits
- **Problem:** QR secrets were 4-char `Math.random()` strings, `resetSecret` ran over `GET` and returned the old secret (`new: false`), and endpoints had no rate limiting.
- **Fix:** Switched to 32-char hex `crypto.randomBytes(16)`, lazy-upgraded `<32`-char secrets on `/api/user/data`, moved rotation to `POST /api/user/resetSecret` (`{ new: true }`), updated `ScanQR` split offset to 32, and added `express-rate-limit` (60/5/20 per min).
- **Why this approach:** Lazy upgrade avoids a risky one-shot migration across existing buyers, and `POST` stops `SameSite=Lax` GET CSRF.
- **Alternative considered:** Redis-backed rate-limit store or signed JWT QR codes; rejected to avoid external infrastructure and keep the static QR UX unchanged.
- **Trade-off / limitation:** In-memory rate limits reset on restart and are per-instance; rotating a QR secret still relies on keeping the static 32-char code private until reset.
- **Proof:** `frontend` build compiled with updated `QRCode` (`POST`) and `ScanQR` (32-char slice); live HTTP `429` threshold steps are documented in `scripts/CHECKS.md`.

## 5) Order Ownership & Payment Replay Prevention
- **Problem:** `Order` lacked `email`, `paymentId`, and `consumed`, allowing one valid Razorpay payment signature to be replayed by another student account.
- **Fix:** Stored `email` on `Order` in `createOrder`, added atomic `Order.claimOrder(orderid, email, paymentId)`, returned `400` on invalid signature (handled in `Buy` UI), and returned `409` on unowned/already-claimed orders.
- **Why this approach:** Binding `orderid + email + consumed: false` in one `findOneAndUpdate` ensures single consumption without needing multi-document transactions.
- **Alternative considered:** Deleting `Order` after verification; rejected because deletion removes the audit trail and breaks idempotency with webhooks.
- **Trade-off / limitation:** Requires `Order` creation before verification; `paymentId` uniqueness is enforced by MongoDB sparse unique index on non-null values.
- **Proof:** `scripts/race-claim.js` passed (`claimed=1, rejected=9, wrongUserNull=true`).

## 6) Same-Origin Frontend `APIROOT`
- **Problem:** `frontend/public/index.html` hardcoded `https://iiitl-mess-portal-production.up.railway.app/` for all non-localhost hosts.
- **Fix:** Changed `window.APIROOT` to use `http://localhost:4000/` only when `hostname === "localhost" && port === "3000"`, and `"/"` otherwise.
- **Why this approach:** Makes the Express-served React build portable across Render, Railway, or custom domains without rebuilding per domain.
- **Alternative considered:** Injecting `REACT_APP_API_URL` at build time; rejected because same-origin relative paths avoid cross-site cookie issues entirely.
- **Trade-off / limitation:** Separate-host frontend/backend deployments are not supported without setting an external proxy or reverse-proxy path.
- **Proof:** `npm run build` succeeded; `GET /` on local test server returned `200` with updated `APIROOT` script.

## 7) Atomic Coupon Redemption
- **Problem:** `CouponVerifier.checkCoupon` read `buyer.this[day][type]` and wrote `false` in two separate queries, and `synchronizeCouponWeeks` unconditionally overwrote `this`.
- **Fix:** Skipped writes in `synchronizeCouponWeeks` when week keys/bought flag have not changed (using conditional filter on write), then redeemed via one `findOneAndUpdate` requiring `[fieldPath]: true`.
- **Why this approach:** Single-document atomic transition prevents double redemption under concurrent scans without needing a MongoDB replica-set transaction.
- **Alternative considered:** Pessimistic distributed lock or transactions; rejected because standalone MongoDB instances do not support transactions.
- **Trade-off / limitation:** Does not create a separate per-redemption history collection; relies on `Buyer.this` boolean flags.
- **Proof:** `scripts/race-redeem.js` passed (`total=10, success=1, failed=9`).

## 8) Server-Side IST Redemption Day
- **Problem:** `ScanQR` sent browser-local weekday as `day`, and `checkCoupon` trusted `req.body.day`, allowing off-day or wrong-timezone redemptions.
- **Fix:** Added `getCurrentISTWeekday()` in `services/couponWeek.js` (`Asia/Kolkata`), stopped sending `day` from `ScanQR`, and ignored any client-supplied `day` on the server.
- **Why this approach:** Reuses the existing `Asia/Kolkata` timezone logic already used by `couponWeek.js` and keeps scanner clocks untrusted.
- **Alternative considered:** Also enforcing breakfast/lunch/dinner time windows; not done as meal time strings (`"8:00 AM"`) are unstructured and excluded from scope.
- **Trade-off / limitation:** Coupons can still be scanned at any hour within the correct IST calendar day.
- **Proof:** `scripts/race-redeem.js` verified redemption using server-computed IST weekday (`sunday IST`).

## 9) Unique Indexes & Pre-Deployment Duplicate Check
- **Problem:** `Buyer.email`, `User.googleId`, and `Order.paymentId` lacked unique indexes, permitting duplicate buyer records on concurrent upserts.
- **Fix:** Wrote `scripts/find-duplicates.js`, documented pre-deploy real-DB execution in `README.md`, and added `Buyer.email` unique, `User.googleId` sparse unique, `Order.paymentId` sparse unique, and `Order` `{ orderid: 1, email: 1 }` indexes.
- **Why this approach:** Enforces uniqueness in MongoDB rather than app-level check-then-insert, while preventing deploy breakage via an explicit duplicate audit script.
- **Alternative considered:** Automatic duplicate deletion during startup; rejected per safety rules to avoid silent data loss.
- **Trade-off / limitation:** Unique index creation on production will fail if duplicates exist until the owner cleans them up first.
- **Proof:** `scripts/find-duplicates.js` ran on `MONGO_URI_TEST` (`0` duplicates) and `syncIndexes()` built `email_1`, `googleId_1`, `paymentId_1`, `orderid_1_email_1`.

## 10) Phase 1–2 Proof Scripts & Checklist
- **Problem:** Repository had no automated tests or concurrency/security verification scripts.
- **Fix:** Added `MONGO_URI_TEST`-guarded scripts (`race-redeem.js`, `race-claim.js`, `injection-check.js`) and manual HTTP/browser verification steps in `scripts/CHECKS.md`.
- **Why this approach:** Tests actual Mongoose models and atomic operations against MongoDB directly without adding a test-runner framework dependency.
- **Alternative considered:** Jest + `mongodb-memory-server`; rejected per no-new-dependency constraint.
- **Trade-off / limitation:** Requires a reachable `MONGO_URI_TEST` distinct from `MONGO_URI`; manual `CHECKS.md` covers OAuth/Razorpay UI steps.
- **Proof:** All three Phase 1–2 scripts passed on `MONGO_URI_TEST` before and after Phase 4 changes.

## 11) Shared Idempotent `fulfillOrder`
- **Problem:** `checkOrder` released the order claim if `Buyer.saveOrder` failed and had no shared fulfillment path for a webhook.
- **Fix:** Extracted `fulfillOrder({ orderid, paymentId, source })` in `services/orderFulfillment.js`; keeps `consumed: true` on post-claim errors, sets `order.fulfillmentError`, logs `{ orderid, paymentId, email, source }`, and maps `checkOrder` to `200`/`404`/`409`.
- **Why this approach:** Never releasing a paid claim prevents a failed order from being replayed while leaving an explicit `fulfillmentError` flag for manual reconciliation.
- **Alternative considered:** Auto-releasing claim on `saveOrder` failure or triggering Razorpay auto-refunds; rejected to avoid replay windows and external refund race conditions.
- **Trade-off / limitation:** If `saveOrder` fails after payment (e.g., `already_bought`), manual refund/resolution is required.
- **Proof:** `scripts/webhook-check.js` passed concurrent checkout + webhook fulfillment (`concurrentFresh=1, concurrentAlreadyFulfilled=1`).

## 12) Signature-Verified Razorpay Webhook
- **Problem:** Students who closed the browser tab after Razorpay payment never hit `checkOrder` and never received coupons.
- **Fix:** Mounted `POST /api/webhooks/razorpay` before `express.json`, `cors`, and session middleware using `express.raw({ type: 'application/json' })`, verified `X-Razorpay-Signature` with `RAZORPAY_WEBHOOK_SECRET`, fulfilled `payment.captured`/`order.paid`, returned `200` on valid replays/ignored events, and rate-limited at `120/min`.
- **Why this approach:** Mounting before `express.json` preserves exact raw payload bytes required by Razorpay's HMAC verification.
- **Alternative considered:** Polling Razorpay Orders API on a timer; rejected because webhooks deliver immediate fulfillment without extra API polling quotas.
- **Trade-off / limitation:** Requires `RAZORPAY_WEBHOOK_SECRET` configured in Razorpay Dashboard and server env (`500` if unset).
- **Proof:** `scripts/webhook-check.js` passed (`badSig=400`, `first=200`, 3 replays `200` with `alreadyFulfilled=true`).

## 13) Atomic Job Lease with Expiry (`ReminderLog`)
- **Problem:** `ReminderLog.createIfNotExists` used non-atomic `findOne` + `create`, stayed stuck in `"running"` on crash, and `force: true` bypassed locking completely.
- **Fix:** Added `leaseUntil` and atomic `acquireLease(key, leaseMs, { force })` via `findOneAndUpdate(..., { upsert: true })` (default `JOB_LEASE_MS` 15 min); wired scheduled and admin routes (`409` if locked) to acquire the lease.
- **Why this approach:** Single-document atomic lease recovers automatically after `leaseUntil` expires and stops concurrent scheduled + manual runs across replicas.
- **Alternative considered:** External distributed lock (Redis/Redlock); rejected to avoid new dependencies and extra services.
- **Trade-off / limitation:** If a job takes longer than `JOB_LEASE_MS`, another worker could reclaim the lease mid-run.
- **Proof:** `scripts/lease-check.js` passed (`parallelAcquired=1/2, expiredReclaimed=true, sentNoForce=false, sentWithForce=true`).

## 14) Week-Boundary Cutoff & Expired-Week Guard
- **Problem:** Orders created just before Sunday midnight IST and paid after Monday `00:00 IST` failed `checkOrder` without marking the order state clearly.
- **Fix:** Rejected `createOrder` with `409` within `ORDER_CUTOFF_MINUTES` (default 15) of Monday `00:00 IST`, marked post-cutoff expired payments with `fulfillmentError = "expired_week"` without crediting, and threaded optional `now` into time helpers.
- **Why this approach:** Gives a 15-minute buffer before rollover so in-flight Razorpay checkouts finish within the same coupon week, without risky auto-week-switching.
- **Alternative considered:** Automatically crediting `this` week for late payments; rejected because students selected next-week menus/prices and might already hold current-week coupons.
- **Trade-off / limitation:** Any payment completed >15 minutes after order creation across the boundary still requires manual refund via `fulfillmentError: "expired_week"`.
- **Proof:** `scripts/cutoff-check.js` passed (`insideStatus=409, outsideStatus=200, expiredFulfill=false:expired_week`).

## 15) Safe Validated Menu & Time Upserts
- **Problem:** `Menu.setMenus` and `Time.setTimes` called `deleteMany({})` before `insertMany`, wiping all prices/menus on invalid payloads (like `NaN` from empty inputs).
- **Fix:** Added full payload validation (all 3 meals / 7 days, finite `cost >= 0`, non-empty strings -> `400` with zero writes) and replaced `deleteMany + insertMany` with `bulkWrite` upserts keyed by `meal` / `day`.
- **Why this approach:** Validates upfront and updates in place without deleting rows or needing multi-document transactions.
- **Alternative considered:** Wrapping `deleteMany + insertMany` in a MongoDB transaction; rejected because standalone MongoDB lacks replica-set transactions.
- **Trade-off / limitation:** Existing extra documents outside the canonical 3 meals / 7 days (if any existed previously) are not deleted automatically.
- **Proof:** `scripts/settimes-check.js` passed (`invalidStatus=400 (dataUnchanged=true), validStatus=200 (updated=true)`).

## 16) Baseline Admin Benchmark
- **Problem:** Needed reproducible baseline latency, heap, DB call counts, and output hashes before optimizing Phase 4 paths.
- **Fix:** Added `scripts/bench-admin.js` seeding 5,000 `Buyer`s and 5,000 `DishRating`s with a fixed PRNG and recorded baseline metrics in `loadtest-mess/baseline.md`.
- **Why this approach:** Invokes existing route handlers and `Buyer.rolloverWeek()` directly with `monitorCommands: true` so DB roundtrips and outputs are measured identically before and after.
- **Alternative considered:** Load testing via HTTP; rejected to isolate DB/Node query overhead from Express/session boilerplate and avoid adding load-test tools.
- **Trade-off / limitation:** Measured against local Docker `mongo:7` on one machine; real Atlas network latency amplifies `rolloverWeek` N+1 roundtrips much further.
- **Proof:** `node --expose-gc scripts/bench-admin.js --baseline` completed 5 runs/op (`meals` 2259.81 ms / 149.96 MB / 2 calls; `rollover` 47009.52 ms / 188.23 MB / 12502 calls; `dishRatings` 167.93 ms / 14.92 MB / 2 calls).

## 17) Meal Counts via MongoDB Aggregation
- **Problem:** `POST /api/admin/meals` loaded all `Buyer` documents into Node memory via `Buyer.allBuyers()` (`2259.81 ms`, `149.96 MB` peak heap on 5,000 buyers).
- **Fix:** Added `Buyer.countMealsForWeek(week)` using one `$match` (current/next week start) + `$group`/`$sum` aggregation and returned the identical 7-day response array.
- **Why this approach:** Aggregates 21 boolean counters inside MongoDB, transferring ~1 KB instead of 5,000 full buyer documents.
- **Alternative considered:** Adding `.lean()` and keeping JS counting; rejected because JS counting still transfers every document over the wire.
- **Trade-off / limitation:** Only counts buyers whose `thisWeekStart`/`nextWeekStart` matches the active week; un-rolled-over stale docs are excluded until rollover runs.
- **Proof:** `bench-admin.js --after` matched baseline output exactly (`79.04 ms`, `0.52 MB` peak heap, `1` DB call).

## 18) Streaming Rollover with Cursor & Batched `bulkWrite`
- **Problem:** `Buyer.rolloverWeek()` loaded all buyers and ran per-buyer `synchronizeCouponWeeks` sequentially (`47009.52 ms`, `12,502` DB calls, `188.23 MB` peak heap on 5,000 buyers).
- **Fix:** Shared `computeSynchronizedBuyerState`, streamed minimal projected fields via `.lean().cursor({ batchSize: 500 })`, and flushed conditional `updateOne` ops via `bulkWrite` in batches of 500 under the Item-13 lease.
- **Why this approach:** Preserves exact per-buyer rollover semantics and conditional guards while bounding memory and cutting roundtrips by ~781x.
- **Alternative considered:** Rewriting all rollover branches as `updateMany` pipelines; rejected as complex and fragile across legacy week-key edge cases.
- **Trade-off / limitation:** Still iterates all buyer documents once per week via cursor; batches of 500 assume a single batch fits within MongoDB's 16 MB BSON command limit.
- **Proof:** `bench-admin.js --after` matched baseline post-rollover SHA-256 exactly (`2660.58 ms`, `30.14 MB` peak heap, `16` DB calls).

## 19) Dish Ratings Summary via MongoDB Aggregation
- **Problem:** `GET /api/admin/dishRatings` loaded all Mongoose rating documents and computed breakfast/lunch/dinner averages in JS.
- **Fix:** Added `DishRating.getRatingSummaryForDate(date)` using `$match` + `$group` aggregation, added `.lean()` to `getRatingsForDate(date)`, and ran both via `Promise.all` without changing `{ date, summary, ratings }`.
- **Why this approach:** Moves summary computation to MongoDB and drops Mongoose document hydration overhead while keeping the unpaginated UI table contract intact.
- **Alternative considered:** Paginating `ratings`; rejected per no-response-shape-change constraint.
- **Trade-off / limitation:** Because all `ratings` rows are still returned in one response, peak heap rose slightly (`14.92 MB` -> `18.84 MB` max across 5 runs) and DB calls went from `2` to `3` (`aggregate` + `find` + `getMore`), while median latency dropped (`167.93 ms` -> `105.21 ms`).
- **Proof:** `bench-admin.js --after` matched baseline `dishRatings` summary and all 5,000 rows exactly (`105.21 ms`, `18.84 MB` peak heap, `3` DB calls).

## 20) After Benchmark & Verification
- **Problem:** Needed verified before/after proof that Phase 4 optimizations improved scale without altering outputs.
- **Fix:** Re-ran `scripts/bench-admin.js --after` with the identical fixed seed and saved comparisons and equality assertions in `loadtest-mess/after.md`.
- **Why this approach:** Automated `deepStrictEqual` and SHA-256 assertions eliminate manual comparison errors across 5,000 records.
- **Alternative considered:** Spot-checking a few rows manually; rejected as insufficient to guarantee rollover parity across all 4 buyer buckets.
- **Trade-off / limitation:** Benchmarks reflect warm local Docker `mongo:7` with 5,000 documents; production latency scales with network RTT and collection size.
- **Proof:** `node --expose-gc scripts/bench-admin.js --after` exited `0` with all 3 output equality assertions passing.
