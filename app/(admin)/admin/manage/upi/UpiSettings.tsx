'use client';
import { useState, useTransition } from 'react';
import { useToast } from '@/components/ui/Toast';
import { UpiQr } from '@/components/ui/UpiQr';
import { isUpiId, upiPayLink } from '@/lib/upi';
import { saveUpi } from '../actions';

/** Admin sets where shops pay by UPI. The salesman's GPay box shows a QR to this UPI ID. */
export function UpiSettings(p: { upiId: string; upiName: string }) {
  const [upiId, setUpiId] = useState(p.upiId);
  const [upiName, setUpiName] = useState(p.upiName);
  const [err, setErr] = useState('');
  const [pending, startTransition] = useTransition();
  const [toast, showToast] = useToast();
  const id = upiId.trim();

  function save() {
    // Quick check here; the server and the database check again.
    if (id && !isUpiId(id)) { setErr('Enter the full UPI ID, e.g. 9445529655@okaxis. A phone number alone is not a UPI ID.'); return; }
    setErr('');
    startTransition(async () => {
      const res = await saveUpi({ upi_id: upiId, upi_name: upiName });
      if (res.error) { setErr(res.error); return; }
      showToast(id ? 'Saved. Salesmen see the new QR on their next shop.' : 'Saved. No QR is shown now.');
    });
  }

  return (
    <>
      <p className="warn">When a salesman types a GPay amount at a shop, the app shows a UPI QR with that amount.
        The shop scans it with GPay, PhonePe, Paytm or any UPI app and the money comes to this UPI ID.
        Leave the UPI ID empty to show no QR. Every change is kept in the audit log.</p>
      <div className="g2">
        <div className="fld">
          <label htmlFor="upi-id">UPI ID</label>
          <input id="upi-id" className="t" value={upiId} placeholder="9445529655@okaxis" autoComplete="off"
            autoCapitalize="none" spellCheck={false} maxLength={100} onChange={(e) => { setErr(''); setUpiId(e.target.value); }} />
        </div>
        <div className="fld">
          <label htmlFor="upi-name">Name shown in the UPI app</label>
          <input id="upi-name" className="t" value={upiName} autoComplete="off" maxLength={50}
            onChange={(e) => setUpiName(e.target.value)} />
        </div>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn" style={{ width: '100%', margin: '12px 0' }} onClick={save} disabled={pending}>
        {pending ? 'Saving…' : '✔ Save'}
      </button>

      {/* Scan this with your own phone to check the UPI ID before the salesmen use it. */}
      {isUpiId(id) && (
        <div className="upi">
          <p>Test: scan and pay ₹1 to check</p>
          <UpiQr value={upiPayLink({ id, name: upiName.trim() || id }, 1, 'Test')} label="Test UPI QR ₹1" />
          <small>{upiName.trim() && <>{upiName.trim()}<br /></>}{id}</small>
        </div>
      )}
      {toast}
    </>
  );
}
