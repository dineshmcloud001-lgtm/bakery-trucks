import { ta } from './ta';

/**
 * Admin screens (owner's decision, 2026-12-04): business words (money, stock, shops,
 * route, people) are shown in Tamil only; buttons, navigation, statuses, messages and
 * technical fields stay in English only.
 * Reuses the salesman Tamil words where they exist, so both apps say the same thing.
 * TODO (SPEC-v2 §6): have a native speaker review these with the salesman strings.
 */
export const TA = {
  // money
  sales: ta.sales, // விற்பனை
  cashIn: ta.cashIn, // வாங்கிய ரொக்கம்
  gpayIn: 'வாங்கிய GPay',
  gpayLater: 'பின்னர் வந்த GPay',
  payments: 'பணம் வரவு',
  oldBal: 'பழைய பாக்கி',
  totalDue: 'மொத்தம் தர வேண்டியது',
  balAfter: 'பிறகு பாக்கி',
  note: 'குறிப்பு',
  date: 'தேதி',
  opening: ta.opening, // தொடக்க பணம்
  openingForChange: 'தொடக்க பணம் (சில்லறைக்கு) ₹',
  loadValue: 'சரக்கு மதிப்பு',
  credit: ta.credit, // கடன் கொடுத்தது
  expected: ta.expected, // கையில் இருக்க வேண்டியது
  counted: ta.counted, // எண்ணிய பணம்
  expenses: ta.expenses, // செலவு
  none: 'இல்லை',
  money: 'பணம்',
  tally: '✔ பணம் சரி',
  short: 'குறைவு',
  extra: 'அதிகம்',
  tags: { DIESEL: ta.DIESEL, FOOD: ta.FOOD, TOLL: ta.TOLL, OTHER: ta.OTHER } as Record<string, string>,

  // stock (Items table columns, as on the paper load sheet)
  items: 'பொருட்கள்',
  item: ta.item, // பொருள்
  itemsToLoad: 'ஏற்ற வேண்டிய பொருட்கள்',
  taken: 'எடுத்தது',
  given: ta.given, // சேல்ஸ்
  back: 'ரிட்டன்',
  left: ta.leftS, // மீதி
  total: ta.total, // மொத்தம்

  // shops
  shop: 'கடை',
  shops: 'கடைகள்',
  shopsDone: ta.shopsDone, // முடிந்த கடைகள்
  notVisited: ta.notVisited, // போகாத கடைகள்
  allVisited: ta.allDone, // ✔ எல்லா கடைகளும் முடிந்தது
  shopsOnRoute: 'இந்த வழியில் உள்ள கடைகள்',
  bill: 'பில்',
  paid: ta.recv, // வாங்கிய பணம்
  mode: ta.mode, // பணம் வகை
  cash: ta.cashMode, // ரொக்கம்
  bal: ta.bal, // பாக்கி
  owedToShop: ta.owedToShop, // கடைக்கு தர வேண்டியது (negative balance)

  // trip
  route: ta.route, // வழி
  driver: ta.driver, // ஓட்டுநர்
  salesman: ta.salesman, // விற்பனையாளர்

  // Manage form fields
  name: 'பெயர்',
  phone: ta.phone, // போன்
  vehicleNo: 'வண்டி எண்',
  routeName: 'வழி பெயர்',
  shopName: ta.shopName, // கடை பெயர்
  area: ta.area, // பகுதி
  owner: ta.owner, // உரிமையாளர் பெயர்
  landmark: ta.landmark, // அடையாளம் / முகவரி
  balanceRs: 'பாக்கி ₹',
  priceRs: 'விலை ₹',
} as const;

/** "GPay" / "ரொக்கம்" for a delivery's payment mode. */
export const modeWord = (mode: string) => (mode === 'GPAY' ? 'GPay' : TA.cash);
