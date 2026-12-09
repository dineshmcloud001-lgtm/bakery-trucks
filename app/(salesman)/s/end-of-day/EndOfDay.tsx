'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import * as calc from '@/lib/calc';
import { dict, fill, type Lang, type TKey } from '@/lib/i18n';
import { inr, toInt } from '@/lib/format';
import { Stepper } from '@/components/ui/Stepper';
import { Confirm } from '@/components/ui/Sheet';
import { SHeader } from '../SHeader';
import { sendSettlement, type SResult } from '../actions';

export interface EndOfDayProps {
  lang: Lang; tripId: string; truckNumber: string;
  stock: ReactNode;                        // the truck stock table, drawn on the server
  nums: { opening: number; cashIn: number; expected: number; gpay: number; credit: number };
  notVisited: { id: string; name: string; area: string }[];
  /** Active expense reasons from admin's list, in order; name in the salesman's language. */
  reasons: { id: string; name: string; en: string }[];
}

type Step = 1 | 2 | 3 | 4;
interface Draft {
  step: Step;
  denoms: Partial<Record<(typeof calc.DENOMINATIONS)[number], number>>;
  coins: string;
  exp: { amt: string; reasonId: string; note: string }[];
}

const fresh = (): Draft => ({ step: 1, denoms: {}, coins: '', exp: [] });

function readDraft(key: string, reasons: EndOfDayProps['reasons']): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
    if (!d || ![1, 2, 3, 4].includes(d.step) || !Array.isArray(d.exp) || typeof d.denoms !== 'object') return null;
    // Lines saved before admin managed the reasons had a fixed tag (DIESEL, FOOD, …): match it by name.
    const exp = d.exp.map((x) => {
      const old = (x as { tag?: string }).tag;
      const reasonId = x.reasonId ?? reasons.find((r) => old && r.en.toLowerCase() === old.toLowerCase())?.id ?? '';
      return { amt: x.amt ?? '', reasonId, note: x.note ?? '' };
    });
    return { ...d, exp };
  } catch { return null; }
}

