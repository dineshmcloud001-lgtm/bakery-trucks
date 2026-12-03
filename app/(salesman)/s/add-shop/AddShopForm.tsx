'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { dict, type Lang, type TKey } from '@/lib/i18n';
import { toInt } from '@/lib/format';
import { SHeader } from '../SHeader';
import { addShop, type SResult } from '../actions';

const FIELDS = ['name', 'area', 'owner', 'phone', 'landmark', 'balance'] as const;
type Field = (typeof FIELDS)[number];

/** + Add new shop (SPEC-v2 §5): joins today's route, marked "new" for the admin to check. */
export function AddShopForm({ lang, routeName }: { lang: Lang; routeName: string }) {
  const t = dict(lang);
  const router = useRouter();
  const [f, setF] = useState<Record<Field, string>>({ name: '', area: '', owner: '', phone: '', landmark: '', balance: '' });
  const [err, setErr] = useState<TKey | null>(null);
  const [busy, setBusy] = useState(false);

  const label: Record<Field, string> = {
    name: t.shopName, area: t.area, owner: t.owner, phone: t.phone, landmark: t.landmark, balance: t.oldBal,
  };
  const required = (k: Field) => k === 'name' || k === 'area';
  const numeric = (k: Field) => k === 'phone' || k === 'balance';

  async function save() {
    if (!f.name.trim()) return setErr('needName');
    if (!f.area.trim()) return setErr('needArea');
    setBusy(true);
    let res: SResult;
    try {
      res = await addShop({
        name: f.name, area: f.area, owner: f.owner, phone: f.phone, landmark: f.landmark, balance: toInt(f.balance),
      });
    } catch { res = { error: 'err_OFFLINE' }; }
    if (res.error || !res.id) { setBusy(false); setErr(res.error ?? 'err_GENERIC'); return; }
    // Straight on to the new shop's entry screen.
    router.replace(`/s/shop/${res.id}`);
  }

  return (
    <div className="S">
      <SHeader lang={lang} title={`➕ ${t.newShop}`} sub={routeName} back="/s" />
      <div className="sb">
        {FIELDS.map((k) => (
          <div key={k} className="fld">
            <label htmlFor={`n-${k}`}>{label[k]} <small>{required(k) ? t.req : t.opt}</small></label>
            <input id={`n-${k}`} className="t" value={f[k]}
              inputMode={numeric(k) ? 'numeric' : undefined}
              type={k === 'phone' ? 'tel' : 'text'}
              maxLength={k === 'landmark' ? 200 : k === 'phone' ? 15 : k === 'balance' ? 9 : 100}
              onChange={(e) => {
                setErr(null);
                const v = k === 'balance' ? e.target.value.replace(/\D/g, '') : e.target.value;
                setF((x) => ({ ...x, [k]: v }));
              }} />
          </div>
        ))}
        {err && <p className="err" role="alert">{t[err]}</p>}
      </div>
      <div className="sbar"><button type="button" className="big" onClick={save} disabled={busy}>✔ {t.addSave}</button></div>
    </div>
  );
}
