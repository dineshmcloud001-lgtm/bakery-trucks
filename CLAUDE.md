# Bakery Truck Distribution App

## Read first
1. `docs/SPEC-v2.md`: the final spec. **Where it differs from the original prompt, SPEC-v2 wins.**
2. `docs/ORIGINAL-PROMPT.md`: the original build prompt (business context, screens, seed items).
3. `docs/prototype.html`: clickable prototype. Open it in a browser. Match its look, flow, Tamil wording and behaviour.
4. `lib/calc.ts` + `lib/calc.test.ts`: business rules. They are already written and tested. Import them; don't re-implement the formulas.

## Stack (fixed)
Next.js 16 App Router + React + TypeScript + Tailwind · backend inside Next.js (Server Actions) · Supabase (Postgres, Auth, Storage, Realtime) · Vercel.
No Prisma, no Auth.js. Schema = SQL files in `supabase/migrations/`. Next.js 16 uses `proxy.ts`, not `middleware.ts`.

## Rules
- Mobile-first: design at 360–414px. Salesman screens: body text ≥18px, buttons ≥56px, Tamil by default.
- Money is integer rupees. Trip "today" is computed in Asia/Kolkata, never server UTC.
- Every write is validated on the server. Salesmen write only through the RPC functions in SPEC-v2 section 0.2.
- Never expose `SUPABASE_SECRET_KEY` or `PIN_PEPPER` to the browser.
- Never hard-delete master data; use the active flag.
- Keep code simple, with comments where a business rule applies.

## How to work
- Build in phases (SPEC-v2 + original prompt section 12). Start with Phase 1.
- Before coding: propose the SQL schema + folder structure and wait for my OK.
- Small steps. After each feature: run `npm run lint` and `npx vitest run`, then commit.
- If a business rule is unclear, ask me; don't guess.
