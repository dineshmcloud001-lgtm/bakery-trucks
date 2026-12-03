# Build Prompt: Bakery Truck Distribution Management App

Copy everything below into your AI coding tool (Claude Code, Cursor, etc.).

---

## 1. Role and goal

You are a senior full-stack engineer. Build a **web application in Next.js (App Router) + React + TypeScript** to manage daily bakery distribution by trucks.

Build it in phases (see section 12). Start with Phase 1 and ask me before moving to the next phase.

## 2. Business context

- A bakery warehouse dispatches products in **5 trucks** every day.
- Each truck has a **driver** and a **salesman (operator)**.
- The salesman delivers to many shops, collects cash / GPay / credit, and takes back expired items.
- At the end of the day the truck returns to the warehouse. Leftover stock and cash are counted and compared with what the system expects.
- Today this is done on a **paper load sheet** (Tamil). The app must replace it. The sheet has: driver, salesman, date, vehicle number, 20+ items with price, columns **Taken / Balance / Return / Total**, a cash denomination section (500x, 200x, 100x, 50x, 20x, 10x, Coins, GPay), and a summary (Total, Balance, Return, Expense, Shortage, Remaining).

## 3. Users and roles

| Role | Device | Skill level | Can do |
|---|---|---|---|
| **Admin** | Phone or desktop | **Not technical** | Dashboard, create trips, view reports, manage master data |
| **Salesman** | Phone (mobile-first PWA) | **Not technical** (may be new to smartphones, Tamil-first) | Only see **their own trip today**; enter shop deliveries; do end-of-day settlement |

Driver does not log in (driver is just a name on the trip).

Auth: email/phone + password for admin; **phone + 4-digit PIN** for salesman. Role-based route protection.

## 4. Design principles (very important)

1. **Neither the admin nor the salesman is a tech person.** Big buttons, icons, few words, no menus or sidebars, no jargon. If a screen needs explaining, redesign it.
2. **Mobile-first**, large tap targets (min 44px), numeric keypad for number inputs (`inputmode="numeric"`).
3. Colors carry meaning: green = on the road, amber = back / needs settling, blue = settled, grey = no trip.
4. Light + dark mode via `prefers-color-scheme`. Warm bakery palette (cream background, burnt-orange `#a94d17` buttons).
5. Bilingual: **English with Tamil names** shown under item names. Add an English / தமிழ் UI toggle in Phase 2.
6. Never truly delete master data. Use an **Active / Inactive switch**.
7. Friendly empty states and error messages. Accessible focus outlines, labels on all inputs, respect reduced motion.

## 5. Admin screens

### 5.1 Dashboard (home) — TRUCK CARDS ONLY
- Header: "Today's Trucks", today's date, a green pulsing **Live** pill, and a **⚙️ Manage** button (top right).
- The page contains **only 5 truck cards** in a responsive grid (1 column on phone, 2-3 on desktop).
- **Each truck card has its own background color** (peach, mint, sky, lilac, butter yellow; darker equivalents in dark mode).
- Each card shows:
  - Vehicle number, driver · salesman
  - Status badge: `On the road` / `Back – settle now` / `Settled` / `No trip yet`
  - Two stats: **Sales ₹** and **Cash collected ₹**
  - Progress bar: **Shops visited X of Y**
  - If no trip: dashed message "No trip created for today. Tap Create Trip."
  - Two **symbolic icon buttons at the bottom, same color on every card** (burnt orange, white text):
    - ➕ **Create Trip** ("Load today's items")
    - 📊 **Reports** ("Stock & cash")
- Live updates (no page refresh): use Supabase Realtime, or SSE, or polling every 5-10 seconds.

### 5.2 Create Trip (modal/dialog opened from a truck card)
- Title: "Create Trip – <vehicle number>", today's date.
- Select **Driver** and **Salesman** (dropdowns from master data, active only).
- Item list (all active items): English name, Tamil name · price, and a **− [number] +** stepper for **quantity loaded**. Typing a number also works.
- Live **"Load value ₹"** total at the bottom.
- Buttons: Cancel / **Save trip**. Block saving if no item quantity is entered ("Enter at least one item.").
- If the truck already has a trip today, show a warning note: "This truck already has a trip today. Saving will start a new one." (In production: ask for confirmation and keep the old one in an audit log.)
- On save: trip status becomes `ON_ROUTE`, card turns live.

