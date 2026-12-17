export const DAY = 86400000;
export function indiaDay(ms: number) {
  return new Date(ms + 19800000).toISOString().slice(0, 10);
}
export function forecast(
  demand: number[],
  available: number,
  incoming: number,
  lead: number,
  now: number,
) {
  const mean = (n: number) => {
    const tail = demand.slice(-n);
    return tail.length ? tail.reduce((a, b) => a + b, 0) / tail.length : 0;
  };
  const week = mean(7),
    fortnight = mean(14);
  const daily = (week + fortnight) / 2;
  const safety = Math.ceil(daily * 2);
  const reorder = Math.ceil(daily * lead) + safety;
  const coverage = daily ? available / daily : null;
  const stockout = coverage === null ? null : indiaDay(now + coverage * DAY);
  const position = available + incoming;
  const daysToOrder = daily
    ? Math.max(0, Math.floor((position - reorder) / daily))
    : null;
  const risk = !demand.length
    ? 'Unknown'
    : !daily
      ? 'No demand'
      : available <= daily * lead
        ? 'Critical'
        : available <= reorder
          ? 'Low stock'
          : 'Healthy';
  // Buy a further week of cover. Only one open transfer per lane and SKU.
  const needed =
    daily && position <= reorder
      ? Math.ceil(daily * (lead + 7)) + safety - position
      : 0;
  return {
    week,
    fortnight,
    daily,
    safety,
    reorder,
    coverage,
    stockout,
    risk,
    needed,
    lead,
    daysToOrder,
  };
}
