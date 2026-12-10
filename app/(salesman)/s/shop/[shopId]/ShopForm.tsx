'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as calc from '@/lib/calc';
import { dict, fill, type Lang, type TKey } from '@/lib/i18n';
import { balanceParts, inr, toInt } from '@/lib/format';
import { Stepper } from '@/components/ui/Stepper';
import { Confirm } from '@/components/ui/Sheet';
import { UpiQr } from '@/components/ui/UpiQr';
import { upiPayLink, type Upi } from '@/lib/upi';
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
  cash: number | null;           // null = new entry (empty boxes)
  gpay: number | null;
  gpayTxn: string | null;        // 12-digit UPI transaction ID of that GPay
  lateGpay: number;              // GPay that came after the visit (admin adds it); kept on save
  upi: Upi | null;               // where shops pay by UPI; null = no QR (UPI_ID not set)
}

/** What is kept on the phone while typing, so a locked phone or closed app loses nothing. */
interface Draft {
  q: Record<string, { give: number; back: number }>;
  extra: string[];               // ids picked from the "not on truck" list
  cash: string;                  // digits as typed
  gpay: string;
  txn: string;                   // UPI transaction ID, digits as typed
  /** ✎ Edit only: the saved numbers this draft started from (see entryStamp). */
  base?: string;
}

/**
 * The saved entry's numbers, as a short text. An edit draft is used only while the entry
 * still has these numbers. If it changed since (e.g. admin added GPay later), the phone's
 * copy is out of date and the screen starts from the saved entry instead.
 */
const entryStamp = (p: ShopFormProps) =>
  JSON.stringify([p.cash, p.gpay, p.gpayTxn, p.lateGpay, p.items.map((i) => [i.id, i.give, i.back])]);

const PREFIX = 'bt-draft:';

function readDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null') as (Draft & { mode?: string; received?: string }) | null;
    if (!d || typeof d.q !== 'object' || !Array.isArray(d.extra)) return null;
    // A draft saved before the cash + GPay split (one mode + one amount).
    if (d.cash === undefined && d.gpay === undefined) {
      const r = d.received ?? '';
      return { q: d.q, extra: d.extra, cash: d.mode === 'GPAY' ? '' : r, gpay: d.mode === 'GPAY' ? r : '', txn: '', base: d.base };
    }
    return { q: d.q, extra: d.extra, cash: d.cash ?? '', gpay: d.gpay ?? '', txn: d.txn ?? '', base: d.base };
  } catch { return null; }
}

