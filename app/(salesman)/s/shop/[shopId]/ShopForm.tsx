'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as calc from '@/lib/calc';
import { dict, fill, type Lang, type TKey } from '@/lib/i18n';
import { balanceParts, balanceText, inr, toInt } from '@/lib/format';
import { Stepper } from '@/components/ui/Stepper';
import { Confirm } from '@/components/ui/Sheet';
import { SHeader } from '../../SHeader';
import { cancelDelivery, editDelivery, saveDelivery, type SResult } from '../../actions';

export interface FormItem {
  id: string; name: string; other: string; price: number;
  loaded: boolean;        // on the truck today (false = take back only)
  leftForThis: number;    // most this shop can be given
  give: number; back: number;
}

export interface ShopFormProps {
  lang: Lang; tripId: string;
  shop: { id: string; name: string; area: string };
  deliveryId: string | null;     // set = ✎ Edit of a done shop
  prevBalance: number;
  items: FormItem[];             // loaded items (+ items already in this entry)
  extra: FormItem[];             // other items, for "Take back an item not on the truck"
  mode: calc.PaymentMode;
  received: number | null;
  lateGpay: number;              // GPay that came after the visit (admin adds it); kept on save
}

/** What is kept on the phone while typing, so a locked phone or closed app loses nothing. */
interface Draft {
  q: Record<string, { give: number; back: number }>;
  extra: string[];               // ids picked from the "not on truck" list
  mode: calc.PaymentMode;
  received: string;              // digits as typed
}

const PREFIX = 'bt-draft:';

function readDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
    return d && typeof d.q === 'object' && Array.isArray(d.extra) ? d : null;
  } catch { return null; }
}

