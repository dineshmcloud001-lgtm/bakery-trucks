/**
 * Database rules: RLS + RPC functions, run on the real migrations (see harness.ts).
 * Tests run in order and share one database, like one working day.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createTestDb, runAs, runAsService, SEED_SQL } from './harness';

const ADMIN = '00000000-0000-0000-0000-00000000000a';
const S1 = '00000000-0000-0000-0000-000000000001'; // Sivakumar
const S2 = '00000000-0000-0000-0000-000000000002'; // Raja

let db: PGlite;
const ids: Record<string, string> = {};
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
const bal = async (shop: string) => (await one<{ balance: number }>('select balance from public.shops where id = $1', [shop])).balance;
const count = async (uid: string | null, table: string) => {
  const r = await runAs<{ n: number }>(db, uid, `select count(*)::int n from public.${table}`);
  return r.err ?? r.rows[0].n;
};
const errOf = async (uid: string | null, sql: string, p: unknown[] = []) => (await runAs(db, uid, sql, p)).err ?? 'NO ERROR';
const L = (...lines: [string, number, number][]) =>
  JSON.stringify(lines.map(([product_id, give, back]) => ({ product_id, give, back })));

const CT = 'select public.create_trip($1,$2,$3,$4,$5,$6::jsonb) as id';
const SD = 'select public.save_delivery($1,$2,$3,$4,$5::jsonb) as id';
const ED = 'select public.edit_delivery($1,$2,$3,$4::jsonb)';
// With the UPI transaction ID (needed when GPay > 0).
const SDT = 'select public.save_delivery($1,$2,$3,$4,$5::jsonb,$6) as id';
const EDT = 'select public.edit_delivery($1,$2,$3,$4::jsonb,$5)';
const SS = 'select public.send_settlement($1,$2::jsonb,$3,$4::jsonb) as diff';

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    insert into auth.users (id) values ('${ADMIN}'), ('${S1}'), ('${S2}');
    update public.salesmen set user_id = '${S1}' where phone = '6382894087';
    update public.salesmen set user_id = '${S2}' where phone = '9940763338';
    insert into public.profiles (id, role) values ('${ADMIN}', 'ADMIN');
    insert into public.profiles (id, role, salesman_id)
      select user_id, 'SALESMAN', id from public.salesmen where user_id is not null;
  `);
  const get = async (key: string, table: string, col: string, val: string) => {
    ids[key] = (await one<{ id: string }>(`select id from public.${table} where ${col} = $1`, [val])).id;
  };
  await get('truck1', 'trucks', 'number', 'TN 88 L 1578');
  await get('truck2', 'trucks', 'number', 'TN 88 K 9453');
  await get('ashok', 'routes', 'name', 'Ashok Nagar');
  await get('vada', 'routes', 'name', 'Vadapalani');
  await get('karthiMech', 'drivers', 'name', 'Karthi Mechanic');
  await get('sathish', 'drivers', 'name', 'Sathish');
  await get('sivakumar', 'salesmen', 'name', 'Sivakumar');
  await get('raja', 'salesmen', 'name', 'Raja');
  await get('bread', 'products', 'name_en', 'Bread');
  await get('plate', 'products', 'name_en', 'Plate Bun');
  await get('cone', 'products', 'name_en', 'Cone');
  for (const [k, n] of [['murugan', 'Murugan Stores'], ['lakshmi', 'Sri Lakshmi Bakery'], ['ganesh', 'Ganesh Tea Stall'],
    ['anbu', 'Anbu Provisions'], ['selvam', 'Selvam Stores']]) await get(k, 'shops', 'name', n);
}, 30_000);

describe('seed and access before any trip', () => {
  it('seeds 23 items and 12 shops', async () => {
    expect((await one<{ n: number }>('select count(*)::int n from public.products')).n).toBe(23);
    expect((await one<{ n: number }>('select count(*)::int n from public.shops')).n).toBe(12);
  });
  it('seed.sql can run again on a seeded database without errors or duplicates', async () => {
    await db.exec(SEED_SQL);
    for (const [table, n] of [['products', 23], ['trucks', 6], ['drivers', 6], ['salesmen', 6], ['routes', 3], ['shops', 12]] as const) {
      expect((await one<{ n: number }>(`select count(*)::int n from public.${table}`)).n, table).toBe(n);
    }
  });
  it('salesman with no trip sees items but no trips or shops; anon sees nothing', async () => {
    expect(await count(S1, 'trips')).toBe(0);
    expect(await count(S1, 'shops')).toBe(0);
    expect(await count(S1, 'products')).toBe(23);
    expect(String(await count(null, 'products'))).toMatch(/permission denied/);
  });
});

describe('create_trip', () => {
  const items = () => JSON.stringify([{ product_id: ids.bread, qty: 40 }, { product_id: ids.plate, qty: 30 }, { product_id: ids.cone, qty: 0 }]);
  it('only admin; at least one item', async () => {
    expect(await errOf(S1, CT, [ids.truck1, ids.ashok, ids.karthiMech, ids.sivakumar, 500, items()])).toMatch('NOT_ALLOWED');
    expect(await errOf(ADMIN, CT, [ids.truck1, ids.ashok, ids.karthiMech, ids.sivakumar, 500, '[]'])).toMatch('NEED_ITEM');
  });
  it('creates a trip dated today in India, ignoring qty 0 lines', async () => {
    const r = await runAs<{ id: string }>(db, ADMIN, CT, [ids.truck1, ids.ashok, ids.karthiMech, ids.sivakumar, 500, items()]);
    expect(r.err).toBeUndefined();
    ids.trip1 = r.rows![0].id;
    expect((await one<{ n: number }>('select count(*)::int n from public.trip_load where trip_id = $1', [ids.trip1])).n).toBe(2);
    const istToday = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    expect((await one<{ d: string }>(`select to_char(trip_date,'YYYY-MM-DD') d from public.trips where id = $1`, [ids.trip1])).d).toBe(istToday);
  });
  it('one trip per truck, route, salesman and driver per day', async () => {
    expect(await errOf(ADMIN, CT, [ids.truck1, ids.vada, ids.sathish, ids.raja, 0, items()])).toMatch('TRUCK_HAS_TRIP');
    expect(await errOf(ADMIN, CT, [ids.truck2, ids.ashok, ids.sathish, ids.raja, 0, items()])).toMatch('ROUTE_HAS_TRIP');
    expect(await errOf(ADMIN, CT, [ids.truck2, ids.vada, ids.sathish, ids.sivakumar, 0, items()])).toMatch('SALESMAN_HAS_TRIP');
    expect(await errOf(ADMIN, CT, [ids.truck2, ids.vada, ids.karthiMech, ids.raja, 0, items()])).toMatch('DRIVER_HAS_TRIP');
  });
});

describe('salesman can only see today\'s own trip', () => {
  it('S1 sees own trip, its 4 route shops, truck/driver/route, own salesman row', async () => {
    expect(await count(S1, 'trips')).toBe(1);
    expect(await count(S1, 'shops')).toBe(4);
    expect(await count(S1, 'trucks')).toBe(1);
    expect(await count(S1, 'drivers')).toBe(1);
    expect(await count(S1, 'routes')).toBe(1);
    expect(await count(S1, 'salesmen')).toBe(1);
    expect(String(await count(S1, 'login_attempts'))).toMatch(/permission denied/);
  });
  it('S2 sees nothing of it and cannot write to it', async () => {
    expect(await count(S2, 'trips')).toBe(0);
    expect(await errOf(S2, SD, [ids.trip1, ids.murugan, 0, 0, L([ids.bread, 1, 0])])).toMatch('NOT_ALLOWED');
  });
});

describe('save_delivery', () => {
  it('saves a shop and moves its balance: prev + bill − received', async () => {
    const r = await runAs<{ id: string }>(db, S1, SD, [ids.trip1, ids.murugan, 231, 0, L([ids.bread, 8, 1])]);
    expect(r.err).toBeUndefined();
    ids.d1 = r.rows![0].id;
    expect(await bal(ids.murugan)).toBe(0);
    const r2 = await runAs<{ id: string }>(db, S1, SDT, [ids.trip1, ids.lakshmi, 0, 500, L([ids.bread, 6, 0]), '123456789012']);
    ids.d2 = r2.rows![0].id;
    expect(await bal(ids.lakshmi)).toBe(450 + 198 - 500);
  });
  it('GPay > 0 needs a 12-digit UPI transaction ID, used only once', async () => {
    const g = (txn: string | null) => errOf(S1, SDT, [ids.trip1, ids.ganesh, 0, 1, L([ids.bread, 1, 0]), txn]);
    expect(await g(null)).toMatch('NEED_TXN');
    expect(await g('  ')).toMatch('NEED_TXN');
    expect(await g('12345678901')).toMatch('BAD_TXN');        // 11 digits
    expect(await g('T23121012345')).toMatch('BAD_TXN');       // app's own ID, not the UPI ref
    expect(await g('123456789012')).toMatch('TXN_USED');      // already used at Sri Lakshmi Bakery
    expect((await one<{ t: string }>('select gpay_txn_id t from public.deliveries where id = $1', [ids.d2])).t).toBe('123456789012');
    // Cash only: no ID needed, and none is kept even if one is sent.
    expect((await one<{ t: string | null }>('select gpay_txn_id t from public.deliveries where id = $1', [ids.d1])).t).toBeNull();
  });
  it('stock: cannot give more than is left; items not loaded can only be taken back', async () => {
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 0, 0, L([ids.bread, 27, 0])])).toMatch('NOT_ENOUGH_STOCK'); // 26 left
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 0, 0, L([ids.cone, 1, 0])])).toMatch('NOT_ENOUGH_STOCK');
  });
  it('rejects bad input', async () => {
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 0, 0, L([ids.bread, 0, 0])])).toMatch('NEED_ITEM');
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, -5, 0, L([ids.bread, 1, 0])])).toMatch('BAD_AMOUNT');
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 0, 0, L([ids.bread, -1, 0])])).toMatch('NEGATIVE_QTY');
    expect(await errOf(S1, SD, [ids.trip1, ids.selvam, 0, 0, L([ids.bread, 1, 0])])).toMatch('SHOP_NOT_ON_ROUTE');
    expect(await errOf(S1, SD, [ids.trip1, ids.murugan, 0, 0, L([ids.bread, 1, 0])])).toMatch('SHOP_ALREADY_DONE');
  });
  it('no overpaying: received ≤ max(old balance + bill, 0)', async () => {
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 34, 0, L([ids.bread, 1, 0])])).toMatch('OVERPAID');
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 1, 0, L([ids.plate, 0, 2])])).toMatch('OVERPAID');
  });
  it('negative bill (returns only) lowers the balance', async () => {
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 0, 0, L([ids.plate, 0, 2])])).toBe('NO ERROR');
    expect(await bal(ids.ganesh)).toBe(-48);
  });
  it('expired return of an item not loaded today, priced at today\'s item price', async () => {
    const r = await runAs<{ id: string }>(db, S1, SD, [ids.trip1, ids.anbu, 1193, 0, L([ids.bread, 1, 0], [ids.cone, 0, 1])]);
    expect(r.err).toBeUndefined();
    ids.dAnbu = r.rows![0].id;
    expect(await bal(ids.anbu)).toBe(1200 + 33 - 40 - 1193);
  });
  it('salesman cannot write tables directly', async () => {
    expect(await errOf(S1, `insert into public.deliveries (trip_id, shop_id, cash_received, net_bill, prev_balance, new_balance)
      values ($1,$2,0,0,0,0)`, [ids.trip1, ids.murugan])).toMatch(/permission denied/);
    await runAs(db, S1, 'update public.shops set balance = 0 where id = $1', [ids.lakshmi]); // RLS: 0 rows
    expect(await bal(ids.lakshmi)).toBe(148);
  });
});

describe('edit_delivery / cancel_delivery', () => {
  const conePrice = async () => (await one<{ p: number }>(
    'select price_snapshot p from public.delivery_items where delivery_id = $1 and product_id = $2', [ids.dAnbu, ids.cone])).p;

  it('edit: its own old items go back on the truck first', async () => {
    // 40 loaded − 6 (Lakshmi) − 1 (Anbu) = 33 available for this entry (its own 8 count as back on the truck)
    expect(await errOf(S1, ED, [ids.d1, 0, 0, L([ids.bread, 34, 0])])).toMatch('NOT_ENOUGH_STOCK');
  });
  it('edit keeps the entry in place and recomputes the balance', async () => {
    const before = await one<{ delivered_at: Date }>('select delivered_at from public.deliveries where id = $1', [ids.d1]);
    expect(await errOf(S1, ED, [ids.d1, 661, 0, L([ids.bread, 20, 0])])).toMatch('OVERPAID');
    expect(await errOf(S1, ED, [ids.d1, 0, 0, L([ids.bread, 20, 0])])).toBe('NO ERROR');
    const after = await one<{ delivered_at: Date; prev_balance: number; new_balance: number }>(
      'select delivered_at, prev_balance, new_balance from public.deliveries where id = $1', [ids.d1]);
    expect(+after.delivered_at).toBe(+before.delivered_at);
    expect([after.prev_balance, after.new_balance]).toEqual([0, 660]);
    expect(await bal(ids.murugan)).toBe(660);
  });
  it('edit keeps the price of a not-loaded item even if the item price changed', async () => {
    await db.exec(`update public.products set price = 45 where name_en = 'Cone'`);
    expect(await errOf(S1, ED, [ids.dAnbu, 1193, 0, L([ids.bread, 1, 0], [ids.cone, 0, 1])])).toBe('NO ERROR');
    expect(await conePrice()).toBe(40);
  });
  it('cancel puts the balance back and is audit-logged', async () => {
    expect(await errOf(S1, 'select public.cancel_delivery($1)', [ids.d2])).toBe('NO ERROR');
    expect(await bal(ids.lakshmi)).toBe(450);
    expect((await one<{ n: number }>(`select count(*)::int n from public.audit_log where action in ('edit_delivery','cancel_delivery')`)).n).toBe(3);
  });
});

describe('add_shop', () => {
  it('joins the trip route, flagged New, and becomes visible', async () => {
    const r = await runAs<{ id: string }>(db, S1, `select public.add_shop($1,$2,$3,null,null,null,100) as id`, [ids.trip1, 'New Kadai', 'KK Nagar']);
    expect(r.err).toBeUndefined();
    const s = await one<{ route_id: string; is_new: boolean; balance: number }>('select route_id, is_new, balance from public.shops where id = $1', [r.rows![0].id]);
    expect(s).toEqual({ route_id: ids.ashok, is_new: true, balance: 100 });
    expect(await count(S1, 'shops')).toBe(5);
    expect(await errOf(S1, `select public.add_shop($1,'X',' ')`, [ids.trip1])).toMatch('NEED_AREA');
  });
});

describe('send_settlement', () => {
  const reason = async (name: string) => (await one<{ id: string }>('select id from public.expense_reasons where name_en = $1', [name])).id;
  it('validates notes and expense reasons (from the admin list, active only, note ≤ 100)', async () => {
    expect(await errOf(S1, SS, [ids.trip1, '{"2000":1}', 0, '[]'])).toMatch('BAD_DENOMINATIONS');
    expect(await errOf(S1, SS, [ids.trip1, '{}', 0, '[{"amount":50}]'])).toMatch('NEED_EXPENSE_TAG');
    const toll = await reason('Toll');
    await db.exec(`update public.expense_reasons set active = false where name_en = 'Toll'`);
    expect(await errOf(S1, SS, [ids.trip1, '{}', 0, JSON.stringify([{ amount: 50, reason_id: toll }])])).toMatch('NEED_EXPENSE_TAG');
    await db.exec(`update public.expense_reasons set active = true where name_en = 'Toll'`);
    expect(await errOf(S1, SS, [ids.trip1, '{}', 0, JSON.stringify([{ amount: 50, reason_id: toll, note: 'x'.repeat(101) }])])).toMatch('BAD_INPUT');
  });
  it('salesman reads the reasons but cannot change them', async () => {
    expect(await count(S1, 'expense_reasons')).toBe(4);
    await runAs(db, S1, `update public.expense_reasons set name_en = 'X'`);   // RLS: 0 rows
    expect((await one<{ n: number }>(`select count(*)::int n from public.expense_reasons where name_en = 'X'`)).n).toBe(0);
    expect(await errOf(ADMIN, `insert into public.expense_reasons (name_en, name_ta, sort_order) values ('Puncture', 'பஞ்சர்', 5)`)).toBe('NO ERROR');
    expect(await errOf(ADMIN, `delete from public.expense_reasons where name_en = 'Puncture'`)).toMatch(/permission denied/);
  });
  it('computes difference = counted + expenses − (opening + cash)', async () => {
    // expected = 500 + 1193 (Anbu cash) = 1693; counted = 500 + 2×100 + 15 = 715; expenses 100
    const exp = JSON.stringify([{ amount: 100, reason_id: await reason('Diesel'), note: ' Porur bunk ' }, { amount: 0, reason_id: '' }]);
    const r = await runAs<{ diff: number }>(db, S1, SS, [ids.trip1, '{"500":1,"100":2}', 15, exp]);
    expect(r.err).toBeUndefined();
    expect(r.rows![0].diff).toBe(715 + 100 - 1693);
    expect((await one<{ status: string }>('select status from public.trips where id = $1', [ids.trip1])).status).toBe('SENT');
    expect((await one<{ n: number }>('select count(*)::int n from public.settlement_expenses')).n).toBe(1);
    expect((await one<{ note: string }>('select note from public.settlement_expenses')).note).toBe('Porur bunk');
  });
  it('after SENT the salesman is locked out', async () => {
    expect(await errOf(S1, SS, [ids.trip1, '{}', 0, '[]'])).toMatch('TRIP_LOCKED');
    expect(await errOf(S1, SD, [ids.trip1, ids.ganesh, 0, 0, L([ids.bread, 1, 0])])).toMatch('TRIP_LOCKED');
  });
});

describe('admin after SENT, close_trip', () => {
  it('admin may still change entries; expected cash and difference follow', async () => {
    expect(await errOf(ADMIN, ED, [ids.d1, 660, 0, L([ids.bread, 20, 0])])).toBe('NO ERROR');
    const st = await one<{ expected_cash: number; difference: number }>('select expected_cash, difference from public.settlements where trip_id = $1', [ids.trip1]);
    expect(st).toEqual({ expected_cash: 500 + 1193 + 660, difference: 715 + 100 - (500 + 1193 + 660) });
  });
  it('only admin closes; SETTLED is locked for everyone', async () => {
    expect(await errOf(S1, 'select public.close_trip($1)', [ids.trip1])).toMatch('NOT_ALLOWED');
    expect(await errOf(ADMIN, 'select public.close_trip($1)', [ids.trip1])).toBe('NO ERROR');
    expect(await errOf(ADMIN, 'select public.close_trip($1)', [ids.trip1])).toMatch('TRIP_LOCKED');
    expect(await errOf(ADMIN, ED, [ids.d1, 0, 0, L([ids.bread, 1, 0])])).toMatch('TRIP_LOCKED');
  });
});

describe('master data', () => {
  it('is never hard-deleted', async () => {
    expect(await errOf(ADMIN, 'delete from public.products where id = $1', [ids.cone])).toMatch(/permission denied/);
  });
  it('a price change does not touch old trips', async () => {
    expect(await errOf(ADMIN, 'update public.products set price = 35 where id = $1', [ids.bread])).toBe('NO ERROR');
    expect((await one<{ p: number }>('select price_snapshot p from public.trip_load where trip_id = $1 and product_id = $2', [ids.trip1, ids.bread])).p).toBe(33);
  });
  it('salesman phone changes only through the server (secret key)', async () => {
    expect(await errOf(ADMIN, 'update public.salesmen set phone = $2 where id = $1', [ids.sivakumar, '9999999999'])).toMatch(/permission denied/);
    expect(await errOf(ADMIN, `update public.salesmen set name = 'Sivakumar K' where id = $1`, [ids.sivakumar])).toBe('NO ERROR');
  });
  it('salesman cannot edit items or routes', async () => {
    await runAs(db, S1, 'update public.products set price = 1 where id = $1', [ids.bread]);
    expect((await one<{ price: number }>('select price from public.products where id = $1', [ids.bread])).price).toBe(35);
    expect(await errOf(S1, `select public.save_route(null,'x','{}')`)).toMatch('NOT_ALLOWED');
  });
  it('save_route moves ticked shops onto the route', async () => {
    const r = await runAs<{ id: string }>(db, ADMIN, 'select public.save_route($1,$2,$3::uuid[]) as id', [null, 'KK Nagar', `{${ids.ganesh}}`]);
    expect(r.err).toBeUndefined();
    expect((await one<{ route_id: string }>('select route_id from public.shops where id = $1', [ids.ganesh])).route_id).toBe(r.rows![0].id);
  });
});

// The secret key (service_role) bypasses RLS but needs table GRANTs. Newer Supabase
// projects don't grant them by default, so migration 20261203130000 does — only these.
describe('secret key (service_role) privileges', () => {
  const svc = async (sql: string, p: unknown[] = []) => (await runAsService(db, sql, p)).err ?? 'NO ERROR';
  const NEW_USER = '00000000-0000-0000-0000-0000000000c1';

  it('can create a salesman login: salesman row, link the auth user, upsert the profile', async () => {
    await db.exec(`insert into auth.users (id) values ('${NEW_USER}')`);
    const made = await runAsService<{ id: string }>(db,
      `insert into public.salesmen (name, phone) values ('Test Salesman', '9840222999') returning id`);
    expect(made.err).toBeUndefined();
    const sid = made.rows![0].id;
    expect(await svc('update public.salesmen set user_id = $1 where id = $2', [NEW_USER, sid])).toBe('NO ERROR');
    expect(await svc(
      `insert into public.profiles (id, role, salesman_id) values ($1, 'SALESMAN', $2)
       on conflict (id) do update set role = excluded.role, salesman_id = excluded.salesman_id`, [NEW_USER, sid],
    )).toBe('NO ERROR');
    expect(await svc(`update public.salesmen set active = false where id = $1`, [sid])).toBe('NO ERROR');
  });

  it('can keep the PIN lockout counter', async () => {
    expect(await svc(`insert into public.login_attempts (phone, fail_count) values ('9840222999', 1)
      on conflict (phone) do update set fail_count = excluded.fail_count`)).toBe('NO ERROR');
    expect(await svc(`select fail_count from public.login_attempts where phone = '9840222999'`)).toBe('NO ERROR');
    expect(await svc(`delete from public.login_attempts where phone = '9840222999'`)).toBe('NO ERROR');
  });

  it('cannot delete master data or touch other tables', async () => {
    expect(await svc(`delete from public.salesmen where phone = '9840222999'`)).toMatch(/permission denied/);
    expect(await svc(`delete from public.profiles where id = $1`, [NEW_USER])).toMatch(/permission denied/);
    expect(await svc(`select count(*) from public.trips`)).toMatch(/permission denied/);
  });
});

// A second trip (truck 2, Vadapalani, Raja) where admin fixes a wrong load and opening cash.
describe('edit_trip_load (admin corrects the load and opening cash)', () => {
  const EL = 'select public.edit_trip_load($1,$2,$3::jsonb)';
  const Q = (...items: [string, number][]) => JSON.stringify(items.map(([product_id, qty]) => ({ product_id, qty })));
  const loadOf = async (product: string) => one<{ taken_qty: number; price_snapshot: number }>(
    'select taken_qty, price_snapshot from public.trip_load where trip_id = $1 and product_id = $2', [ids.trip2, product]);

  it('setup: trip 2 loaded with 10 Bread + 5 Plate Bun, Raja gives 6 Bread', async () => {
    for (const [k, n] of [['selvam2', 'Selvam Stores'], ['annai', 'Annai Mini Mart']]) {
      ids[k] = (await one<{ id: string }>('select id from public.shops where name = $1', [n])).id;
    }
    const r = await runAs<{ id: string }>(db, ADMIN, CT, [ids.truck2, ids.vada, ids.sathish, ids.raja, 200, Q([ids.bread, 10], [ids.plate, 5])]);
    expect(r.err).toBeUndefined();
    ids.trip2 = r.rows![0].id;
    expect(await errOf(S2, SD, [ids.trip2, ids.selvam2, 0, 0, L([ids.bread, 6, 0])])).toBe('NO ERROR');
  });

  it('only admin', async () => {
    expect(await errOf(S2, EL, [ids.trip2, 200, Q([ids.bread, 20])])).toMatch('NOT_ALLOWED');
  });

  it('loaded can\'t go below what was already given; at least one item', async () => {
    expect(await errOf(ADMIN, EL, [ids.trip2, 200, Q([ids.bread, 5], [ids.plate, 5])])).toMatch('LOAD_BELOW_GIVEN');
    expect(await errOf(ADMIN, EL, [ids.trip2, 200, Q([ids.plate, 5])])).toMatch('LOAD_BELOW_GIVEN'); // Bread left out = 0
    expect(await errOf(ADMIN, EL, [ids.trip2, 200, Q([ids.bread, 0])])).toMatch('NEED_ITEM');
    expect(await errOf(ADMIN, EL, [ids.trip2, -1, Q([ids.bread, 10])])).toMatch('BAD_AMOUNT');
  });

  it('lower to exactly given, remove an item, add one at today\'s price; old items keep their price', async () => {
    await db.exec(`update public.products set price = 50 where name_en = 'Bread'`);
    expect(await errOf(ADMIN, EL, [ids.trip2, 300, Q([ids.bread, 6], [ids.plate, 0], [ids.cone, 4])])).toBe('NO ERROR');
    expect(await loadOf(ids.bread)).toEqual({ taken_qty: 6, price_snapshot: 35 });
    expect(await loadOf(ids.plate)).toBeUndefined();
    expect(await loadOf(ids.cone)).toEqual({ taken_qty: 4, price_snapshot: 45 });
    expect((await one<{ c: number }>('select opening_cash c from public.trips where id = $1', [ids.trip2])).c).toBe(300);
    await db.exec(`update public.products set price = 35 where name_en = 'Bread'`);
    // Nothing left of Bread on the truck now.
    expect(await errOf(S2, SD, [ids.trip2, ids.annai, 0, 0, L([ids.bread, 1, 0])])).toMatch('NOT_ENOUGH_STOCK');
  });

  it('raising the load lets the salesman give more; every change is audit-logged', async () => {
    expect(await errOf(ADMIN, EL, [ids.trip2, 300, Q([ids.bread, 12], [ids.cone, 4])])).toBe('NO ERROR');
    expect(await errOf(S2, SD, [ids.trip2, ids.annai, 0, 0, L([ids.bread, 6, 0])])).toBe('NO ERROR');
    const a = await one<{ n: number; before: { opening_cash: number } }>(
      `select count(*) over ()::int n, before from public.audit_log where action = 'edit_trip_load' order by id limit 1`);
    expect(a.n).toBe(2);
    expect(a.before.opening_cash).toBe(200);
  });

  it('after SENT: opening cash change recomputes expected cash and difference', async () => {
    expect(await errOf(S2, SS, [ids.trip2, '{"100":3}', 0, '[]'])).toBe('NO ERROR'); // counted 300 = expected 300
    expect(await errOf(ADMIN, EL, [ids.trip2, 100, Q([ids.bread, 12], [ids.cone, 4])])).toBe('NO ERROR');
    const st = await one<{ expected_cash: number; difference: number }>(
      'select expected_cash, difference from public.settlements where trip_id = $1', [ids.trip2]);
    expect(st).toEqual({ expected_cash: 100, difference: 200 });
  });

  it('SETTLED is locked', async () => {
    expect(await errOf(ADMIN, 'select public.close_trip($1)', [ids.trip2])).toBe('NO ERROR');
    expect(await errOf(ADMIN, EL, [ids.trip2, 100, Q([ids.bread, 20])])).toMatch('TRIP_LOCKED');
  });
});

// Trip 3 (Porur): GPay that arrives after the visit, and payments outside a trip.
describe('late GPay on a shop entry (edit_payment)', () => {
  const EP = 'select public.edit_payment($1,$2,$3,$4)';
  const entry = async () => one<{ cash_received: number; late_gpay: number; new_balance: number }>(
    'select cash_received, late_gpay, new_balance from public.deliveries where id = $1', [ids.d3]);
  const settlement = async () => one<{ expected_cash: number; difference: number }>(
    'select expected_cash, difference from public.settlements where trip_id = $1', [ids.trip3]);

  it('setup: trip 3, Velmurugan (old balance 220) gets 10 Bread = 350, pays 100 cash', async () => {
    const free = async (table: string, used: string[]) => (await one<{ id: string }>(
      `select id from public.${table} where active and not (id = any($1::uuid[])) order by id limit 1`, [`{${used.join(',')}}`])).id;
    ids.truck3 = await free('trucks', [ids.truck1, ids.truck2]);
    ids.driver3 = await free('drivers', [ids.karthiMech, ids.sathish]);
    ids.salesman3 = await free('salesmen', [ids.sivakumar, ids.raja]);
    ids.porur = (await one<{ id: string }>(`select id from public.routes where name = 'Porur'`)).id;
    for (const [k, n] of [['velu', 'Velmurugan Stores'], ['balaji', 'Balaji Provisions']]) {
      ids[k] = (await one<{ id: string }>('select id from public.shops where name = $1', [n])).id;
    }
    const r = await runAs<{ id: string }>(db, ADMIN, CT, [ids.truck3, ids.porur, ids.driver3, ids.salesman3, 500,
      JSON.stringify([{ product_id: ids.bread, qty: 20 }])]);
    expect(r.err).toBeUndefined();
    ids.trip3 = r.rows![0].id;
    const d = await runAs<{ id: string }>(db, ADMIN, SD, [ids.trip3, ids.velu, 100, 0, L([ids.bread, 10, 0])]);
    expect(d.err).toBeUndefined();
    ids.d3 = d.rows![0].id;
    expect(await bal(ids.velu)).toBe(220 + 350 - 100);
  });

  it('split at the shop: cash + GPay together, no overpaying, cash tally counts only cash', async () => {
    // Balaji: old balance 0, 2 Bread = 70.
    expect(await errOf(ADMIN, SD, [ids.trip3, ids.balaji, 50, 30, L([ids.bread, 2, 0])])).toMatch('OVERPAID');
    const r = await runAs<{ id: string }>(db, ADMIN, SDT, [ids.trip3, ids.balaji, 40, 30, L([ids.bread, 2, 0]), '222233334444']);
    expect(r.err).toBeUndefined();
    const d = await one<{ cash_received: number; gpay_received: number; new_balance: number }>(
      'select cash_received, gpay_received, new_balance from public.deliveries where id = $1', [r.rows![0].id]);
    expect(d).toEqual({ cash_received: 40, gpay_received: 30, new_balance: 0 });
    expect((await one<{ c: number }>('select private.cash_collected($1) c', [ids.trip3])).c).toBe(100 + 40);
    // Salesman-style edit to GPay only, then cancel: balance back to 0.
    expect(await errOf(ADMIN, ED, [r.rows![0].id, 0, 70, L([ids.bread, 2, 0])])).toMatch('NEED_TXN');
    // Its own ID is not a duplicate; spaces typed from the screen are dropped.
    expect(await errOf(ADMIN, EDT, [r.rows![0].id, 0, 70, L([ids.bread, 2, 0]), '2222 3333 4444'])).toBe('NO ERROR');
    expect((await one<{ t: string }>('select gpay_txn_id t from public.deliveries where id = $1', [r.rows![0].id])).t).toBe('222233334444');
    // Admin's payment correction keeps the ID; GPay set to 0 removes it.
    expect(await errOf(ADMIN, 'select public.edit_payment($1,$2,$3,$4)', [r.rows![0].id, 0, 60, 0])).toBe('NO ERROR');
    expect((await one<{ t: string }>('select gpay_txn_id t from public.deliveries where id = $1', [r.rows![0].id])).t).toBe('222233334444');
    expect(await errOf(ADMIN, 'select public.edit_payment($1,$2,$3,$4)', [r.rows![0].id, 70, 0, 0])).toBe('NO ERROR');
    expect((await one<{ t: string | null }>('select gpay_txn_id t from public.deliveries where id = $1', [r.rows![0].id])).t).toBeNull();
    expect(await errOf(ADMIN, EDT, [r.rows![0].id, 0, 70, L([ids.bread, 2, 0]), '222233334444'])).toBe('NO ERROR');
    expect((await one<{ c: number }>('select private.cash_collected($1) c', [ids.trip3])).c).toBe(100);
    expect(await errOf(ADMIN, 'select public.cancel_delivery($1)', [r.rows![0].id])).toBe('NO ERROR');
    expect(await bal(ids.balaji)).toBe(0);
  });

  it('only admin; no overpaying (received + late GPay ≤ old balance + bill)', async () => {
    expect(await errOf(S1, EP, [ids.d3, 100, 0, 300])).toMatch('NOT_ALLOWED');
    expect(await errOf(ADMIN, EP, [ids.d3, 100, 0, 471])).toMatch('OVERPAID');
    expect(await errOf(ADMIN, EP, [ids.d3, 100, 0, -1])).toMatch('BAD_AMOUNT');
  });

  it('late GPay lowers the shop balance; items and bill stay', async () => {
    expect(await errOf(ADMIN, EP, [ids.d3, 100, 0, 300])).toBe('NO ERROR');
    expect(await entry()).toEqual({ cash_received: 100, late_gpay: 300, new_balance: 170 });
    expect(await bal(ids.velu)).toBe(170);
  });

  it('editing the entry keeps the late GPay; cancelling it is blocked', async () => {
    expect(await errOf(ADMIN, ED, [ids.d3, 100, 0, L([ids.bread, 8, 0])])).toBe('NO ERROR'); // bill 280
    expect(await entry()).toEqual({ cash_received: 100, late_gpay: 300, new_balance: 220 + 280 - 100 - 300 });
    expect(await bal(ids.velu)).toBe(100);
    expect(await errOf(ADMIN, 'select public.cancel_delivery($1)', [ids.d3])).toMatch('HAS_LATE_GPAY');
  });

  it('after SENT: late GPay leaves the cash tally alone; a cash change moves it', async () => {
    expect(await errOf(ADMIN, SS, [ids.trip3, '{"500":1,"100":1}', 0, '[]'])).toBe('NO ERROR'); // 600 = 500 + 100
    expect(await settlement()).toEqual({ expected_cash: 600, difference: 0 });
    expect(await errOf(ADMIN, EP, [ids.d3, 100, 0, 350])).toBe('NO ERROR');
    expect(await settlement()).toEqual({ expected_cash: 600, difference: 0 });
    expect(await errOf(ADMIN, EP, [ids.d3, 150, 0, 350])).toBe('NO ERROR');
    expect(await settlement()).toEqual({ expected_cash: 650, difference: -50 });
    expect(await bal(ids.velu)).toBe(0);
    expect((await one<{ n: number }>(`select count(*)::int n from public.audit_log where action = 'edit_payment' and entity_id = $1`, [ids.d3])).n).toBe(3);
  });

  it('SETTLED is locked', async () => {
    expect(await errOf(ADMIN, 'select public.close_trip($1)', [ids.trip3])).toBe('NO ERROR');
    expect(await errOf(ADMIN, EP, [ids.d3, 150, 0, 0])).toMatch('TRIP_LOCKED');
  });
});

describe('shop payments after the trip (record_shop_payment)', () => {
  const RP = 'select public.record_shop_payment($1,$2,$3,$4) as id';

  it('lowers the balance and keeps a dated record', async () => {
    expect(await errOf(ADMIN, 'update public.shops set balance = 500 where id = $1', [ids.balaji])).toBe('NO ERROR');
    const r = await runAs<{ id: string }>(db, ADMIN, RP, [ids.balaji, 'GPAY', 200, ' paid next day ']);
    expect(r.err).toBeUndefined();
    expect(await bal(ids.balaji)).toBe(300);
    const p = await one<{ d: string; prev_balance: number; new_balance: number; note: string; mode: string }>(
      `select to_char(paid_on,'YYYY-MM-DD') d, prev_balance, new_balance, note, mode from public.shop_payments where id = $1`, [r.rows![0].id]);
    const istToday = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    expect(p).toEqual({ d: istToday, prev_balance: 500, new_balance: 300, note: 'paid next day', mode: 'GPAY' });
    expect((await one<{ n: number }>(`select count(*)::int n from public.audit_log where action = 'shop_payment'`)).n).toBe(1);
  });

  it('no overpaying, amount > 0, admin only; salesmen can\'t see payments', async () => {
    expect(await errOf(ADMIN, RP, [ids.balaji, 'GPAY', 301, null])).toMatch('OVERPAID');
    expect(await errOf(ADMIN, RP, [ids.balaji, 'CASH', 0, null])).toMatch('BAD_AMOUNT');
    expect(await errOf(S1, RP, [ids.balaji, 'GPAY', 10, null])).toMatch('NOT_ALLOWED');
    expect(await count(S1, 'shop_payments')).toBe(0);
    expect(await errOf(ADMIN, `insert into public.shop_payments (shop_id, mode, amount, prev_balance, new_balance)
      values ($1,'CASH',1,1,0)`, [ids.balaji])).toMatch(/permission denied/);
  });
});

// A trip left open at midnight: it stays with the salesman and blocks a new trip until closed.
describe('open trip must be closed before a new one', () => {
  const yesterday = (id: string) => db.query(`update public.trips set trip_date = trip_date - 1 where id = $1`, [id]);
  const items = () => JSON.stringify([{ product_id: ids.bread, qty: 10 }]);
  const myTrip = async (uid: string) => (await runAs<{ id: string }>(db, uid, 'select id from public.trips')).rows ?? [];

  it('setup: earlier trips move to the day before yesterday; S1 then has no trip', async () => {
    await db.exec(`update public.trips set trip_date = trip_date - 2`);
    expect(await myTrip(S1)).toHaveLength(0);
  });

  it('a trip not closed by midnight stays with the salesman, who can still work and send it', async () => {
    const r = await runAs<{ id: string }>(db, ADMIN, CT, [ids.truck1, ids.ashok, ids.karthiMech, ids.sivakumar, 0, items()]);
    expect(r.err).toBeUndefined();
    ids.tripOld = r.rows![0].id;
    await yesterday(ids.tripOld);                                 // midnight passes, still On Road
    expect((await myTrip(S1)).map((t) => t.id)).toEqual([ids.tripOld]);
    expect(await errOf(S1, SD, [ids.tripOld, ids.murugan, 0, 0, L([ids.bread, 1, 0])])).toBe('NO ERROR');
  });

  it('no new trip for that truck or that salesman until it is closed', async () => {
    expect(await errOf(ADMIN, CT, [ids.truck1, ids.vada, ids.sathish, ids.raja, 0, items()])).toMatch('TRUCK_TRIP_OPEN');
    expect(await errOf(ADMIN, CT, [ids.truck2, ids.vada, ids.sathish, ids.sivakumar, 0, items()])).toMatch('SALESMAN_TRIP_OPEN');
    expect(await errOf(S1, SS, [ids.tripOld, '{}', 0, '[]'])).toBe('NO ERROR');   // sent the next morning
    expect(await errOf(ADMIN, CT, [ids.truck1, ids.vada, ids.sathish, ids.raja, 0, items()])).toMatch('TRUCK_TRIP_OPEN');
  });

  it('after admin closes it, a new trip starts and the salesman sees the new one', async () => {
    expect(await errOf(ADMIN, 'select public.close_trip($1)', [ids.tripOld])).toBe('NO ERROR');
    expect(await myTrip(S1)).toHaveLength(0);                     // old trip closed, nothing today yet
    const r = await runAs<{ id: string }>(db, ADMIN, CT, [ids.truck1, ids.ashok, ids.karthiMech, ids.sivakumar, 0, items()]);
    expect(r.err).toBeUndefined();
    expect((await myTrip(S1)).map((t) => t.id)).toEqual([r.rows![0].id]);
  });
});

describe('UPI details for the GPay QR (app_settings)', () => {
  const upi = async () => one<{ upi_id: string | null; upi_name: string }>('select upi_id, upi_name from public.app_settings');
  const SET = 'update public.app_settings set upi_id = $1, upi_name = $2';

  it('starts as one empty row (no QR)', async () => {
    expect(await upi()).toEqual({ upi_id: null, upi_name: '' });
  });
  it('admin sets it; only a real UPI ID is accepted; the change is audit-logged', async () => {
    expect(await errOf(ADMIN, SET, ['9445529655', 'X'])).toMatch(/check constraint/);
    expect(await errOf(ADMIN, SET, ['9445529655@okaxis', 'Sri Bakery'])).toBe('NO ERROR');
    expect(await upi()).toEqual({ upi_id: '9445529655@okaxis', upi_name: 'Sri Bakery' });
    const log = await one<{ user_id: string; after: unknown }>(
      `select user_id, after from public.audit_log where action = 'edit_upi' order by id desc limit 1`);
    expect(log).toEqual({ user_id: ADMIN, after: { upi_id: '9445529655@okaxis', upi_name: 'Sri Bakery' } });
  });
  it('salesman reads it but cannot change it; nobody adds or deletes the row; anon sees nothing', async () => {
    expect((await runAs<{ upi_id: string }>(db, S1, 'select upi_id from public.app_settings')).rows).toEqual([{ upi_id: '9445529655@okaxis' }]);
    await runAs(db, S1, SET, ['hacker@ybl', 'X']);                   // RLS: 0 rows
    expect((await upi()).upi_id).toBe('9445529655@okaxis');
    expect(await errOf(ADMIN, 'insert into public.app_settings (id) values (true)')).toMatch(/permission denied/);
    expect(await errOf(ADMIN, 'delete from public.app_settings')).toMatch(/permission denied/);
    expect(await count(null, 'app_settings')).toMatch(/permission denied/);
  });
});