### 5.3 Reports (opened from the truck card's 📊 button)
Per truck, per day (with a date picker and later week/month):
- Items: Taken, Given, Expired returned, Left on truck
- Money: Expected cash, GPay, Credit given, Counted cash, Expenses
- **Shortage or Excess** result
- Shop-by-shop list of deliveries with amount and payment mode
- Export as **PDF** that looks like the old paper sheet.
- Later: shortage history per salesman, weekly/monthly summaries.

### 5.4 Manage (⚙️ button) — master data
- Opens a page with **5 big icon cards** (same style as the Create Trip / Reports tiles, each showing "N active"):
  👤 **Drivers**, 🧑‍💼 **Salesmen**, 🚚 **Trucks**, 🏪 **Shops**, 🍞 **Items**
- Tapping a card opens a list with:
  - **+ Add <Thing>** button at the top
  - Search box when the list has more than 8 rows
  - Each row: main name, small grey details, and an **Active/Inactive toggle** (inactive rows are dimmed)
  - Tap a row to edit in a dialog; Save / Cancel; validate that the first field is not empty
- **← Back** button goes list → Manage → Dashboard.
- Fields:

| Master | Fields |
|---|---|
| Drivers | name, phone |
| Salesmen | name, phone, 4-digit PIN |
| Trucks | vehicle number |
| Shops | name, area/route, usual truck |
| Items | English name, Tamil name, price ₹, sort order |

- **Price changes apply from today onward.** Old trips and reports must keep the price they were created with (store a price snapshot on trip load lines).

## 6. Salesman screens (mobile-first PWA)

Single column, max width ~480px, big thumb-friendly buttons, sticky bottom action bar (respect safe-area insets).

### 6.0 Simplicity rules for the salesman (non-technical, works all day on the road)
1. **Tamil by default** for salesman screens (English toggle available). Short plain words: say "End of day", never "Settlement"; "Give" / "Take back", never "Delivery / Return qty".
2. **One job per screen.** No tabs, no menus, no settings. Always a clear next step.
3. **Bigger than normal:** body text at least 18px, buttons at least 56px high, steppers at least 48px, high contrast, usable in bright sunlight and with one thumb.
4. **Icons + words together** on every button (e.g. ✔ Save shop, ← Back).
5. **Almost no typing:** use steppers and quick buttons. Amount received defaults to the full bill with quick buttons: **[Full amount] [Half] [Nothing – credit]**; typing is only the fallback.
6. **Login once:** phone + 4-digit PIN, then stay signed in for the whole day on that phone. No password resets in the field; admin can reset the PIN.
7. **Next shop is highlighted** at the top of the list, ordered by route. Done shops move to the bottom.
8. **Can't make big mistakes:** confirm before saving in plain words ("Bill ₹1,240 · Cash. Save?") and allow **Undo / Edit last shop** until end of day. Auto-save drafts if the phone locks or the app closes.
9. **End of day is a guided step-by-step wizard** (progress dots "Step 2 of 4"), not one long page: (1) Check stock → (2) Count cash → (3) Expenses → (4) Check and send.
10. **Friendly result messages**, no accounting words. Example: "You are ₹50 short. Please count the cash once again." with a **Count again** button. Tally: "✔ All correct. Well done!" Excess: "₹20 extra. Please check once."
11. **Help button** on every screen: one tap to call the admin / owner.
12. **Weak network is normal:** show "Saved on phone" and sync later (full offline queue in Phase 3, but never lose an entry).
13. Error messages are short, polite, and in Tamil (e.g. "Please enter at least one item").

### 6.1 Home: today's trip
- Top bar: truck number + date, **📞 Help** (calls the admin), and a **language toggle (EN / த)**. Default language is Tamil.
- Salesman name and "Today's trip".
- 4 stat boxes: **Sales, Cash, GPay, Shops done (x / y)**.
- **Next shop** shown as one big highlighted card (thick orange border): shop name, area, and a single big button **"Go to shop →"**. When all shops are done, show a green "✔ All shops done".
- **Other shops** listed below (tappable, in route order). **Done shops** are shown last, dimmed, with "✔ ₹amount · Cash/GPay/Credit".
- **↶ Undo last shop (shop name)** link: puts the last saved shop back to pending and restores stock. Available until the day is submitted.
- Sticky bottom button: **End of day**.

