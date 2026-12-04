-- =====================================================================
-- Seed data (from the paper load sheet + the prototype's sample data).
-- Runs automatically on `supabase db reset` (local development only).
-- Safe to run again: every block skips rows that are already there.
-- For production, run the Items and Trucks/Drivers/Salesmen blocks once by
-- hand; routes and shops are samples to be replaced with the real ones in Manage.
--
-- Login users are NOT created here: their passwords need PIN_PEPPER, which
-- must never be in SQL. Run `npm run seed:users` after this
-- (scripts/seed-users.ts): it creates the admin and the 6 salesman logins
-- (dev PINs 1111 … 6666; set real PINs in Manage before going live) and
-- their profiles rows.
-- =====================================================================

-- Items (English · Tamil · price ₹ · sort order)
insert into public.products (name_en, name_ta, price, sort_order)
select v.name_en, v.name_ta, v.price, v.sort_order from (values
  ('Bread',               'பிரட்',                 33,  1),
  ('Plate Bun',           'தட்டு பன்',            24,  2),
  ('Round Bun',           'குண்டு பன்',           60,  3),
  ('Cream Bun',           'கிரீம் பன்',            33,  4),
  ('Mini Bun',            'மினி பன்',             25,  5),
  ('Ooty Varikki',        'ஊட்டி வரிக்கி',        28,  6),
  ('Manja Varikki',       'மஞ்ச வரிக்கி',         60,  7),
  ('Round Varikki',       'வட்ட வரிக்கி',         24,  8),
  ('Stick Varikki',       'குச்சி வரிக்கி',        24,  9),
  ('Cone',                'கோன்',                 40, 10),
  ('Salt Biscuit',        'சால்ட் பிஸ்கட்',        80, 11),
  ('Cashew Biscuit',      'முந்திரி பிஸ்கட்',       80, 12),
  ('Mini Salt Biscuit',   'மி சால்ட் பிஸ்கட்',     33, 13),
  ('Mini Cashew Biscuit', 'மி முந்திரி பிஸ்கட்',    33, 14),
  ('Mini Cake',           'மினி கேக்',             33, 15),
  ('Cashew Cake',         'முந்திரி கேக்',          32, 16),
  ('Banana Cake',         'பனானா கேக்',           32, 17),
  ('Plain Cake',          'பிளைன் கேக்',           32, 18),
  ('Plain Cake Bar',      'பிளைன் கேக் பார்',       33, 19),
  ('Japanese',            'ஜப்னீஸ்',               40, 20),
  ('Mixture 40',          'மிக்சர் 40',            40, 21),
  ('Mixture 16',          'மிக்சர் 16',            16, 22),
  ('₹80 Mixture',         '80 Rs மிக்சர்',          80, 23)
) as v(name_en, name_ta, price, sort_order)
where not exists (select 1 from public.products p where p.name_en = v.name_en);

-- Trucks, drivers and salesmen: the real ones (owner's handwritten list, 4 Dec 2026).
-- The sheet pairs them as below, but pairing is not stored: the admin picks
-- truck, driver and salesman on each day's Create Trip.
--   TN 88 L 1578 · Karthi Mechanic · Sivakumar
--   TN 88 K 9453 · Sathish         · Raja
--   TN 88 J 4663 · Vignesh         · Murugan
--   TN 88 J 9825 · Karthi Egg      · Karthikeyan
--   TN 88 P 4054 · Thangadurai     · Ravi
--   TN 88 J 2020 · Veeramalai      · Vijay

-- Trucks
insert into public.trucks (number) values
  ('TN 88 L 1578'), ('TN 88 K 9453'), ('TN 88 J 4663'),
  ('TN 88 J 9825'), ('TN 88 P 4054'), ('TN 88 J 2020')
on conflict do nothing;   -- already there (same number, any spacing)

-- Drivers (two are called Karthi; the sheet tells them apart as "mechanic" and "Egg")
insert into public.drivers (name, phone)
select v.name, v.phone from (values
  ('Karthi Mechanic', '9865651739'), ('Sathish',     '8778320156'),
  ('Vignesh',         '9087167981'), ('Karthi Egg',  '9363972202'),
  ('Thangadurai',     '8668182306'), ('Veeramalai',  '9626783125')
) as v(name, phone)
where not exists (select 1 from public.drivers d where d.phone = v.phone);

-- Salesmen (login phone; seed-users.ts creates their logins and dev PINs)
insert into public.salesmen (name, phone) values
  ('Sivakumar',   '6382894087'), ('Raja',  '9940763338'),
  ('Murugan',     '9486125687'), ('Karthikeyan', '6383143624'),
  ('Ravi',        '9865828733'), ('Vijay', '9944609236')
on conflict (phone) do nothing;

-- Routes
insert into public.routes (name) values ('Ashok Nagar'), ('Vadapalani'), ('Porur')
on conflict do nothing;

-- Shops (name · area · route · old balance ₹)
insert into public.shops (name, area, route_id, balance)
select s.name, s.area, r.id, s.balance
from (values
  ('Murugan Stores',     'Ashok Nagar 4th Ave',  'Ashok Nagar',    0),
  ('Sri Lakshmi Bakery', 'Ashok Nagar 11th St',  'Ashok Nagar',  450),
  ('Ganesh Tea Stall',   'Jafferkhanpet',        'Ashok Nagar',    0),
  ('Anbu Provisions',    'KK Nagar',             'Ashok Nagar', 1200),
  ('Selvam Stores',      'Vadapalani Main Rd',   'Vadapalani',     0),
  ('Annai Mini Mart',    'Arcot Rd',             'Vadapalani',   300),
  ('Kumar Tea Kadai',    'Saligramam',           'Vadapalani',     0),
  ('Saravana Stores',    'Virugambakkam',        'Vadapalani',   650),
  ('Balaji Provisions',  'Porur Junction',       'Porur',          0),
  ('Velmurugan Stores',  'Ramapuram',            'Porur',        220),
  ('Ram Tea Stall',      'Valasaravakkam',       'Porur',          0),
  ('Thangam Stores',     'Mugalivakkam',         'Porur',          0)
) as s(name, area, route, balance)
join public.routes r on r.name = s.route
where not exists (select 1 from public.shops x where x.name = s.name and x.route_id = r.id);
