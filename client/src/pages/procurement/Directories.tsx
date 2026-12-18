import {
  type Supplier,
  type Material,
  type Data,
  type Line,
  edit,
  money,
  siteName,
  date,
} from './types';
import { type Open, num, site, materialForm, supplierForm } from './forms';
import { Badge, Button, Card, CardContent, StatusPill } from '@/components';
import { cn } from '@/lib/utils';

type Props = { open: Open; d: Data };

function Actions({ item, open }: { item: Material | Supplier; open: Open }) {
  const type = 'bins' in item ? 'material' : 'supplier';
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          'bins' in item ? materialForm(open, item) : supplierForm(open, item)
        }
      >
        Edit
      </Button>
      {[item.active ? 'deactivate' : 'activate', 'delete'].map((state) => (
        <Button
          key={state}
          size="sm"
          variant={state === 'delete' ? 'softDestructive' : 'ghost'}
          onClick={() =>
            open({
              title: state + ' ' + item.name + '?',
              hint:
                state === 'delete'
                  ? 'Only unused records can be removed.'
                  : 'Existing transactions remain available.',
              command: { action: 'directory', type, state, ...edit(item) },
            })
          }
        >
          {state[0].toUpperCase() + state.slice(1)}
        </Button>
      ))}
    </div>
  );
}

export function SupplierCard({ s, open, d }: Props & { s: Supplier }) {
  return (
    <Card>
      <CardContent className="pt-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <b className="font-display text-base font-bold text-foreground">
            {s.name}
          </b>
          <StatusPill status={s.active ? 'Active' : 'Inactive'} />
        </div>
        <div className="text-xs text-muted-foreground space-y-0.5">
          <p>
            {s.contact} · {s.phone} · {s.email}
          </p>
          <p>{s.address}</p>
        </div>
        <div className="space-y-1 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs">
          {s.offers.length === 0 && (
            <p className="text-muted-foreground">No material offers yet.</p>
          )}
          {s.offers.map((o) => {
            const m = d.materials.find((mat) => mat._id === o.material);
            return (
              <p key={o.material} className="text-foreground">
                <span className="font-semibold">{m?.name}</span> ·{' '}
                {money(o.price)}/{m?.unit} · {o.lead} days · MOQ {o.minimum} ·{' '}
                {o.available} available
              </p>
            );
          })}
        </div>
        <Actions item={s} open={open} />
      </CardContent>
    </Card>
  );
}

export function MaterialCard({ m, open, d }: Props & { m: Material }) {
  return (
    <Card>
      <CardContent className="pt-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <b className="font-display text-base font-bold text-foreground">
              {m.name} · {money(m.price)}/{m.unit}
            </b>
            <p className="text-xs text-muted-foreground">
              Minimum {m.minimum} {m.unit} · Suppliers:{' '}
              {d.suppliers
                .filter((s) => s.offers.some((o) => o.material === m._id))
                .map((s) => s.name)
                .join(', ') || 'No mappings'}
            </p>
          </div>
          <StatusPill status={m.active ? 'Active' : 'Inactive'} />
        </div>

        <div className="space-y-1.5">
          {m.bins
            .filter((b) => d.sites.includes(b.site))
            .map((b) => {
              const low = b.onHand - b.reserved < m.minimum;
              return (
                <div
                  key={b.site}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
                    low
                      ? 'border-amber-300 bg-amber-50/70 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200'
                      : 'border-border/70 bg-muted/30 text-foreground',
                  )}
                >
                  <span className="font-semibold">{siteName(b.site)}</span>
                  <span className="tabular-nums">
                    {b.onHand} on hand · {b.reserved} reserved ·{' '}
                    <strong>{b.onHand - b.reserved} available</strong>
                  </span>
                </div>
              );
            })}
        </div>

        {m.active && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                open({
                  title: 'Adjust ' + m.name,
                  hint:
                    'Enter a positive or negative change in ' + m.unit + '.',
                  command: { action: 'adjust', material: m._id },
                  fields: [
                    site(d),
                    { name: 'delta', label: 'Quantity change', kind: 'delta' },
                    { name: 'reason', label: 'Reason' },
                  ],
                })
              }
            >
              Adjust stock
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                open({
                  title: 'Reserve ' + m.name,
                  command: { action: 'hold', material: m._id },
                  fields: [
                    site(d),
                    num('quantity', 'Quantity in ' + m.unit),
                    { name: 'reason', label: 'Purpose' },
                  ],
                })
              }
            >
              Reserve raw stock
            </Button>
          </div>
        )}

        {d.holds
          .filter((h) => h.material === m._id)
          .map((h) => (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs"
              key={h._id}
            >
              <span>
                {siteName(h.site)} · {h.reserved} {m.unit} · {h.reference}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  open({
                    title: 'Release reservation?',
                    hint: h.reference,
                    command: { action: 'unhold', id: h._id },
                  })
                }
              >
                Release hold
              </Button>
            </div>
          ))}

        <Actions item={m} open={open} />
      </CardContent>
    </Card>
  );
}

