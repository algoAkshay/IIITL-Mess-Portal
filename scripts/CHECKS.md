# Manual Verification Checklist (Items 1, 3, 4, 5)

Replace `<BASE_URL>` (e.g. `http://localhost:4000`) and `<COOKIE>` (authenticated session cookie `connect.sid=...`) before running commands.

---

## Item 1: Scanner Authorization (`requireScanner`)

1. **Unauthenticated request -> `401`**
   ```bash
   curl -i -X POST "<BASE_URL>/api/user/checkCoupon" \
     -H "Content-Type: application/json" \
     -d '{"email":"student@iiitl.ac.in","secret":"0123456789abcdef0123456789abcdef","type":"breakfast"}'
   ```
   Expected: `HTTP/1.1 401 Unauthorized`

2. **Authenticated regular student (not in `ADMIN` or `SCANNERS`) -> `403`**
   Sign in as a regular student in browser, copy `connect.sid` cookie into `<STUDENT_COOKIE>`:
   ```bash
   curl -i -X POST "<BASE_URL>/api/user/checkCoupon" \
     -H "Cookie: <STUDENT_COOKIE>" \
     -H "Content-Type: application/json" \
     -d '{"email":"student@iiitl.ac.in","secret":"0123456789abcdef0123456789abcdef","type":"breakfast"}'
   ```
   Expected: `HTTP/1.1 403 Forbidden`

3. **Authenticated scanner (`SCANNERS` email, case-insensitive) or `ADMIN` -> `200`**
   Sign in as an email listed in `SCANNERS` (or `ADMIN`) into `<SCANNER_COOKIE>` and run the same `POST`:
   Expected: `HTTP/1.1 200 OK` with `true` (valid unused coupon) or `false` (invalid/used coupon).

---

## Item 3: Session Secret Enforcement & CORS Allowlist

1. **Production startup without `SESSION_SECRET` -> process exits non-zero**
   ```bash
   NODE_ENV=production SESSION_SECRET="" node index.js
   ```
   Expected: logs `FATAL: SESSION_SECRET environment variable must be set in production.` and exits with status `1`.

2. **Disallowed `Origin` header -> no `Access-Control-Allow-Origin` returned**
   ```bash
   curl -i -H "Origin: https://evil.example" "<BASE_URL>/api/data/menu"
   ```
   Expected: `HTTP/1.1 200 OK` without `Access-Control-Allow-Origin` header.

3. **Allowed `Origin` from `FRONTEND` -> CORS headers returned with credentials**
   ```bash
   curl -i -H "Origin: http://localhost:3000" "<BASE_URL>/api/data/menu"
   ```
   Expected: `Access-Control-Allow-Origin: http://localhost:3000` and `Access-Control-Allow-Credentials: true`.

4. **Same-origin / non-browser request (no `Origin`) -> works**
   ```bash
   curl -i "<BASE_URL>/api/data/menu"
   ```
   Expected: `HTTP/1.1 200 OK`.

---

## Item 4: Cryptographic QR Secrets, `POST /resetSecret`, and Rate Limits

1. **Lazy upgrade of legacy `<32`-char secret on `/api/user/data` -> `200`**
   - Seed a test user with a 4-char `secret` in `MONGO_URI_TEST`, then visit `/qr-code` or call:
     ```bash
     curl -i -H "Cookie: <STUDENT_COOKIE>" "<BASE_URL>/api/user/data"
     ```
   - Expected: `HTTP/1.1 200 OK` with a 32-character hex `secret` (`[0-9a-f]{32}`).

2. **`GET /api/user/resetSecret` rejected; `POST /api/user/resetSecret` returns NEW secret -> `200`**
   ```bash
   curl -i -H "Cookie: <STUDENT_COOKIE>" "<BASE_URL>/api/user/resetSecret"
   ```
   Expected: `404` (falls through to SPA HTML or non-JSON) rather than rotating secret.
   ```bash
   curl -i -X POST -H "Cookie: <STUDENT_COOKIE>" "<BASE_URL>/api/user/resetSecret"
   ```
   Expected: `HTTP/1.1 200 OK` with a NEW 32-char `secret`; calling `GET /api/user/data` returns the exact same new secret; browser `/qr-code` "Create New" button renders a scannable QR code that passes `/scan-qr`.

