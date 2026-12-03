-- =====================================================================
-- Seed data (from the paper load sheet + the prototype's sample data).
-- Runs automatically on `supabase db reset` (local development only).
-- For production, run the Items block once by hand; trucks, people, routes
-- and shops are samples to be replaced with the real ones in Manage.
--
-- Login users are NOT created here: their passwords need PIN_PEPPER, which
-- must never be in SQL. Run `npm run seed:users` after this
-- (scripts/seed-users.ts): it creates the admin and the 5 salesman logins
-- (PINs 1111, 2222, 3333, 4444, 5555) and their profiles rows.
-- =====================================================================

-- Items (English · Tamil · price ₹ · sort order)
insert into public.products (name_en, name_ta, price, sort_order) values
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
  ('₹80 Mixture',         '80 Rs மிக்சர்',          80, 23);

-- Trucks
insert into public.trucks (number) values
  ('TN 09 AB 3453'), ('TN 09 CD 1178'), ('TN 09 EF 5521'), ('TN 09 GH 7740'), ('TN 09 JK 2086');

-- Drivers
insert into public.drivers (name, phone) values
  ('Ravi', '9840111001'), ('Senthil', '9840111002'), ('Prakash', '9840111003'),
  ('Muthu', '9840111004'), ('Arjun', '9840111005');

-- Salesmen (login phone; seed-users.ts creates their logins and PINs)
insert into public.salesmen (name, phone) values
  ('Karthik', '9840222001'), ('Suresh', '9840222002'), ('Vijay', '9840222003'),
  ('Mani', '9840222004'), ('Bala', '9840222005');

-- Routes
insert into public.routes (name) values ('Ashok Nagar'), ('Vadapalani'), ('Porur');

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
join public.routes r on r.name = s.route;