/** End of day (SPEC-v2 §5): 1 check stock · 2 count cash · 3 expenses · 4 check and send. */
export default function EndOfDay(p: EndOfDayProps) {
  const t = dict(p.lang);
  const router = useRouter();
  const key = `bt-draft:${p.tripId}:eod`;
  const [d, setD] = useState<Draft>(() => readDraft(key, p.reasons) ?? fresh());
  const [err, setErr] = useState<TKey | null>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { localStorage.setItem(key, JSON.stringify(d)); }, [key, d]);

  // Business rules from lib/calc.ts. The database recomputes all of these on send.
  const counted = calc.countedCash(d.denoms, toInt(d.coins));
  const expTotal = d.exp.reduce((a, x) => a + toInt(x.amt), 0);
  const diff = calc.cashDifference(counted, expTotal, p.nums.expected);
  const result = calc.cashResult(diff);

  const titles = [t.s1, t.s2, t.s3, t.s4];
  const go = (step: Step) => { setErr(null); setD((x) => ({ ...x, step })); window.scrollTo(0, 0); };

  function back() {
    if (d.step > 1) return go((d.step - 1) as Step);
    router.push('/s');
  }
  function next() {
    // Every expense with an amount needs a reason.
    if (d.step === 3 && d.exp.some((x) => toInt(x.amt) > 0 && !p.reasons.some((r) => r.id === x.reasonId))) return setErr('pickReason');
    go((d.step + 1) as Step);
  }

  async function send() {
    setBusy(true);
    let res: SResult;
    try {
      res = await sendSettlement({
        denominations: Object.fromEntries(calc.DENOMINATIONS.map((v) => [String(v), d.denoms[v] ?? 0])),
        coins: toInt(d.coins),
        expenses: d.exp.filter((x) => toInt(x.amt) > 0).map((x) => ({ amount: toInt(x.amt), reasonId: x.reasonId, note: x.note.trim() })),
      });
    } catch { res = { error: 'err_OFFLINE' }; }
    if (res.error) { setBusy(false); setAsk(false); setErr(res.error); return; }
    localStorage.removeItem(key);
    router.replace('/s');
  }

  const setExp = (i: number, patch: Partial<Draft['exp'][number]>) => {
    setErr(null);
    setD((x) => ({ ...x, exp: x.exp.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  };

  let body: ReactNode;
  if (d.step === 1) {
    body = <><p className="warn">📦 {t.toWh}</p>{p.stock}</>;
  } else if (d.step === 2) {
    body = <>
      {calc.DENOMINATIONS.map((v) => (
        <div key={v} className="den">
          <span className="v">₹{v}</span>
          <Stepper value={d.denoms[v] ?? 0} label={`₹${v}`}
            onChange={(n) => setD((x) => ({ ...x, denoms: { ...x.denoms, [v]: n } }))} />
          <span className="lt">{inr(v * (d.denoms[v] ?? 0))}</span>
        </div>
      ))}
      <div className="fld" style={{ marginTop: 12 }}>
        <label htmlFor="coins">🪙 {t.coins}</label>
        <input id="coins" className="t" inputMode="numeric" placeholder="0" value={d.coins}
          onChange={(e) => { const coins = e.target.value.replace(/\D/g, '').slice(0, 8); setD((x) => ({ ...x, coins })); }} />
      </div>
      <div className="cbox"><span>{t.counted}</span><span>{inr(counted)}</span></div>
    </>;
  } else if (d.step === 3) {
    body = <>
      <div className="chips" style={{ margin: '0 0 12px' }}>
        <button type="button" className="chip" onClick={() => { setErr(null); setD((x) => ({ ...x, exp: [] })); }}>🚫 {t.noExp}</button>
        <button type="button" className="chip" onClick={() => setD((x) => ({ ...x, exp: [...x.exp, { amt: '', reasonId: '', note: '' }] }))}>➕ {t.addExp}</button>
      </div>
      {d.exp.map((x, i) => (
        <div key={i} className="exp">
          <div className="top">
            <input className="t" inputMode="numeric" placeholder={t.amt} aria-label={t.amt} value={x.amt}
              onChange={(e) => setExp(i, { amt: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
            <button type="button" className="x" aria-label="Remove"
              onClick={() => setD((y) => ({ ...y, exp: y.exp.filter((_, j) => j !== i) }))}>✕</button>
          </div>
          {/* Reasons: admin's list (Manage → Expense reasons). */}
          <div className="chips">
            {p.reasons.map((r) => (
              <button key={r.id} type="button" className={`chip${x.reasonId === r.id ? ' on' : ''}`} aria-pressed={x.reasonId === r.id}
                onClick={() => setExp(i, { reasonId: r.id })}>{r.name}</button>
            ))}
          </div>
          <input className="t" style={{ marginTop: 8 }} placeholder={t.expNote} aria-label={t.expNote} maxLength={100}
            value={x.note} onChange={(e) => setExp(i, { note: e.target.value })} />
        </div>
      ))}
      <div className="cbox"><span>{t.expTotal}</span><span>{inr(expTotal)}</span></div>
    </>;
  } else {
    // difference = counted + expenses − expected: 0 tally · < 0 short · > 0 extra
    body = <>
      {result.kind === 'TALLY' && <div className="msg ok">{t.ok}</div>}
      {result.kind === 'SHORT' && <div className="msg sh">{fill(t.short, { x: inr(result.amount) })}</div>}
      {result.kind === 'EXCESS' && <div className="msg ex">{fill(t.extra, { x: inr(result.amount) })}</div>}
      {result.kind !== 'TALLY' && <button type="button" className="wide-btn" onClick={() => go(2)}>🔁 {t.countAgain}</button>}
      <div className="sum">
        <div><span>{t.opening}</span><b>{inr(p.nums.opening)}</b></div>
        <div><span>{t.cashIn}</span><b>{inr(p.nums.cashIn)}</b></div>
        <div className="tot"><span>{t.expected}</span><b>{inr(p.nums.expected)}</b></div>
      </div>
      {p.notVisited.length ? (
        <div className="nvbox">
          <b>⏳ {t.notVisited} ({p.notVisited.length})</b>
          {p.notVisited.map((s) => <div key={s.id}>🏪 {s.name} <small>· {s.area}</small></div>)}
        </div>
      ) : <div className="nvbox ok"><b>✔ {t.allDone}</b></div>}
      <div className="sum">
        <div><span>{t.counted}</span><b>{inr(counted)}</b></div>
        <div><span>{t.expenses}</span><b>{inr(expTotal)}</b></div>
        <div><span>GPay</span><b>{inr(p.nums.gpay)}</b></div>
        <div><span>{t.credit}</span><b>{inr(p.nums.credit)}</b></div>
      </div>
    </>;
  }

  return (
    <div className="S">
      <SHeader lang={p.lang} title={`🌙 ${t.endDay}`} sub={p.truckNumber} />
      <div className="sb">
        <div className="dots">
          {[1, 2, 3, 4].map((i) => <i key={i} className={i <= d.step ? 'on' : ''} />)}
          <span>{t.step} {d.step}/4 · {titles[d.step - 1]}</span>
        </div>
        {body}
        {err && <p className="err" role="alert">{t[err]}</p>}
      </div>
      <div className="sbar">
        <button type="button" className="big ghost" onClick={back} disabled={busy}>← {t.back}</button>
        {d.step < 4
          ? <button type="button" className="big" onClick={next}>{t.next} →</button>
          : <button type="button" className="big ok" onClick={() => setAsk(true)} disabled={busy}>✔ {t.send}</button>}
      </div>
      {ask && <Confirm ok busy={busy} text={t.sendQ} yes={t.yesSend} no={t.no} onYes={send} onNo={() => setAsk(false)} />}
    </div>
  );
}