3. **Rate limits -> `429`**
   - Run 6 `POST /api/user/resetSecret` requests within 60 seconds: requests 1–5 succeed (`200`), request 6 returns `429 Too Many Requests`.
   - Run 21 `POST /api/user/createOrder` (or `checkOrder`) requests within 60 seconds: request 21 returns `429 Too Many Requests`.
   - Run 61 `POST /api/user/checkCoupon` requests within 60 seconds: request 61 returns `429 Too Many Requests`.

---

## Item 5: Payment Replay Prevention & Order Ownership (Razorpay Test Mode)

1. **Invalid `selected` payload on `createOrder` -> `400`**
   ```bash
   curl -i -X POST "<BASE_URL>/api/user/createOrder" \
     -H "Cookie: <STUDENT_COOKIE>" \
     -H "Content-Type: application/json" \
     -d '{"selected":{"funday":{"breakfast":true}}}'
   ```
   Expected: `HTTP/1.1 400 Bad Request` (`Invalid meal selection`).

2. **Valid Razorpay test-mode purchase in browser -> `200`**
   - Open `<BASE_URL>/buy-coupons`, select meals, click **Continue with Payment**, complete Razorpay Checkout using Razorpay test credentials (`PAY_ID=rzp_test_...`).
   - Expected: `/api/user/checkOrder` returns `200 true` and UI shows `"Coupons bought!"`.

3. **Invalid signature on `checkOrder` -> `400`**
   ```bash
   curl -i -X POST "<BASE_URL>/api/user/checkOrder" \
     -H "Cookie: <STUDENT_COOKIE>" \
     -H "Content-Type: application/json" \
     -d '{"razorpay_order_id":"order_test123","razorpay_payment_id":"pay_test123","razorpay_signature":"bad_sig"}'
   ```
   Expected: `HTTP/1.1 400 Bad Request` (`Invalid payment signature`).

4. **Replay a previously verified Razorpay payload (same user or second user `<USER2_COOKIE>`) -> `409`**
   ```bash
   curl -i -X POST "<BASE_URL>/api/user/checkOrder" \
     -H "Cookie: <USER2_COOKIE>" \
     -H "Content-Type: application/json" \
     -d '{"razorpay_order_id":"<REAL_TEST_ORDER_ID>","razorpay_payment_id":"<REAL_TEST_PAY_ID>","razorpay_signature":"<REAL_TEST_SIG>"}'
   ```
   Expected: `HTTP/1.1 409 Conflict` (`order already used or not yours`).


---

## Item 12: Razorpay Webhook Setup & Verification (Test Mode)

1. **Configure in Razorpay Dashboard**
   - Switch Razorpay Dashboard to **Test Mode**.
   - Go to **Account & Settings → Webhooks → + Add New Webhook**.
   - **Webhook URL:** `https://<domain>/api/webhooks/razorpay`
   - **Secret:** set a strong random secret and configure the exact same value in `RAZORPAY_WEBHOOK_SECRET` on the server.
   - **Active Events:** enable `payment.captured` and `order.paid`.

2. **Verify Dropped-Tab Fulfillment**
   - In the browser, open `<BASE_URL>/buy-coupons`, click **Continue with Payment**, and complete payment in Razorpay Test Mode, then immediately close the browser tab before `/api/user/checkOrder` runs.
   - Check Razorpay Dashboard **Webhook Logs**: delivery for `payment.captured` / `order.paid` should show `HTTP 200` (`{ "received": true, "ok": true, "alreadyFulfilled": false }`).
   - Re-open `<BASE_URL>/purchase-history` — next-week coupons are credited.
   - Click **Resend** in Razorpay Dashboard Webhook Logs for the same event: response is `HTTP 200` with `{ "received": true, "ok": true, "alreadyFulfilled": true }`, and coupons remain credited once.

3. **Verify Signature Rejection**
   ```bash
   curl -i -X POST "https://<domain>/api/webhooks/razorpay" \
     -H "Content-Type: application/json" \
     -H "X-Razorpay-Signature: invalid_sig" \
     -d '{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_test","order_id":"order_test"}}}}'
   ```
   Expected: `HTTP/1.1 400 Bad Request`.
