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
type Props = { open: Open; d: Data };
function Actions({ item, open }: { item: Material | Supplier; open: Open }) {
  const type = 'bins' in item ? 'material' : 'supplier';
  return (
    <div className="actions">
      <button
        onClick={() =>
          'bins' in item ? materialForm(open, item) : supplierForm(open, item)
        }
      >
        Edit
      </button>
      {[item.active ? 'deactivate' : 'activate', 'delete'].map((state) => (
        <button
          key={state}
          className="quiet"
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
        </button>
      ))}
    </div>
  );
}
export function SupplierCard({ s, open, d }: Props & { s: Supplier }) {
  return (
    <article>
      <div className="row">
        <b>{s.name}</b>
        <span className="badge">{s.active ? 'Active' : 'Inactive'}</span>
      </div>
      <p>
        {s.contact} · {s.phone} · {s.email}
      </p>
      <p>{s.address}</p>
      {s.offers.length === 0 && <p>No material offers yet.</p>}
      {s.offers.map((o) => {
        const m = d.materials.find((m) => m._id === o.material);
        return (
          <p key={o.material}>
            {m?.name} · {money(o.price)}/{m?.unit} · {o.lead} days · MOQ{' '}
            {o.minimum} · {o.available} available
          </p>
        );
      })}
      <Actions item={s} open={open} />
    </article>
  );
}
export function MaterialCard({ m, open, d }: Props & { m: Material }) {
  return (
    <article>
      <div className="row">
        <b>
          {m.name} · {money(m.price)}/{m.unit}
        </b>
        <span>
          {m.active ? 'Active' : 'Inactive'} · Minimum {m.minimum} {m.unit}
        </span>
      </div>
      <p>
        Suppliers ·{' '}
        {d.suppliers
          .filter((s) => s.offers.some((o) => o.material === m._id))
          .map((s) => s.name)
          .join(', ') || 'No mappings'}
      </p>
      {m.bins
        .filter((b) => d.sites.includes(b.site))
        .map((b) => (
          <p
            key={b.site}
            className={b.onHand - b.reserved < m.minimum ? 'warn' : ''}
          >
            {siteName(b.site)} · {b.onHand} on hand · {b.reserved} reserved ·{' '}
            {b.onHand - b.reserved} available
          </p>
        ))}
      {m.active && (
        <button
          className="quiet"
          onClick={() =>
            open({
              title: 'Adjust ' + m.name,
              hint: 'Enter a positive or negative change in ' + m.unit + '.',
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
        </button>
      )}
      {m.active && (
        <button
          className="quiet"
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
        </button>
      )}
      {d.holds
        .filter((h) => h.material === m._id)
        .map((h) => (
          <div className="row" key={h._id}>
            <span>
              {siteName(h.site)} · {h.reserved} {m.unit} · {h.reference}
            </span>
            <button
              onClick={() =>
                open({
                  title: 'Release reservation?',
                  hint: h.reference,
                  command: { action: 'unhold', id: h._id },
                })
              }
            >
              Release hold
            </button>
          </div>
        ))}
      <Actions item={m} open={open} />
    </article>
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
    <>
      <p>
        Production uses Bengaluru stock. Replenishment needs come from the
        inventory predictor.
      </p>
      {d.products.map((p) => {
        const bom = d.formulas.find((f) => f.sku === p.sku);
        return (
          <article key={p.sku}>
            <b>
              {p.sku} · {p.available} available
            </b>
            <p>
              {p.risk} · Suggested production {p.needed} reams
            </p>
            <p>
              {bom
                ? 'Per ream · ' + ingredients(bom.inputs)
                : 'No bill of materials'}
            </p>
            <div className="actions">
              <button
                className="quiet"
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
              </button>
              {bom && (
                <button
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
                </button>
              )}
            </div>
          </article>
        );
      })}
      <h3>Production batches</h3>
      {!d.batches.length && <p>No batches yet.</p>}
      {d.batches.slice(offset, offset + 10).map((b) => (
        <article key={b._id}>
          <b>
            {b.sku} · {b.quantity} reams · {b.status}
          </b>
          <code>
            {date(b.createdAt)} · {b._id}
          </code>
          <p>{ingredients(b.inputs)}</p>
          {!!b.waste.length && <p>Extra waste · {ingredients(b.waste)}</p>}
          {b.status === 'Reserved' && (
            <div className="actions">
              <button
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
              </button>
              <button
                className="quiet"
                onClick={() =>
                  open({
                    title: 'Cancel batch and release inputs?',
                    command: { action: 'release', id: b._id },
                  })
                }
              >
                Release
              </button>
            </div>
          )}
        </article>
      ))}
    </>
  );
}