### 6.2 Shop entry
- Top bar with ← Back, shop name, 📞 Help, language toggle.
- For every item loaded on the truck: main name in the chosen language (Tamil first), the other language + price in small text, "Left on truck: N", and two large steppers (52px buttons, typing also works):
  - **Give** (cannot exceed what is left on the truck)
  - **Take back (expired)**
- **Bill = Σ (given − returned) × price**, live.
- Payment mode: big 3-button choice **Cash / GPay / Credit**.
- **Money received** with three quick buttons: **[Full] [Half] [Nothing (credit)]**. The amount is auto-filled with the full bill; typing is only a fallback. Choosing Nothing switches mode to Credit with 0 received. If less than the bill is received, the difference counts as credit.
- Sticky **✔ Save shop**. Require at least one item ("Please enter at least one item").
- **Confirmation dialog in plain words** before saving, e.g. "Bill ₹1,240 · Cash · ₹1,240. Save?" with **[Yes, save] [No]**.
- Saving updates the admin dashboard live.

### 6.3 End of day: 4-step wizard
A progress indicator shows dots and "Step N/4 · title". Sticky bottom bar has **← Back** and **Next →** on each step.

1. **Check stock:** a card per item showing a big "Left on truck" number and small "Taken · Given · Expired".
2. **Count cash:** steppers for ₹500, ₹200, ₹100, ₹50, ₹20, ₹10 with line totals, a field for coins total (₹), and a live "Counted ₹X" box.
3. **Expenses:** one amount field with quick buttons **[No expense] [₹100] [₹200]**.
4. **Check and send:** one big colored message, then a small summary (counted, expenses, GPay total, credit given).
   - Tally (green): "✔ All correct. Well done!"
   - Short (red): "You are ₹X short. Please count the cash once again." plus a **Count again** button that returns to step 2.
   - Excess (amber): "₹X extra. Please check once." plus **Count again**.
   - Sticky **✔ Send to admin** locks the trip (status `SETTLED`); later edits are admin-only with an audit log.
- Final screen: big ✅ "Sent. Thank you! Today's account is sent."

All salesman text needs Tamil and English versions (see 6.0). Keep the Tamil wording simple and have a native speaker review it.

## 7. Core business formulas

Per shop delivery:
- `net bill = Σ (givenQty − returnQty) × priceAtTime`
- `credit = net bill − amountReceived`

Per trip:
- `left on truck (good stock) = takenQty − Σ givenQty`
- `expired returned = Σ returnQty`
- `expected cash = Σ amountReceived where mode = CASH`
- `gpay total = Σ amountReceived where mode = GPAY`
- `counted cash = Σ (denomination × count) + coins`
- **`difference = counted cash + expenses − expected cash`**
  - `= 0` → tallies, `< 0` → **Shortage**, `> 0` → **Excess**

## 8. Data model (PostgreSQL + Prisma)

```
Product(id, nameEn, nameTa, price, sortOrder, active)
Truck(id, number, active)
Person(id, name, phone, role[DRIVER|SALESMAN|ADMIN], pinHash?, active)
Shop(id, name, area, defaultTruckId?, active)

Trip(id, date, truckId, driverId, salesmanId,
     status[NOT_STARTED|ON_ROUTE|RETURNED|SETTLED], createdBy, createdAt)
TripLoad(id, tripId, productId, takenQty, priceSnapshot)

Delivery(id, tripId, shopId, time, paymentMode[CASH|GPAY|CREDIT], amountReceived, netBill)
DeliveryItem(id, deliveryId, productId, givenQty, returnQty, priceSnapshot)

Settlement(id, tripId, denominationsJson, coins, gpayTotal, expenses,
           expectedCash, countedCash, difference, submittedAt)
AuditLog(id, userId, action, entity, entityId, before, after, at)
```
Rules: one active trip per truck per day; lock after `SETTLED`; admin edits after lock are logged.

## 9. Seed data (from the paper sheet)