export function Mill({ open, d, offset }: Props & { offset: number }) {
  function ingredients(rows: Line[]) {
    return rows
      .map((i) => {
        const m = d.materials.find((x) => x._id === i.material);
        return m?.name + ' × ' + i.quantity + ' ' + m?.unit;
      })
      .join(' · ');
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Production uses Bengaluru stock. Replenishment needs come from the
        inventory predictor.
      </p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {d.products.map((p) => {
          const bom = d.formulas.find((f) => f.sku === p.sku);
          return (
            <Card key={p.sku}>
              <CardContent className="pt-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <b className="font-display text-base font-bold text-foreground">
                      {p.sku} · {p.available} available
                    </b>
                    <p className="text-xs text-muted-foreground">
                      {p.risk} · Suggested production {p.needed} reams
                    </p>
                  </div>
                  <Badge variant={p.needed > 0 ? 'warning' : 'success'}>
                    {p.risk}
                  </Badge>
                </div>
                <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  {bom
                    ? 'Per ream · ' + ingredients(bom.inputs)
                    : 'No bill of materials'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      open({
                        title: 'Bill of materials · ' + p.sku,
                        command: {
                          action: 'formula',
                          sku: p.sku,
                          version: bom?.__v,
                        },
                        rows: { key: 'inputs', values: bom?.inputs ?? [] },
                      })
                    }
                  >
                    {bom ? 'Edit' : 'Define'} BOM
                  </Button>
                  {bom && (
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() =>
                        open({
                          title: 'Reserve batch · ' + p.sku,
                          hint: ingredients(bom.inputs) + ' per ream',
                          command: {
                            action: 'reserve',
                            sku: p.sku,
                            version: bom.__v,
                          },
                          fields: [
                            num('quantity', 'Output in reams', p.needed || 1),
                          ],
                        })
                      }
                    >
                      Reserve batch
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="space-y-3">
        <h3 className="font-display text-lg font-bold">Production batches</h3>
        {!d.batches.length && (
          <p className="text-sm text-muted-foreground">No batches yet.</p>
        )}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {d.batches.slice(offset, offset + 10).map((b) => (
            <Card key={b._id}>
              <CardContent className="pt-5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <b className="font-display text-base font-bold text-foreground">
                    {b.sku} · {b.quantity} reams · {b.status}
                  </b>
                  <StatusPill status={b.status} />
                </div>
                <code className="block font-mono text-[11px] text-muted-foreground">
                  {date(b.createdAt)} · {b._id}
                </code>
                <p className="text-xs text-muted-foreground">
                  {ingredients(b.inputs)}
                </p>
                {!!b.waste.length && (
                  <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    Extra waste · {ingredients(b.waste)}
                  </p>
                )}
                {b.status === 'Reserved' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() =>
                        open({
                          title: 'Complete batch',
                          hint:
                            'Consume reserved inputs and post ' +
                            b.quantity +
                            ' reams. Record any additional material lost as waste.',
                          command: { action: 'complete', id: b._id },
                          rows: { key: 'waste', values: [] },
                        })
                      }
                    >
                      Complete batch
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        open({
                          title: 'Cancel batch and release inputs?',
                          command: { action: 'release', id: b._id },
                        })
                      }
                    >
                      Release
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
