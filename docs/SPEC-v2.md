# Bakery Truck App — Finalized Spec v2 (3 Dec 2026)

Read this **together with the original build prompt**. Where they differ, **this file wins**.
Reference prototype: the "Bakery Trucks Prototype" artifact (same rules, running in the browser). Business rules: `lib/calc.ts` + `lib/calc.test.ts`.

## 0. Tech stack (final — replaces section 10 of the original prompt)

| Layer | Choice |
|---|---|
| Hosting | **Vercel**. All keys live in Vercel → Project → Settings → Environment Variables (never in the repo). |
| Frontend | **Next.js 16 (App Router) + React + TypeScript + Tailwind CSS**, mobile-first (design at 360–414px wide, then scale up). |
| Backend | **Inside Next.js**: Server Actions for writes, Route Handlers for PDF export. No separate server. |
| Database | **Supabase**: Postgres, Auth (login), Storage (files) and name search. |
| Live updates | Supabase Realtime on `trips` and `deliveries` for the admin dashboard. |

**Not used** (from the original prompt): Prisma, Auth.js/Clerk, Neon.

### 0.1 Environment variables (Vercel)

| Name | Value | Visible to browser? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project>.supabase.co` | yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` (new name for the old *anon* key) | yes, safe: Row Level Security still applies |
| `SUPABASE_SECRET_KEY` | `sb_secret_…` (new name for the old *service_role* key) | **NO**: server code only; it bypasses Row Level Security |
| `PIN_PEPPER` | random string of 32+ characters | **NO** |

Use the new publishable / secret keys, not the legacy anon / service_role keys; Supabase is retiring the legacy keys.
Never prefix a secret with `NEXT_PUBLIC_`. Set the same variables in a local `.env.local` (git-ignored) for development.

### 0.2 Database approach

- **Schema as SQL migrations** in `supabase/migrations/*.sql` (Supabase CLI). Generate TypeScript types with `supabase gen types typescript`. Use `@supabase/supabase-js` + `@supabase/ssr`. No ORM, so there's only one source of truth for the schema.
- Table and column names in **snake_case** (`trip_load`, `price_snapshot`). The model in section 4 maps 1:1.
- **Multi-row writes go through Postgres functions (RPC)** so they're atomic:
  `create_trip`, `edit_trip_load`, `save_delivery` (delivery + items + shop balance), `edit_delivery`, `cancel_delivery`, `send_settlement`, `close_trip`, and admin-only `edit_payment`, `record_shop_payment`.
  Each one checks the caller's role, trip ownership, trip status (`ON_ROUTE` for salesman edits) and live stock, using the same rules as `lib/calc.ts`.
- **Row Level Security on every table.**
  - Admin: everything.
  - Salesman: read their own trips/deliveries for today, the shops on that trip's route, and active items. Salesmen never write tables directly; they write only through the RPC functions above.
- **Money** = `integer` rupees. **Trip date** = a `date` computed in **Asia/Kolkata**. Vercel servers run in UTC, so never use the server's "today" (between midnight and 5:30 am India time it would still be yesterday in UTC).

### 0.3 Login (Supabase Auth)

- **Admin:** email + password (normal Supabase Auth).
- **Salesman: phone + 4-digit PIN.** Supabase passwords must be at least 6 characters, so the PIN can't be the password directly. Instead:
  1. Each salesman gets a Supabase Auth user with a hidden login email `<10-digit-phone>@salesman.invalid`, created by the server with the secret key (`email_confirm: true`, no emails sent).
  2. Their Auth password = `HMAC_SHA256(PIN_PEPPER, phone + ":" + pin)` (hex), computed **only on the server**.
  3. The login form posts phone + PIN to a Server Action, which normalises the phone (last 10 digits), derives the password and calls `signInWithPassword`. The session is stored in cookies by `@supabase/ssr`.
  4. **Lockout:** after 5 wrong PINs, block that phone for 15 minutes (`login_attempts` table). A 4-digit PIN is easy to guess without this.
  5. **Admin resets PIN** → the server updates that user's password with the secret key.
  6. Session lasts the whole working day (long refresh token). Logout is the top-right button.
