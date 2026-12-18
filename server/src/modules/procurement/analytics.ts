import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { demo, totals, type Purchase } from './models.js';
const vector = z.array(z.number().finite()).length(5);
const metrics = z.object({
  n: z.number(),
  accuracy: z.number(),
  auc: z.number(),
  precision: z.number(),
  recall: z.number(),
  brier: z.number(),
});
const spec = z.object({
  version: z.string(),
  features: z.array(z.string()).length(5),
  synthetic: z.literal(true),
  mean: vector,
  weights: vector,
  scale: vector.refine((x) => x.every((n) => n > 0)),
  intercept: z.number(),
  train: z.number(),
  validation: metrics,
  test: metrics,
  validationFrom: z.string(),
  testFrom: z.string(),
});
function load() {
  try {
    return spec.parse(
      JSON.parse(readFileSync(join(__dirname, 'late-model.json'), 'utf8')),
    );
  } catch {
    return null;
  }
}
const predictor = load();
export const modelInfo = (synthetic = demo()) =>
  synthetic && predictor ? predictor : null;
type History = Pick<
  Purchase,
  | 'status'
  | 'due'
  | 'closedAt'
  | 'receipts'
  | 'quantity'
  | 'material'
  | 'price'
  | 'payments'
>;
const day = 86400000;
const late = (po: History) =>
  +(po.receipts.at(-1)?.at ?? po.closedAt!) > +po.due;
export function risk(
  po: Pick<Purchase, 'approvedAt' | 'due' | 'lead' | 'quantity'>,
  history: History[],
  now = new Date(),
  synthetic = demo(),
) {
  const when = po.approvedAt ?? now;
  const past = history.filter((h) => h.closedAt && h.closedAt < when);
  const rate = (past.filter(late).length + 1) / (past.length + 3);
  const slack = (+po.due - +when) / day - po.lead;
  const month = when.getUTCMonth() + 1;
  const rain = month >= 6 && month <= 9;
  const model = modelInfo(synthetic);
  if (model) {
    const features = [
      rate,
      po.lead,
      slack,
      Math.log(po.quantity),
      Number(rain),
    ];
    const factors = features.map((x, i) => ({
      name: model.features[i],
      value: ((x - model.mean[i]) / model.scale[i]) * model.weights[i],
    }));
    const logit = factors.reduce((s, f) => s + f.value, model.intercept);
    return {
      percent: Math.round(100 / (1 + Math.exp(-logit))),
      method: 'Synthetic logistic regression',
      factors: factors
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
        .slice(0, 3)
        .map((f) => f.name + (f.value > 0 ? ' ↑' : ' ↓')),
    };
  }
  return {
    percent: Math.round(
      Math.max(5, Math.min(95, 100 * rate - 6 * slack + (rain ? 8 : 0))),
    ),
    method: 'Rule-based estimate',
    factors: [
      past.length
        ? 'Prior late rate ' + Math.round(rate * 100) + '%'
        : 'No completed history',
      slack.toFixed(1) + ' days slack',
      rain ? 'Monsoon allowance' : 'Standard season',
    ],
  };
}
export function score(rows: History[], benchmarks: Map<string, number>) {
  if (!rows.length) return null;
  // Average item ratios instead of summing quantities in incompatible units.
  let acceptance = 0,
    supplied = 0,
    competitive = 0;
  for (const po of rows) {
    const t = totals(po);
    acceptance += t.accepted / Math.max(1, t.received);
    supplied += t.received / po.quantity;
    competitive += Math.min(
      1,
      (benchmarks.get(po.material) ?? po.price) / po.price,
    );
  }
  const onTime = 1 - rows.filter(late).length / rows.length,
    quality = acceptance / rows.length,
    fulfillment = supplied / rows.length,
    price = competitive / rows.length;
  const pct = (x: number) => Math.round(1000 * x) / 10;
  return {
    count: rows.length,
    onTime: pct(onTime),
    quality: pct(quality),
    fulfillment: pct(fulfillment),
    price: pct(price),
    total: pct(
      0.35 * onTime + 0.3 * quality + 0.2 * fulfillment + 0.15 * price,
    ),
  };
}
