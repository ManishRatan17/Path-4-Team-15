import { type Data, type Order, date, money, siteName, edit } from './types';
import { type Open, num, draft } from './forms';
export function PurchaseCard({
  o,
  d,
  open,
}: {
  o: Order;
  d: Data;
  open: Open;
}) {
  const unit = d.materials.find((m) => m._id === o.material)?.unit;
  const hint =
    o.supplierName +
    ' · ' +
    o.quantity +
    ' ' +
    unit +
    ' ' +
    o.materialName +
    ' · ' +
    money(o.price * o.quantity);
  const pending = o.receipts.some((r) => !r.inspection);
  const reference = { name: 'reference', label: 'Unique reference' };
  return (
    <article>
      <div className="row">
        <b>
          {o.supplierName} · {o.materialName}
        </b>
        <span className="badge">{o.status}</span>
      </div>
      <code>{o._id}</code>
      <p>
        {siteName(o.site)} · {o.quantity} {unit} × {money(o.price)} · Due{' '}
        {date(o.due)}
      </p>
      <p>
        Received {o.received} · Accepted {o.accepted} · Paid {money(o.paid)} ·
        Outstanding <b>{money(o.outstanding)}</b>
      </p>
      {o.risk && (
        <p className={o.risk.percent >= 50 ? 'warn' : 'muted'}>
          Late risk {o.risk.percent}% · {o.risk.method} ·{' '}
          {o.risk.factors.join(' / ')}
        </p>
      )}
      <div className="actions">
        {o.status === 'Draft' && (
          <>
            <button className="quiet" onClick={() => draft(open, d, o)}>
              Edit draft
            </button>
            <button
              onClick={() =>
                open({
                  title: 'Approve order',
                  hint,
                  command: { action: 'approve', ...edit(o) },
                })
              }
            >
              Approve
            </button>
          </>
        )}
        {['Approved', 'Partial'].includes(o.status) && (
          <button
            onClick={() =>
              open({
                title: 'Record goods receipt',
                hint: 'Receiving stock leaves it in quarantine until inspected.',
                command: { action: 'receive', id: o._id },
                fields: [
                  { ...reference, label: 'Delivery note' },
                  num('received', 'Received ' + unit, o.quantity - o.received),
                ],
              })
            }
          >
            Receive goods
          </button>
        )}
        {['Draft', 'Approved', 'Partial'].includes(o.status) && !pending && (
          <button
            className="quiet"
            onClick={() =>
              open({
                title: 'Cancel remaining order',
                hint: 'Accepted stock and balances will be retained.',
                command: { action: 'cancel', ...edit(o) },
                fields: [{ name: 'reason', label: 'Reason' }],
              })
            }
          >
            Cancel PO
          </button>
        )}
        {o.status === 'Partial' && !pending && (
          <button
            className="quiet"
            onClick={() =>
              open({
                title: 'Close with a short delivery?',
                hint: 'The unfilled remainder will reduce the supplier fulfillment score. Existing stock and invoices stay on record.',
                command: { action: 'closeShort', ...edit(o) },
                fields: [{ name: 'reason', label: 'Reason' }],
              })
            }
          >
            Close short
          </button>
        )}
        {o.outstanding > 0 && (
          <button
            onClick={() =>
              open({
                title: 'Record payment',
                hint: 'Ledger entry only. No money will be transferred.',
                command: { action: 'pay', id: o._id },
                fields: [
                  {
                    name: 'amount',
                    label: 'Payment (₹)',
                    kind: 'money',
                    value: o.outstanding / 100,
                  },
                  reference,
                ],
              })
            }
          >
            Record payment
          </button>
        )}
      </div>
      {o.receipts
        .filter((r) => !r.inspection)
        .map((r) => (
          <button
            key={r._id}
            onClick={() =>
              open({
                title: 'Inspect ' + r.reference,
                hint:
                  'Account for all ' +
                  r.received +
                  ' ' +
                  unit +
                  '. Damaged units are separate from rejected units.',
                command: { action: 'inspect', id: o._id, receipt: r._id },
                fields: [
                  num('accepted', 'Accepted', r.received),
                  num('rejected', 'Rejected', 0),
                  num('damaged', 'Damaged', 0),
                ],
              })
            }
          >
            Inspect {r.reference} · {r.received} {unit}
          </button>
        ))}
      <details>
        <summary>Procurement history</summary>
        <p>
          Drafted {date(o.createdAt)}{' '}
          {o.approvedAt && ' · Approved ' + date(o.approvedAt)}
        </p>
        {o.receipts.map((r) => (
          <p key={r._id}>
            {date(r.at)} · {r.reference} · Received {r.received}
            {r.inspection
              ? ' · Inspected ' +
                date(r.inspection.at) +
                ' · Accepted ' +
                r.inspection.accepted +
                ' / rejected ' +
                r.inspection.rejected +
                ' / damaged ' +
                r.inspection.damaged
              : ' · Pending inspection'}
          </p>
        ))}
        {o.closedAt && (
          <p>
            {o.status} {date(o.closedAt)} {o.reason}
          </p>
        )}
        {o.payments.map((p) => (
          <p key={p.reference}>
            {date(p.at)} · {p.reference} · Paid {money(p.amount)}
          </p>
        ))}
      </details>
    </article>
  );
}