- `profiles(id = auth.users.id, role ADMIN|SALESMAN, salesman_id)` links an Auth user to their role.

### 0.4 Route protection (Next.js 16)

- Next.js 16 renamed `middleware.ts` to **`proxy.ts`** (exported function `proxy`). Use it to refresh the Supabase session and redirect: not logged in → login; salesman → `/s`; admin → `/admin`.
- **The proxy is not enough on its own.** Every Server Action and RPC must check the user and role again.

### 0.5 Search and files

- **Name search** (Manage lists, shop picker): `ilike '%text%'` on name fields works for both English and Tamil; add a `pg_trgm` GIN index on `shops.name` and `products.name_en` if lists grow large.
- **Storage:** private bucket `reports` for generated PDFs (Phase 2), served via short-lived signed URLs. Bucket `shop-photos` later if needed.

### 0.6 Folder structure

```
app/
  (admin)/admin/…            dashboard, manage, reports
  (salesman)/s/…             home, shop, add-shop, stock, end-of-day
  login/                     admin + salesman login
  manifest.ts                PWA manifest (salesman app installable)
components/
lib/
  calc.ts  calc.test.ts      business rules (already written, tests pass)
  supabase/client.ts         browser client (publishable key)
  supabase/server.ts         server client (cookies) + admin client (secret key, server only)
  i18n/ta.ts en.ts           salesman strings (Tamil default)
supabase/
  migrations/                SQL: tables, RLS policies, RPC functions, seed
proxy.ts
```

## 1. Changes from the original prompt