Items (English · Tamil · price ₹):
1. Bread · பிரட் · 33
2. Plate Bun · தட்டு பன் · 24
3. Round Bun · குண்டு பன் · 60
4. Cream Bun · கிரீம் பன் · 33
5. Mini Bun · மினி பன் · 25
6. Ooty Varikki · ஊட்டி வரிக்கி · 28
7. Manja Varikki · மஞ்ச வரிக்கி · 60
8. Round Varikki · வட்ட வரிக்கி · 24
9. Stick Varikki · குச்சி வரிக்கி · 24
10. Cone · கோன் · 40
11. Salt Biscuit · சால்ட் பிஸ்கட் · 80
12. Cashew Biscuit · முந்திரி பிஸ்கட் · 80
13. Mini Salt Biscuit · மி சால்ட் பிஸ்கட் · 33
14. Mini Cashew Biscuit · மி முந்திரி பிஸ்கட் · 33
15. Mini Cake · மினி கேக் · 33
16. Cashew Cake · முந்திரி கேக் · 32
17. Banana Cake · பனானா கேக் · 32
18. Plain Cake · பிளைன் கேக் · 32
19. Plain Cake Bar · பிளைன் கேக் பார் · 33
20. Japanese · ஜப்னீஸ் · 40
21. Mixture 40 · மிக்சர் 40 · 40
22. Mixture 16 · மிக்சர் 16 · 16
23. ₹80 Mixture · 80 Rs மிக்சர் · 80

(Check the English spellings of the Tamil names with the owner.)

Reference screens: the attached sample pages (admin dashboard with Manage, and salesman app v2) show the exact look and flow wanted; match them.

Also seed: 5 trucks (e.g. TN 09 AB 3453, TN 09 CD 1178, TN 09 EF 5521, TN 09 GH 7740, TN 09 JK 2086), 5 drivers, 5 salesmen, 6 sample shops, 1 admin user.

## 10. Tech stack

- **Next.js (App Router), React, TypeScript**, Tailwind CSS + shadcn/ui
- **PostgreSQL** (Supabase or Neon) with **Prisma**
- Server Actions / Route Handlers for mutations; Zod validation
- **Auth.js (NextAuth)** or Clerk with roles `ADMIN` and `SALESMAN`
- **Live updates:** Supabase Realtime (preferred), else SSE / 5-10s polling
- **PWA** for salesman (manifest, installable, service worker); Phase 3: offline queue in IndexedDB that syncs when network returns
- PDF export: server-side HTML → PDF
- Hosting: Vercel + Supabase/Neon
- Money stored as integers (rupees); never floating point

## 11. Non-functional requirements

- Works well on low-end Android phones and weak networks (fast load, small bundle).
- Every write is validated on the server; salesmen can only access their own trip.
- Timezone: Asia/Kolkata. Currency: INR formatted with Indian digit grouping (₹1,23,456).
- Unit tests for the formulas in section 7.
- Clear folder structure: `app/(admin)`, `app/(salesman)`, `components`, `lib/calc.ts`, `prisma/`.

## 12. Build phases

**Phase 1 (MVP):** auth + roles, Manage master data, Dashboard truck cards, Create Trip, Salesman shop entry, End-of-day settlement with shortage calc, locking.
**Phase 2:** realtime dashboard, Reports screen + PDF export, Tamil/English toggle, audit log UI.
**Phase 3:** offline mode for salesman, WhatsApp summary to owner, weekly/monthly reports, shortage history per salesman.

## 13. Acceptance checklist (Phase 1)

- [ ] Admin dashboard shows only 5 colored truck cards plus the ⚙️ Manage button.
- [ ] Both card buttons look identical across all cards.
- [ ] Admin can create a trip in under 1 minute using steppers.
- [ ] Salesman can log in with phone + PIN and sees only their trip.
- [ ] A first-time salesman can record a shop delivery in under 1 minute **with no training**.
- [ ] End of day is a 4-step wizard and the result is shown in plain Tamil/English sentences, with a "Count again" button when cash does not tally.
- [ ] Salesman app opens in Tamil by default, has a one-tap EN/த toggle and a 📞 Help button on every screen.
- [ ] Money received has Full / Half / Nothing quick buttons, and saving a shop asks a plain-language confirmation.
- [ ] Salesman can undo/edit the last shop before submitting, and no entry is lost if the app closes.
- [ ] A saved shop delivery appears on the admin dashboard without refresh.
- [ ] End-of-day screen shows tally / shortage / excess correctly.
- [ ] Submitted trip is locked.
- [ ] Master data can be added, edited, and deactivated, never deleted.
- [ ] Old reports keep old prices after a price change.

## 14. How I want you to work

1. First, propose the folder structure and Prisma schema and wait for my OK.
2. Then build Phase 1 step by step, committing after each feature.
3. Use simple, readable code with comments where business rules apply.
4. Ask me if anything in the business rules is unclear instead of guessing.
