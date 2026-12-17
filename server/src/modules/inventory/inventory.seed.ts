import { Product } from './inventory.model.js';
import { sites } from './inventory.schema.js';
import { DAY } from './inventory.forecast.js';

export async function seedInventory() {
  const now = Date.now();
  for (const [size, gsm, levels, rates] of [
    ['A4', 80, [3400, 90, 820], [48, 38, 25]],
    ['A4', 70, [2500, 610, 205], [42, 24, 33]],
    ['A3', 100, [1200, 320, 310], [18, 12, 9]],
    ['A5', 90, [850, 230, 190], [13, 0, 6]],
  ] as const) {
    const movements = sites.flatMap((site, index) => {
      const sales = Array.from({ length: 14 }, (_, n) => ({
        site,
        kind: 'sale',
        actor: 'Demo',
        simulated: true,
        at: new Date(now - (13 - n) * DAY),
        quantity: Math.round(
          rates[index] *
            [1, 0.8, 1.15, 1.2, 1.05, 0.9, 0.7][n % 7] *
            (n >= 7 ? 1.12 : 1),
        ),
      }));
      return [
        {
          site,
          kind: 'opening',
          actor: 'Demo',
          simulated: true,
          at: new Date(now - 13 * DAY),
          quantity:
            levels[index] + sales.reduce((sum, m) => sum + m.quantity, 0),
        },
        ...sales.filter((m) => m.quantity),
      ];
    });
    await Product.updateOne(
      { _id: size + '-' + gsm },
      {
        $setOnInsert: {
          size,
          gsm,
          simulated: true,
          movements,
          shipments: [],
          __v: 0,
        },
      },
      { upsert: true },
    );
  }
}