| Topic | Original | Final |
|---|---|---|
| Routes | not in model | **New master: Route**, with shops mapped to it. Each shop belongs to one route. No route ordering (yet). |
| Create Trip | truck, driver, salesman, items | **truck → route → driver → salesman → opening cash → items**. The route's shops become the trip's shop list. |
| Trips per day | "saving starts a new one" | **Only one trip per truck per day.** A salesman or driver also can't be on two trips the same day. A closed truck stays **Closed** until the next day. **The last trip must be Closed first** (9 Dec): no new trip for a truck or salesman whose trip is not Closed, any date. An open trip does not disappear at midnight: it stays on the truck card (amber "Trip of 8 Dec is not closed") and on the salesman's phone until they send End of day and admin closes it. |
| Salesman login | phone + PIN | **Salesman phone number + 4-digit PIN** (the original rule; the truck + PIN idea was dropped). Match on the last 10 digits, so spaces and +91 are ignored. The app opens that salesman's trip for today. Errors: "Phone number or PIN is wrong" (one message for both, so it doesn't reveal which phones are registered) and "You have no trip today. Please call admin." Salesman phone is required, 10 digits and unique. |
| Home screen | next shop highlighted | **No highlight.** Pending shops in a list, done shops at the bottom (dimmed). **+ Add shop** at the end. |
| Add shop (salesman) | — | Required: name, area. Optional: owner, phone, landmark/address, old balance. Mapped to the trip's route automatically and flagged **New** for admin review. |
| Shop entry | Full / Half / Nothing buttons | **Removed.** Shows the shop's **previous credit balance**, today's bill, total due, money received (cash ₹ + GPay ₹, typed) and balance after. |
| Payment mode | Cash / GPay / Credit | **Cash and GPay, both allowed at one shop** (changed 9 Dec; was "no split"). The salesman types 💵 cash ₹ and 📱 GPay ₹ (either can be empty). Anything unpaid stays on the shop's running balance, and a shop can pay off old dues too. |
| Negative bill | — | Allowed (returns exceed supply). It reduces the shop's balance; the truck never refunds cash. |
| Expired returns | — | Waste for the warehouse, **never added back** to sellable truck stock. |
| Truck stock | end-of-day view | **Live**: loaded − Σ given, updated at every shop. Give is limited to what's on the truck. |
| Leftover stock | — | Goes back to the warehouse every night. Each trip starts fresh. |
| Opening cash | — | Optional amount given for change at the start of a trip. Counted in expected cash. |
| Expenses | single amount | **One or more lines: amount + reason + optional note** (≤ 100 characters). Reasons are a list admin keeps in **Manage → Expense reasons** (English + Tamil name, sort order, switch off; never deleted). Starts with Diesel, Food, Toll, Other (9 Dec). The admin Report shows a table: reason · note · amount, with the total. |
| Correct the load (9 Dec) | — | **Admin only**, from Report → "✎ Edit load / opening cash", until the trip is **Closed**. Fixes typing mistakes in Create Trip: admin sets the correct **total** per item (no separate top-ups) and the opening cash. An item can't go below what was already given at shops (fix the shop entry first). Items already loaded keep their trip price; a newly added item gets today's price. When `SENT`, expected cash and the difference are recomputed. Audit-logged. |
| Late GPay (9 Dec) | — | The salesman records "will pay by GPay later" as ₹0 (credit). If the GPay arrives **before admin closes the trip**, admin opens Report → ✎ on the shop and enters **GPay received later** (payment only; items stay). It lowers the shop balance and counts in the day's GPay, but **never** changes cash or expected cash. A shop entry with late GPay can't be cancelled until it is removed. |
| Shop payments (9 Dec) | — | Money paid **after the trip is closed** (e.g. next-day GPay): Manage → Shops → Edit → **💰 Record payment** (mode, amount, note). Saved as a dated history; the balance goes down at once. No overpaying. Audit-logged. |
| UPI QR (10 Dec) | — | When the salesman types a 📱 GPay amount, the shop screen shows a **UPI QR with that amount** (shop name as note) for the shop to scan. It pays to the UPI ID in `app_settings`, set by admin in **Manage → 📱 UPI for QR** (with a ₹1 test QR). Empty UPI ID = no QR. Salesmen only read it; every change is audit-logged. |
| UPI transaction ID (10 Dec) | — | **GPay at the shop > 0 needs the 12-digit UPI transaction ID** (GPay "UPI transaction ID" / PhonePe "UTR" / Paytm "UPI Ref No."), typed by the salesman after the shop pays. Digits only, exactly 12; **one ID only once across all trips** (`TXN_USED`). Shown under the shop's GPay in the admin Report. Admin's payment correction keeps it; GPay set to 0 removes it. Entries saved before 10 Dec have none. |
| Settlement | salesman submit = settled | Salesman **sends** → status `SENT` (amber "Back – check cash") → admin confirms cash received → `SETTLED` (blue, locked). |
| Shop pricing | — | Same price for all shops. |
| Manage | 5 masters | **7 masters**: Drivers, Salesmen, Trucks, **Routes**, Shops, Items, **Expense reasons**. |

## 2. Formulas (implemented in `lib/calc.ts`)

```
Per shop
  bill        = Σ (give − takeBack) × priceSnapshot        (may be negative)
  paid        = cash + gpay + lateGpay                      (lateGpay: admin, until closed)
  newBalance  = prevBalance + bill − paid
  no overpay  : paid ≤ max(prevBalance + bill, 0)

Per trip
  leftOnTruck = loaded − Σ give                              (live)
  expiredBack = Σ takeBack                                    (waste, not re-sold)
  cash        = Σ cash                                      (only this goes into expected cash)
  gpay        = Σ gpay + Σ lateGpay
  creditAdded = Σ (bill − paid)
  expected    = openingCash + cash
  counted     = Σ denomination × count + coins
  difference  = counted + Σ expenses − expected               (0 tally · <0 short · >0 extra)
```

## 3. Status flow and truck card buttons

| Status (badge) | DB status | Badge | Card buttons |
|---|---|---|---|
| **No trip** | (no trip today) | grey, slow fade | ➕ Create Trip + 📊 Reports |
| **On Road** | `ON_ROUTE` | green, blinking dot | "🚚 Truck on road" label (no Create Trip) + 📊 Reports |
| **Back** | `SENT` | amber, fast blink + glow | **✔ Close trip** only (opens the report → "Cash received – close trip") |
| **Closed** | `SETTLED` | blue, steady | 📊 Reports only (full width). Locked. |

