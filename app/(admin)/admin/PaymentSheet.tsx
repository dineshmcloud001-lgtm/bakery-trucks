'use client';
import { useState, useTransition } from 'react';
import * as calc from '@/lib/calc';
import { inr, toInt, balanceText } from '@/lib/format';
import { timeIST } from '@/lib/dates';
import type { VisitedShop } from '@/lib/trip-view';
import { Sheet } from '@/components/ui/Sheet';
import { BackArrow } from '@/components/ui/Icons';
import { editPayment } from './actions';
import { TA } from '@/lib/i18n/admin-ta';

/**
 * Admin: change a shop entry's payment until the trip is closed (items stay as entered).
 * Typical case: the salesman wrote ₹0 ("will pay by GPay later"), the GPay came in afterwards.
 * Business rules (lib/calc.ts): balance after = old + bill − received − GPay later;
 * no overpaying; GPay later never changes expected cash.
 */
export function PaymentSheet({ number, entry, onClose, onSaved }: {
  number: string; entry: VisitedShop; onClose: () => void; onSaved: () => void;
}) {
  const [mode, setMode] = useState<calc.PaymentMode>(entry.mode);
  const [received, setReceived] = useState(String(entry.received));
  const [late, setLate] = useState(entry.lateGpay ? String(entry.lateGpay) : '');
  const [err, setErr] = useState('');
  const [pending, startTransition] = useTransition();

  const due = entry.prevBalance + entry.bill;
  const after = calc.newShopBalance(entry.prevBalance, entry.bill, toInt(received), toInt(late));

  function save() {
    if (toInt(received) + toInt(late) > calc.maxReceivable(entry.prevBalance, entry.bill)) {
      setErr('Money received is more than the total due.');
      return;
    }
    startTransition(async () => {
      const res = await editPayment({ deliveryId: entry.deliveryId, mode, received: toInt(received), lateGpay: toInt(late) });
      if (res.error) setErr(res.error);
      else onSaved();
    });
  }

  const money = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="t" inputMode="numeric" placeholder="0" value={value}
        onChange={(e) => { set(e.target.value.replace(/\D/g, '').slice(0, 9)); setErr(''); }} />
    </div>
  );

  return (
    <Sheet
      title={`Payment – ${entry.shopName}`}
      sub={<>{number} · {timeIST(entry.time)}</>}
      onClose={onClose}
      footer={<>
        {err && <span className="err" role="alert">{err}</span>}
        <button className="btn ghost bkb" onClick={onClose}><BackArrow />Back</button>
        <button className="btn" onClick={save} disabled={pending}>{pending ? 'Saving…' : '✔ Save payment'}</button>
      </>}
    >
      <div className="kv">
        <span>{TA.oldBal}</span><b>{inr(entry.prevBalance)}</b>
        <span>{TA.bill}</span><b>{inr(entry.bill)}</b>
        <span>{TA.totalDue}</span><b>{inr(due)}</b>
      </div>

      <h4>At the shop (as the salesman entered it)</h4>
      <div className="g2">
        <div className="fld">
          <label htmlFor="p-mode">{TA.mode}</label>
          <select id="p-mode" className="t" value={mode} onChange={(e) => { setMode(e.target.value as calc.PaymentMode); setErr(''); }}>
            <option value="CASH">{TA.cash}</option>
            <option value="GPAY">GPay</option>
          </select>
        </div>
        {money('p-recv', `${TA.paid} ₹`, received, setReceived)}
      </div>

      <h4>Came in later</h4>
      {money('p-late', `📱 ${TA.gpayLater} ₹`, late, setLate)}
      <p className="rt">GPay later lowers the shop balance and adds to the day’s GPay. It doesn’t change the cash count.</p>

      <div className="kv">
        <span>{TA.balAfter}</span><b>{balanceText(after, TA.bal, TA.owedToShop)}</b>
      </div>
    </Sheet>
  );
}