export default function ShopForm(p: ShopFormProps) {
  const t = dict(p.lang);
  const router = useRouter();
  const keyFor = (entry: string) => `${PREFIX}${p.tripId}:${p.shop.id}:${entry}`;
  const key = keyFor(p.deliveryId ?? 'new');
  const base = p.deliveryId ? entryStamp(p) : undefined;
  // Set once the save (or cancel) went through: from then on nothing is written to the phone.
  const finished = useRef(false);

  const [draft, setDraft] = useState<Draft>(() => {
    // Drafts from older trips are no use any more.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(PREFIX) && !k.startsWith(`${PREFIX}${p.tripId}:`)) localStorage.removeItem(k);
    }
    const saved = readDraft(key);
    // New entry: always resume. Edit: only if the saved entry hasn't changed since the draft began.
    if (saved && saved.base === base) return saved;
    if (saved) localStorage.removeItem(key);
    return {
      base,
      q: Object.fromEntries(p.items.map((i) => [i.id, { give: i.give, back: i.back }])),
      extra: [],
      cash: p.cash ? String(p.cash) : '',
      gpay: p.gpay ? String(p.gpay) : '',
      txn: p.gpayTxn ?? '',
    };
  });
  const [err, setErr] = useState<TKey | null>(null);
  const [ask, setAsk] = useState<null | 'save' | 'remove'>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // After a save the page reloads with the new entry (key …:new → …:<entry id>). Writing the
    // draft again then would leave a stale copy that a later ✎ Edit would open.
    if (!finished.current) localStorage.setItem(key, JSON.stringify({ ...draft, base }));
  }, [key, draft, base]);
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

  // Business rules from lib/calc.ts: bill = Σ (give − back) × price;
  // balance after = old + bill − (cash + GPay at the shop + GPay that came later).
  const lines = all
    .map((i) => {
      const q = draft.q[i.id] ?? { give: 0, back: 0 };
      // Give is only possible for items on the truck, and never more than is left.
      const give = i.loaded ? Math.min(q.give, i.leftForThis) : 0;
      return { itemId: i.id, give, back: q.back, priceSnapshot: i.price };
    })
    .filter((l) => l.give > 0 || l.back > 0);
  const bill = calc.shopBill(lines);
  // For the save check: bill = value of items given − value of expired items taken back.
  const expiredValue = calc.expiredValue(lines);
  const givenValue = bill + expiredValue;
  const cash = toInt(draft.cash);
  const gpay = toInt(draft.gpay);
  const paid = calc.paidTotal({ cash, gpay, lateGpay: p.lateGpay });
  const due = p.prevBalance + bill;
  const balanceAfter = calc.newShopBalance(p.prevBalance, bill, paid);

  // Items given − expired taken back = today's bill. Shown above the money boxes and in the
  // save check. The first two lines only when something was taken back (else given = bill).
  const billRows = <>
    {expiredValue > 0 && <>
      {givenValue > 0 && <div><span>{t.givenVal}</span><b>{inr(givenValue)}</b></div>}
      <div><span>{t.expiredVal}</span><b>−{inr(expiredValue)}</b></div>
    </>}
    <div className={expiredValue > 0 ? 'ln' : undefined}><span>{t.bill}</span><b>{inr(bill)}</b></div>
  </>;

  function trySave() {
    if (!lines.length) return setErr('needItem');
    // Owner rule: no overpaying. Money received can't be more than the total to collect.
    if (paid > calc.maxReceivable(p.prevBalance, bill)) return setErr('err_OVERPAID');
    // Owner rule (10 Dec): GPay at the shop needs its 12-digit UPI transaction ID. The database
    // checks again, and also that the same ID was not entered before.
    if (gpay > 0 && !draft.txn) return setErr('err_NEED_TXN');
    if (gpay > 0 && !/^\d{12}$/.test(draft.txn)) return setErr('err_BAD_TXN');
    setErr(null);
    setAsk('save');
  }

  async function run(action: () => Promise<SResult>, flash: 'saved' | 'undone') {
    setBusy(true);
    let res: SResult;
    try { res = await action(); } catch { res = { error: 'err_OFFLINE' }; }
    if (res.error) { setBusy(false); setAsk(null); setErr(res.error); return; }
    finished.current = true;
    clearDraft();
    if (res.id) localStorage.removeItem(keyFor(res.id));   // in case the reloaded page already wrote it
    router.push(`/s?m=${flash}`);
  }

  const payload = () => ({
    cash, gpay, gpayTxn: gpay > 0 ? draft.txn : '',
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

        {/* The sum so far, before the money is typed in. */}
        <div className="sum">
          {billRows}
          <Row cls="" parts={balanceParts(p.prevBalance, t.prevBal, t.owedToShop)} />
          <Row cls="tot" parts={balanceParts(due, t.due, t.owedToShop)} />
        </div>

        {/* A shop can pay part cash and part GPay (owner decision, 9 Dec). Leave a box empty for ₹0. */}
        <h3>{t.recv}</h3>
        <label className="pl" htmlFor="cash">💵 {t.cashMode} ₹</label>
        <input id="cash" className="bigin" inputMode="numeric" placeholder="0" value={draft.cash}
          onChange={(e) => { setErr(null); setDraft((d) => ({ ...d, cash: e.target.value.replace(/\D/g, '').slice(0, 9) })); }} />
        <label className="pl" htmlFor="gpay">📱 GPay ₹</label>
        <input id="gpay" className="bigin" inputMode="numeric" placeholder="0" value={draft.gpay}
          onChange={(e) => { setErr(null); setDraft((d) => ({ ...d, gpay: e.target.value.replace(/\D/g, '').slice(0, 9) })); }} />
        {/* Once a GPay amount is typed, show a UPI QR with that amount for the shop to scan. */}
        {p.upi && gpay > 0 && (
          <div className="upi">
            <p>{t.scanQr}</p>
            <UpiQr value={upiPayLink(p.upi, gpay, p.shop.name)} label={`UPI QR ${inr(gpay)}`} />
            <b>{inr(gpay)}</b>
            <small>{p.upi.name !== p.upi.id && <>{p.upi.name}<br /></>}{p.upi.id}</small>
          </div>
        )}
        {/* After the shop has paid: the 12-digit UPI transaction ID from their payment screen. */}
        {gpay > 0 && <>
          <label className="pl" htmlFor="txn">🧾 {t.txnId}</label>
          <input id="txn" className="bigin txn" inputMode="numeric" autoComplete="off" placeholder="000000000000"
            value={draft.txn} aria-describedby="txn-hint"
            onChange={(e) => { setErr(null); setDraft((d) => ({ ...d, txn: e.target.value.replace(/\D/g, '').slice(0, 12) })); }} />
          <p id="txn-hint" className="hint">{t.txnHint}</p>
        </>}
        {p.lateGpay > 0 && <div className="sum"><div><span>📱 {t.lateGpay}</span><b>{inr(p.lateGpay)}</b></div></div>}

        <div className="sum"><Row cls="tot" parts={balanceParts(balanceAfter, t.newBal, t.owedToShop)} /></div>

        {err && <p className="err" role="alert">{t[err]}</p>}
        {p.deliveryId && <button type="button" className="rmv" onClick={() => setAsk('remove')}>↶ {t.removeEntry}</button>}
      </div>
      <div className="sbar"><button type="button" className="big" onClick={trySave} disabled={busy}>✔ {t.saveShop}</button></div>

      {ask === 'save' && (
        <Confirm ok busy={busy} yes={t.yesSave} no={t.no} onYes={commit} onNo={() => setAsk(null)} text={t.saveQ}>
          {/* The whole sum, line by line, so the salesman can check it before saving. Zero lines are left out. */}
          <div className="sum">
            {billRows}
            {p.prevBalance !== 0 && <>
              <Row cls="" parts={balanceParts(p.prevBalance, t.prevBal, t.owedToShop)} />
              <Row cls="ln" parts={balanceParts(due, t.due, t.owedToShop)} />
            </>}
            {cash > 0 && <div><span>💵 {t.cashMode}</span><b>−{inr(cash)}</b></div>}
            {gpay > 0 && <div><span>📱 GPay</span><b>−{inr(gpay)}</b></div>}
            {gpay > 0 && <div><span>🧾 {t.txnShort}</span><b>{draft.txn}</b></div>}
            {p.lateGpay > 0 && <div><span>📱 {t.lateGpay}</span><b>−{inr(p.lateGpay)}</b></div>}
            <Row cls="tot" parts={balanceParts(balanceAfter, t.newBal, t.owedToShop)} />
          </div>
        </Confirm>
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