Only forward, one step at a time. All blinking stops when the phone has reduced motion turned on.
Edits after `SENT` are admin-only and go to the audit log.

## 4. Data model (Supabase Postgres, written as snake_case SQL in migrations)

```
Route(id, name, active)
Shop(id, name, area, routeId?, owner?, phone?, landmark?, balance Int, isNew Bool, createdBy?, active)
Trip(id, date, truckId, routeId, driverId, salesmanId, openingCash Int,
     status[ON_ROUTE|SENT|SETTLED], createdBy, createdAt, settledAt?, settledBy?)
     @@unique([truckId, date])  @@unique([salesmanId, date])  @@unique([driverId, date])
TripLoad(id, tripId, productId, takenQty, priceSnapshot)
Delivery(id, tripId, shopId, time, cashReceived, gpayReceived, lateGpay, netBill,
         prevBalance, newBalance)
DeliveryItem(id, deliveryId, productId, givenQty, returnQty, priceSnapshot)
Settlement(id, tripId, denominationsJson, coins, countedCash, expectedCash,
           expensesTotal, difference, submittedAt)
SettlementExpense(id, settlementId, amount, reasonId → ExpenseReason, note?)
ExpenseReason(id, nameEn, nameTa, sortOrder, active)
ShopPayment(id, shopId, paidOn, mode[CASH|GPAY], amount, note?, prevBalance, newBalance)
```
Removed: `NOT_STARTED` / `RETURNED` statuses, the `CREDIT` payment mode, and `Delivery.paymentMode` (9 Dec: cash and GPay amounts instead).
Shop balance changes should be written in the **same transaction** as the Delivery. Undoing the last shop restores `prevBalance`.

## 5. Salesman screens: final layout (3 Dec, after prototype review)

- **Top bar:** truck number only, plus ← Back on inner screens. **No Help button. No language button**, except on the login screen (Tamil is the default).
- **Home:** details block (Salesman, Driver, Route, Date) → stats (Sales, Cash, GPay, Shops done) → 📦 Truck stock → shops to visit → small **🏪 + Add new shop** button → done shops.
- **Done shops:** each row shows ✔ name · bill · mode + amount · balance, and a **✎ Edit** button. There are no separate Edit/Undo buttons.
- **Edit any done shop** while the trip is `ON_ROUTE`. Editing temporarily removes the entry (shop balance goes back to `prevBalance`, stock returns to the truck). Saving puts it back in the same position; going back without saving restores the original. A small **"Cancel this shop entry"** link on the edit screen deletes it, after a confirmation.
- **Truck stock** (and end-of-day step 1) is a **table**: Item · Loaded · Given · Expired · Left, with a total row.

## 5b. Visited / not visited shops

- **Not visited** = active shops on the trip's route with no delivery on this trip. **Visited** = the trip's deliveries.
- **Admin truck card:** the "Shops visited X of Y" bar can be tapped. It shows "N not visited · tap to see" (amber) or "All shops visited" (green) and opens a sheet: **⏳ Not visited** first (name, area, phone, old balance), then **✔ Visited** (time, mode + amount, balance, bill).
- **Admin Report:** "✔ Visited (n)" table, then a "⏳ Not visited (n)" list.
- **Salesman end of day, step 4:** an amber box listing the not-visited shops (or green "All shops done") before Send.

## 5c. Common header

Every screen (admin and salesman) shows **"ஸ்ரீ ராஜாசுவாமி துணை"** as small centred white text (12px) at the very top. It stays there while scrolling and doesn't change with the language toggle.

## 6. Still open (decide later)

- Shop route order (drag to reorder): not needed now.
- Tamil wording: get a native speaker to review all salesman strings.
- Admin help phone number for the 📞 button (prototype uses a sample number).
