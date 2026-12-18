import { type Data, type Order, date, money, siteName, edit } from './types';
import { type Open, num, draft } from './forms';
import { Button, Card, CardContent, StatusPill } from '@/components';
import { cn } from '@/lib/utils';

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
    <Card>
      <CardContent className="pt-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <b className="font-display text-base font-bold text-foreground">
            {o.supplierName} · {o.materialName}
          </b>
          <StatusPill status={o.status} />
        </div>

        <code className="block font-mono text-[11px] text-muted-foreground">
          {o._id}
        </code>

        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            {siteName(o.site)} · {o.quantity} {unit} × {money(o.price)} · Due{' '}
            {date(o.due)}
          </p>
          <p>
            Received {o.received} · Accepted {o.accepted} · Paid{' '}
            {money(o.paid)} · Outstanding{' '}
            <b className="text-foreground">{money(o.outstanding)}</b>
          </p>
        </div>

        {o.risk && (
          <p
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium',
              o.risk.percent >= 50
                ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-muted/50 text-muted-foreground',
            )}
          >
            Late risk {o.risk.percent}% · {o.risk.method} ·{' '}
            {o.risk.factors.join(' / ')}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {o.status === 'Draft' && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => draft(open, d, o)}
              >
                Edit draft
              </Button>
              <Button
                size="sm"
                variant="accent"
                onClick={() =>
                  open({
                    title: 'Approve order',
                    hint,
                    command: { action: 'approve', ...edit(o) },
                  })
                }
              >
                Approve
              </Button>
            </>
          )}
          {['Approved', 'Partial'].includes(o.status) && (
            <Button
              size="sm"
              variant="accent"
              onClick={() =>
                open({
                  title: 'Record goods receipt',
                  hint: 'Receiving stock leaves it in quarantine until inspected.',
                  command: { action: 'receive', id: o._id },
                  fields: [
                    { ...reference, label: 'Delivery note' },
                    num(
                      'received',
                      'Received ' + unit,
                      o.quantity - o.received,
                    ),
                  ],
                })
              }
            >
              Receive goods
            </Button>
          )}
          {['Draft', 'Approved', 'Partial'].includes(o.status) && !pending && (
            <Button
              size="sm"
              variant="softDestructive"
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
            </Button>
          )}
          {o.status === 'Partial' && !pending && (
            <Button
              size="sm"
              variant="outline"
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
            </Button>
          )}
          {o.outstanding > 0 && (
            <Button
              size="sm"
              variant="default"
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
            </Button>
          )}
        </div>

        {o.receipts
          .filter((r) => !r.inspection)
          .map((r) => (
            <Button
              key={r._id}
              size="sm"
              variant="accent"
              className="w-full"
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
            </Button>
          ))}

        <details className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-semibold text-foreground">
            Procurement history
          </summary>
          <div className="mt-2 space-y-1 text-muted-foreground">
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
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
