'use client';
import { useEffect, useState, useTransition } from 'react';
import { inr, toInt, balanceText } from '@/lib/format';
import { niceDate } from '@/lib/dates';
import type { ShopPaymentRow } from '@/lib/types';
import { listShopPayments, recordShopPayment } from '../actions';
import { TA, modeWord } from '@/lib/i18n/admin-ta';

/**
 * "💰 Record payment" inside Manage → Shops → Edit.
 * For money a shop pays outside a trip entry, e.g. GPay that came after the trip was closed.
 * (Before the trip is closed, use Report → ✎ on the shop instead, so the day's GPay is right.)
 * The balance goes down at once; onBalance keeps the open form's balance field in step,
 * so pressing ✔ Save afterwards doesn't write the old balance back.
 */
export function ShopPayments({ shopId, onBalance }: { shopId: string; onBalance: (balance: number) => void }) {
  const [rows, setRows] = useState<ShopPaymentRow[] | null>(null);
  const [mode, setMode] = useState<'GPAY' | 'CASH'>('GPAY');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let live = true;
    listShopPayments(shopId).then((r) => { if (live) setRows(r.rows ?? []); });
    return () => { live = false; };
  }, [shopId]);

  function record() {
    if (toInt(amount) <= 0) { setMsg({ ok: false, text: 'Enter the amount paid.' }); return; }
    startTransition(async () => {
      const res = await recordShopPayment({ shopId, mode, amount: toInt(amount), note });
      if (res.error) { setMsg({ ok: false, text: res.error }); return; }
      if (res.newBalance !== undefined) onBalance(res.newBalance);
      setAmount(''); setNote('');
      setMsg({ ok: true, text: `Payment saved. ${balanceText(res.newBalance ?? 0, TA.bal, TA.owedToShop)}` });
      setRows((await listShopPayments(shopId)).rows ?? []);
    });
  }

  return (
    <>
      <h4>💰 {TA.payments}</h4>
      <p className="rt">For money paid after the trip was closed. Before that, use Report → ✎ on the shop.</p>
      <div className="g2">
        <div className="fld">
          <label htmlFor="sp-mode">{TA.mode}</label>
          <select id="sp-mode" className="t" value={mode} onChange={(e) => setMode(e.target.value as 'GPAY' | 'CASH')}>
            <option value="GPAY">GPay</option>
            <option value="CASH">{TA.cash}</option>
          </select>
        </div>
        <div className="fld">
          <label htmlFor="sp-amt">{TA.paid} ₹</label>
          <input id="sp-amt" className="t" inputMode="numeric" placeholder="0" value={amount}
            onChange={(e) => { setAmount(e.target.value.replace(/\D/g, '').slice(0, 9)); setMsg(null); }} />
        </div>
        <div className="fld">
          <label htmlFor="sp-note">{TA.note}</label>
          <input id="sp-note" className="t" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      {msg && <p className={msg.ok ? 'res ok' : 'err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
      <button className="btn" style={{ width: '100%' }} onClick={record} disabled={pending}>
        {pending ? 'Saving…' : '💰 Record payment'}
      </button>

      {rows === null ? <p className="rt">Loading payments…</p> : rows.length > 0 && (
        <div className="scroll" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>{TA.date}</th><th>{TA.mode}</th><th className="n">{TA.paid}</th><th className="n">{TA.balAfter}</th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{niceDate(p.paid_on)}{p.note && <small className="lg" style={{ color: 'var(--mut)' }}>{p.note}</small>}</td>
                  <td>{modeWord(p.mode)}</td><td className="n">{inr(p.amount)}</td><td className="n">{inr(p.new_balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
