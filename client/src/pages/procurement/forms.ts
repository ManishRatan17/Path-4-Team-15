import {
  type Supplier,
  type Material,
  type Data,
  type Offer,
  type Line,
  type Order,
  edit,
  siteName,
} from './types';
export type Field = {
  name: string;
  label: string;
  value?: string | number;
  kind?: 'number' | 'money' | 'email' | 'date' | 'delta';
  choices?: [string, string][];
};
export type EditorSpec = {
  title: string;
  hint?: string;
  command: Record<string, unknown>;
  fields?: Field[];
  rows?: { key: 'offers' | 'inputs' | 'waste'; values: Line[] | Offer[] };
};
export type Open = (spec: EditorSpec) => void;
export const num = (name: string, label: string, value?: number): Field => ({
  name,
  label,
  value,
  kind: 'number',
});
export const price = (value?: number): Field => ({
  name: 'price',
  label: 'Unit price (₹)',
  kind: 'money',
  value: value ? value / 100 : undefined,
});
export const site = (data: Data, value = 'Bengaluru'): Field => ({
  name: 'site',
  label: 'Warehouse',
  choices: data.sites.map((s) => [s, siteName(s)]),
  value,
});
export function supplierForm(open: Open, s?: Supplier) {
  open({
    title: s ? 'Edit supplier' : 'New supplier',
    hint: 'Map each raw material to its current price, delivery terms and available capacity.',
    command: { action: 'supplier', ...edit(s) },
    fields: [
      { name: 'name', label: 'Supplier name', value: s?.name },
      { name: 'contact', label: 'Contact person', value: s?.contact },
      { name: 'phone', label: 'Phone', value: s?.phone },
      { name: 'email', kind: 'email', label: 'Email', value: s?.email },
      { name: 'address', label: 'Address', value: s?.address },
    ],
    rows: { key: 'offers', values: s?.offers ?? [] },
  });
}
export function materialForm(open: Open, m?: Material) {
  open({
    title: m ? 'Edit raw material' : 'New raw material',
    hint: 'Use whole base units. Set a reference price for comparing supplier offers. The unit is fixed after creation.',
    command: { action: 'material', ...edit(m) },
    fields: [
      { name: 'name', label: 'Material name', value: m?.name },
      {
        name: 'unit',
        label: 'Base unit',
        choices: (m ? [m.unit] : ['kg', 'g', 'L', 'mL', 'tonne', 'piece']).map(
          (u) => [u, u],
        ),
        value: m?.unit ?? 'kg',
      },
      num('minimum', 'Minimum per warehouse', m?.minimum),
      price(m?.price),
    ],
  });
}
export function draft(
  open: Open,
  d: Data,
  order?: Order,
  choice?: Offer & { supplier: string; quantity: number },
  warehouse?: string,
) {
  const value = order ?? choice;
  const offer = d.suppliers
    .find((s) => s._id === value?.supplier)
    ?.offers.find((o) => o.material === value?.material);
  open({
    title: order ? 'Edit draft' : 'New purchase order',
    hint: 'Select a qualified supplier and its raw material. Drafts need separate admin approval.',
    command: { action: 'draft', ...edit(order) },
    fields: [
      {
        name: 'supplier',
        label: 'Supplier',
        value: value?.supplier,
        choices: d.suppliers
          .filter((s) => s.active)
          .map((s) => [s._id, s.name]),
      },
      {
        name: 'material',
        label: 'Raw material',
        value: value?.material,
        choices: d.materials
          .filter((m) => m.active)
          .map((m) => [m._id, m.name + ' · ' + m.unit]),
      },
      site(d, order?.site ?? warehouse),
      num('quantity', 'Order quantity', value?.quantity),
      price(value?.price),
      {
        name: 'due',
        kind: 'date',
        label: 'Deliver by (IST)',
        value: new Date(
          order?.due ?? Date.now() + (offer?.lead ?? 7) * 86400000,
        ).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
      },
    ],
  });
}