export default function ShopForm(p: ShopFormProps) {
  const t = dict(p.lang);
  const router = useRouter();
  const key = `${PREFIX}${p.tripId}:${p.shop.id}:${p.deliveryId ?? 'new'}`;

  const [draft, setDraft] = useState<Draft>(() => {
    // Drafts from older trips are no use any more.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(PREFIX) && !k.startsWith(`${PREFIX}${p.tripId}:`)) localStorage.removeItem(k);
    }
    const saved = readDraft(key);
    if (saved) return saved;
    return {
      q: Object.fromEntries(p.items.map((i) => [i.id, { give: i.give, back: i.back }])),
      extra: [],
      mode: p.mode,
      received: p.received === null ? '' : String(p.received),
    };
  });
  const [err, setErr] = useState<TKey | null>(null);
  const [ask, setAsk] = useState<null | 'save' | 'remove'>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { localStorage.setItem(key, JSON.stringify(draft)); }, [key, draft]);
  const clearDraft = () => localStorage.removeItem(key);

  const loaded = p.items.filter((i) => i.loaded);
  const takeOnly = [...p.items.filter((i) => !i.loaded), ...p.extra.filter((i) => draft.extra.includes(i.id))];
  const pickable = p.extra.filter((i) => !draft.extra.includes(i.id));
  const all = [...loaded, ...takeOnly];

  const qty = (id: string) => draft.q[id] ?? { give: 0, back: 0 };
  const setQty = (id: string, k: 'give' | 'back', v: number) => {
    setErr(null);
    setDraft((d) => ({ ...d, q: { ...d.q, [id]: { ...(d.q[id] ?? { give: 0, back: 0 }), [k]: v } } }));
  };

  // Business rules from lib/calc.ts: bill = Σ (give − back) × price; balance after = old + bill − received − GPay later.
  const lines = all
    .map((i) => {
      const q = draft.q[i.id] ?? { give: 0, back: 0 };
      // Give is only possible for items on the truck, and never more than is left.
      const give = i.loaded ? Math.min(q.give, i.leftForThis) : 0;
      return { itemId: i.id, give, back: q.back, priceSnapshot: i.price };
    })
    .filter((l) => l.give > 0 || l.back > 0);
  const bill = calc.shopBill(lines);
  const received = toInt(draft.received);
  const due = p.prevBalance + bill;
  const balanceAfter = calc.newShopBalance(p.prevBalance, bill, received, p.lateGpay);
  const modeName = draft.mode === 'GPAY' ? 'GPay' : t.cashMode;

  function trySave() {
    if (!lines.length) return setErr('needItem');
    // Owner rule: no overpaying. Money received can't be more than the total to collect.
    if (received + p.lateGpay > calc.maxReceivable(p.prevBalance, bill)) return setErr('err_OVERPAID');
    setErr(null);
    setAsk('save');
  }

  async function run(action: () => Promise<SResult>, flash: 'saved' | 'undone') {
    setBusy(true);
    let res: SResult;
    try { res = await action(); } catch { res = { error: 'err_OFFLINE' }; }
    if (res.error) { setBusy(false); setAsk(null); setErr(res.error); return; }
    clearDraft();
    router.push(`/s?m=${flash}`);
  }

  const payload = () => ({
    mode: draft.mode, received,
    lines: lines.map((l) => ({ productId: l.itemId, give: l.give, back: l.back })),
  });
  const commit = () => run(
    () => (p.deliveryId ? editDelivery(p.deliveryId, payload()) : saveDelivery(p.shop.id, payload())),
    'saved',
  );
  const remove = () => run(() => cancelDelivery(p.deliveryId!), 'undone');

  return (
    <div className="S">
      {/* Back from ✎ Edit throws the changes away; a new entry keeps its draft for later. */}
      <SHeader lang={p.lang} title={`🏪 ${p.shop.name}`} sub={p.shop.area} back="/s"
        onBack={p.deliveryId ? clearDraft : undefined} />
      <div className="sb">
        {loaded.map((i) => {
          const q = qty(i.id);
          return (
            <div key={i.id} className="it">
              <div className="nm"><b>{i.name}</b><small>{i.other} · {inr(i.price)}</small></div>
              <div className="lf">{t.left}: <b>{i.leftForThis - Math.min(q.give, i.leftForThis)}</b></div>
              <div className="two">
                <div><label>{t.give}</label>
                  <Stepper value={Math.min(q.give, i.leftForThis)} max={i.leftForThis} label={`${t.give} ${i.name}`}
                    onChange={(v) => setQty(i.id, 'give', v)} /></div>
                <div><label>{t.take}</label>
                  <Stepper value={q.back} label={`${t.take} ${i.name}`} onChange={(v) => setQty(i.id, 'back', v)} /></div>
              </div>
            </div>
          );
        })}

        {takeOnly.map((i) => (
          <div key={i.id} className="it">
            <div className="nm"><b>{i.name}</b><small>{i.other} · {inr(i.price)}</small></div>
            <div className="two">
              <div><span className="lbl">{t.take}</span>
                <Stepper value={qty(i.id).back} label={`${t.take} ${i.name}`} onChange={(v) => setQty(i.id, 'back', v)} /></div>
            </div>
          </div>
        ))}

        {pickable.length > 0 && (
          <div className="fld">
            <label htmlFor="pick">↩ {t.notOnTruck}</label>
            <select id="pick" className="t" value=""
              onChange={(e) => { const id = e.target.value; if (id) setDraft((d) => ({ ...d, extra: [...d.extra, id] })); }}>
              <option value="">{t.pickItem}…</option>
              {pickable.map((i) => <option key={i.id} value={i.id}>{i.name} · {inr(i.price)}</option>)}
            </select>
          </div>
        )}

        <div className="sum">
          <Row cls="" parts={balanceParts(p.prevBalance, t.prevBal, t.owedToShop)} />
          <div><span>{t.bill}</span><b>{inr(bill)}</b></div>
          <Row cls="tot" parts={balanceParts(due, t.due, t.owedToShop)} />
        </div>

        <h3>{t.mode}</h3>
        <div className="pay">
          {(['CASH', 'GPAY'] as const).map((m) => (
            <button key={m} type="button" className={draft.mode === m ? 'on' : ''} aria-pressed={draft.mode === m}
              onClick={() => setDraft((d) => ({ ...d, mode: m }))}>
              {m === 'CASH' ? `💵 ${t.cashMode}` : '📱 GPay'}
            </button>
          ))}
        </div>

        <h3><label htmlFor="recv">{t.recv} ₹</label></h3>
        <input id="recv" className="bigin" inputMode="numeric" placeholder="0" value={draft.received}
          onChange={(e) => { setErr(null); setDraft((d) => ({ ...d, received: e.target.value.replace(/\D/g, '').slice(0, 9) })); }} />
        {p.lateGpay > 0 && <div className="sum"><div><span>📱 {t.lateGpay}</span><b>{inr(p.lateGpay)}</b></div></div>}

        <div className="sum"><Row cls="tot" parts={balanceParts(balanceAfter, t.newBal, t.owedToShop)} /></div>

        {err && <p className="err" role="alert">{t[err]}</p>}
        {p.deliveryId && <button type="button" className="rmv" onClick={() => setAsk('remove')}>↶ {t.removeEntry}</button>}
      </div>
      <div className="sbar"><button type="button" className="big" onClick={trySave} disabled={busy}>✔ {t.saveShop}</button></div>

      {ask === 'save' && (
        <Confirm ok busy={busy} yes={t.yesSave} no={t.no} onYes={commit} onNo={() => setAsk(null)}
          text={`${t.bill} ${inr(bill)} · ${modeName} ${inr(received)} · ${balanceText(balanceAfter, t.newBal, t.owedToShop)}. ${t.saveQ}`} />
      )}
      {ask === 'remove' && (
        <Confirm busy={busy} yes={t.yesUndo} no={t.no} onYes={remove} onNo={() => setAsk(null)}
          text={fill(t.undoQ, { shop: p.shop.name })} />
      )}
    </div>
  );
}

/** One label / amount line of a money summary box. */
function Row({ cls, parts: [label, amount] }: { cls: string; parts: [string, string] }) {
  return <div className={cls || undefined}><span>{label}</span><b>{amount}</b></div>;
}
