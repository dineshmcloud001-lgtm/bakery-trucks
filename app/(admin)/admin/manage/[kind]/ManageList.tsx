'use client';
import { useMemo, useState, useTransition } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { BackArrow } from '@/components/ui/Icons';
import { useToast } from '@/components/ui/Toast';
import { KINDS, type Kind, type ManageRow } from '../kinds';
import { saveMaster, setActive } from '../actions';
import { ShopPayments } from './ShopPayments';
import { TA } from '@/lib/i18n/admin-ta';

type Editing = { id: string | null; values: Record<string, string>; shopIds: string[]; isNew?: boolean };

export function ManageList({ kind, rows, routes, shops }: {
  kind: Kind;
  rows: ManageRow[];
  routes: { id: string; name: string; active: boolean }[];
  shops: { id: string; name: string; area: string; route_id: string | null; active: boolean }[];
}) {
  const K = KINDS[kind];
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [err, setErr] = useState('');
  const [pending, startTransition] = useTransition();
  const [toast, showToast] = useToast();

  // Search box only when the list is long (> 8 rows).
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? rows.filter((r) => `${r.main} ${r.sub}`.toLowerCase().includes(s)) : rows;
  }, [rows, q]);

  function openAdd() {
    const values = Object.fromEntries(K.fields.map((f) => [f.key, '']));
    if (kind === 'items' || kind === 'reasons') values.sort_order = String(rows.length + 1);
    setErr('');
    setEditing({ id: null, values, shopIds: [] });
  }
  function openEdit(r: ManageRow) {
    setErr('');
    setEditing({ id: r.id, values: { ...r.values }, shopIds: r.shopIds ?? [], isNew: r.isNew });
  }
  function save() {
    if (!editing) return;
    // Quick check here; the server checks everything again.
    const missing = K.fields.find((f) => f.required && !editing.values[f.key]?.trim());
    if (missing) { setErr(`${missing.label} is required.`); return; }
    startTransition(async () => {
      const res = await saveMaster(kind, editing.id, editing.values, editing.shopIds);
      if (res.error) { setErr(res.error); return; }
      setEditing(null);
      showToast('Saved.');
    });
  }
  function toggle(id: string, active: boolean) {
    startTransition(async () => {
      const res = await setActive(kind, id, active);
      showToast(res.error ?? (active ? 'Switched on.' : 'Switched off.'));
    });
  }

  const set = (key: string, v: string) => setEditing((e) => (e ? { ...e, values: { ...e.values, [key]: v } } : e));
  const routeName = new Map(rows.map((r) => [r.id, r.main]));

  return (
    <>
      <button className="btn" style={{ width: '100%', marginBottom: 12 }} onClick={openAdd}>＋ Add {K.one}</button>
      {rows.length > 8 && (
        <input className="t srch" type="search" placeholder={`Search ${K.title.toLowerCase()}…`} aria-label="Search"
          value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      {list.length === 0 && <div className="empty">{rows.length ? 'Nothing found.' : `No ${K.title.toLowerCase()} yet. Tap ＋ Add ${K.one}.`}</div>}
      {list.map((r) => (
        <div key={r.id} className={`row${r.active ? '' : ' off'}`}>
          <button className="main" onClick={() => openEdit(r)}>
            {r.main}{r.isNew && <span className="tag">New – from salesman</span>}
            <small>{r.sub}</small>
          </button>
          <button className="edb" onClick={() => openEdit(r)} aria-label={`Edit ${r.main}`}>✎ Edit</button>
          <label className="sw" title="Active / Inactive">
            <input type="checkbox" checked={r.active} disabled={pending} aria-label={`${r.main} active`}
              onChange={(e) => toggle(r.id, e.target.checked)} />
            <span />
          </label>
        </div>
      ))}

      {editing && (
        <Sheet
          title={`${editing.id ? 'Edit' : 'Add'} ${K.one}`}
          sub="Fields with * are required"
          onClose={() => setEditing(null)}
          footer={<>
            {err && <span className="err" role="alert">{err}</span>}
            <button className="btn ghost bkb" onClick={() => setEditing(null)}><BackArrow />Back</button>
            <button className="btn" onClick={save} disabled={pending}>{pending ? 'Saving…' : '✔ Save'}</button>
          </>}
        >
          <div className="g2">
            {K.fields.map((f, i) => {
              const id = `e-${f.key}`;
              const label = <label htmlFor={id}>{f.label}{f.required ? ' *' : ''}</label>;
              if (f.type === 'route') {
                return (
                  <div className="fld" key={f.key}>{label}
                    <select id={id} className="t" value={editing.values[f.key]} onChange={(e) => set(f.key, e.target.value)}>
                      <option value="">Choose…</option>
                      {routes.filter((r) => r.active || r.id === editing.values[f.key]).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </div>
                );
              }
              const numeric = f.type === 'num' || f.type === 'pin' || f.type === 'phone';
              return (
                <div className="fld" key={f.key}>
                  {f.type === 'pin' ? <label htmlFor={id}>{f.label}{editing.id ? ' (leave empty to keep it)' : ' *'}</label> : label}
                  <input id={id} className="t" value={editing.values[f.key] ?? ''} autoFocus={i === 0}
                    inputMode={numeric ? 'numeric' : undefined} maxLength={f.type === 'pin' ? 4 : undefined}
                    type={f.type === 'phone' ? 'tel' : 'text'} autoComplete="off"
                    onChange={(e) => set(f.key, e.target.value)} />
                </div>
              );
            })}
          </div>

          {kind === 'routes' && (
            <>
              <h4>{TA.shopsOnRoute}</h4>
              {shops.filter((x) => x.active).map((x) => {
                const on = editing.shopIds.includes(x.id);
                const elsewhere = x.route_id && x.route_id !== editing.id && !on ? ` · now on ${routeName.get(x.route_id) ?? 'another route'}` : '';
                return (
                  <label key={x.id} className="chk">
                    <input type="checkbox" checked={on}
                      onChange={(e) => setEditing((ed) => ed && ({
                        ...ed, shopIds: e.target.checked ? [...ed.shopIds, x.id] : ed.shopIds.filter((s) => s !== x.id),
                      }))} />
                    <span>{x.name} <small>· {x.area}{elsewhere}</small></span>
                  </label>
                );
              })}
            </>
          )}
          {kind === 'reasons' && <p className="warn">Salesmen pick from the switched-on reasons at End of day. Old expenses keep their reason.</p>}
          {kind === 'items' && editing.id && <p className="warn">A new price applies to trips created from today. Old trips keep their price.</p>}
          {kind === 'shops' && editing.isNew && <p className="warn">Added by a salesman on the road. Saving marks it as checked.</p>}
          {kind === 'shops' && editing.id && (
            <ShopPayments key={editing.id} shopId={editing.id} onBalance={(b) => set('balance', String(b))} />
          )}
          {kind === 'salesmen' && editing.id && <p className="warn">Changing the phone number also needs a new PIN (the login uses both).</p>}
        </Sheet>
      )}
      {toast}
    </>
  );
}
