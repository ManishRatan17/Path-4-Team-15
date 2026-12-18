export type RecordId = { _id: string; __v: number };
type Directory = RecordId & { name: string; active: boolean };
export type Offer = {
  material: string;
  available: number;
  lead: number;
  minimum: number;
  price: number;
};
type Score = {
  count: number;
  total: number;
  onTime: number;
  quality: number;
  price: number;
  fulfillment: number;
};
export type Supplier = Directory & {
  phone: string;
  email: string;
  address: string;
  contact: string;
  offers: Offer[];
  score: Score | null;
  trend: (number | null)[];
};
export type Material = Directory & {
  price: number;
  unit: string;
  minimum: number;
  bins: { site: string; onHand: number; reserved: number }[];
};
export type Line = { material: string; quantity: number };
type Risk = { method: string; percent: number; factors: string[] };
type Receipt = RecordId & {
  at: string;
  reference: string;
  received: number;
  inspection?: {
    accepted: number;
    damaged: number;
    rejected: number;
    at: string;
  };
};
export type Order = RecordId & {
  site: string;
  price: number;
  quantity: number;
  material: string;
  materialName: string;
  supplier: string;
  supplierName: string;
  due: string;
  approvedAt?: string;
  createdAt: string;
  closedAt?: string;
  reason?: string;
  status: string;
  accepted: number;
  received: number;
  outstanding: number;
  paid: number;
  receipts: Receipt[];
  payments: { amount: number; at: string; reference: string }[];
  risk: Risk | null;
};
type Metrics = {
  n: number;
  auc: number;
  accuracy: number;
  precision: number;
  recall: number;
  brier: number;
};
export type Data = {
  synthetic: boolean;
  hasSynthetic:boolean;
  model: null | {
    version: string;
    train: number;
    test: Metrics;
    validation: Metrics;
  };
  months: string[];
  suppliers: Supplier[];
  materials: Material[];
  sites: string[];
  selected?: string;
  qualified: (Offer & {
    supplier: string;
    name: string;
    rank: number;
    quantity: number;
    reliability: number | null;
  })[];
  products: { sku: string; available: number; needed: number; risk: string }[];
  formulas: (RecordId & { sku: string; inputs: Line[] })[];
  batches: (RecordId & {
    sku: string;
    inputs: Line[];
    waste: Line[];
    status: string;
    quantity: number;
    createdAt: string;
  })[];
  movements: {
    _id: string;
    actor: string;
    material: string;
    site: string;
    kind: string;
    at: string;
    quantity: number;
    reserved: number;
    reference: string;
  }[];
  orders: Order[];
  count: number;
  movementCount: number;
  holds: {
    _id: string;
    material: string;
    site: string;
    reserved: number;
    reference: string;
  }[];
  summary: {
    count: number;
    overdue: number;
    open: number;
    drafts: number;
    inspections: number;
    outstanding: number;
    trend: (number | null)[];
    alerts: (Risk & {
      id: string;
      name: string;
      overdue: boolean;
      due: string;
    })[];
  };
};
export const money = (paise: number) =>
  (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
export const edit = (item?: RecordId) =>
  item ? { id: item._id, version: item.__v } : {};
export const siteName = (site: string) =>
  site === 'Sriperumbudur' ? 'Chennai' : site;
