import { accountsCollection, ordersCollection, productsCollection, refundRequestsCollection } from "../db/collections.js";
import { FULFILLMENT_STATUS, ORDER_KINDS, PAID_STATUSES, ORDER_STATUS, REFUND_REQUEST_STATUS } from "../../../shared/constants.js";
import { integer } from "../lib/validate.js";
import { readAllSettings } from "./settings.js";
import { environment } from "./paypal.js";

/**
 * The numbers on the admin Overview tab, all from the orders collection.
 *
 * Revenue counts what was captured, less what was refunded, by the day the
 * capture happened. Only the store's current currency is counted; orders in
 * a currency the store used before are left out of the totals rather than
 * added up as if they were the same money.
 */
export async function salesOverview(query) {
  const days = integer(query.days, "days", { min: 7, max: 365, fallback: 30 });
  const { store } = await readAllSettings();
  const since = new Date(Date.now() - days * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const orders = await ordersCollection();
  const env = await environment();
  // Only the environment the shop runs in now, so sandbox tests do not show up as revenue once live.
  const paid = { status: { $in: [...PAID_STATUSES, ORDER_STATUS.REFUNDED] }, currency: store.currency, capturedAt: { $gte: since }, "paypal.environment": env };

  const [daily, topProducts, totals, recent, toShip, openRefunds, products, accounts] = await Promise.all([
    orders
      .aggregate([
        { $match: paid },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$capturedAt" } },
            sales: { $sum: { $cond: [{ $eq: ["$kind", ORDER_KINDS.PURCHASE] }, "$total", 0] } },
            donations: { $sum: { $cond: [{ $eq: ["$kind", ORDER_KINDS.DONATION] }, "$total", 0] } },
            refunds: { $sum: { $ifNull: ["$refundedTotal", 0] } },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    orders
      .aggregate([
        { $match: { ...paid, kind: ORDER_KINDS.PURCHASE } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.productId",
            name: { $last: "$items.name" },
            units: { $sum: "$items.quantity" },
            revenue: { $sum: { $multiply: ["$items.unitPrice", "$items.quantity"] } },
          },
        },
        { $sort: { revenue: -1 } },
        { $limit: 8 },
      ])
      .toArray(),
    orders
      .aggregate([
        { $match: paid },
        {
          $group: {
            _id: null,
            gross: { $sum: "$total" },
            refunds: { $sum: { $ifNull: ["$refundedTotal", 0] } },
            fees: { $sum: { $ifNull: ["$paypal.fee", 0] } },
            orders: { $sum: { $cond: [{ $eq: ["$kind", ORDER_KINDS.PURCHASE] }, 1, 0] } },
            donations: { $sum: { $cond: [{ $eq: ["$kind", ORDER_KINDS.DONATION] }, 1, 0] } },
          },
        },
      ])
      .toArray(),
    orders
      .find({ status: { $ne: ORDER_STATUS.CREATED } })
      .sort({ createdAt: -1 })
      .limit(8)
      .project({ number: 1, kind: 1, status: 1, total: 1, currency: 1, createdAt: 1, "buyer.name": 1 })
      .toArray(),
    orders.countDocuments({ status: { $in: PAID_STATUSES }, "fulfillment.status": FULFILLMENT_STATUS.UNFULFILLED }),
    (await refundRequestsCollection()).countDocuments({ status: REFUND_REQUEST_STATUS.OPEN }),
    (await productsCollection()).countDocuments({ active: true }),
    (await accountsCollection()).estimatedDocumentCount(),
  ]);

  // Fill in days with no sales, so the chart does not skip them.
  const byDay = new Map(daily.map((d) => [d._id, d]));
  const series = [];
  for (let i = 0; i <= days; i += 1) {
    const key = new Date(since.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    if (key > new Date().toISOString().slice(0, 10)) break;
    const d = byDay.get(key);
    series.push({ day: key, sales: d?.sales ?? 0, donations: d?.donations ?? 0, refunds: d?.refunds ?? 0, orders: d?.orders ?? 0 });
  }

  const t = totals[0] ?? { gross: 0, refunds: 0, fees: 0, orders: 0, donations: 0 };
  return {
    currency: store.currency,
    environment: env,
    days,
    totals: { gross: t.gross, refunds: t.refunds, fees: t.fees, net: t.gross - t.refunds - t.fees, orders: t.orders, donations: t.donations },
    series,
    topProducts: topProducts.map((p) => ({ productId: p._id?.toString() ?? null, name: p.name, units: p.units, revenue: p.revenue })),
    recent: recent.map((o) => ({ number: o.number, kind: o.kind, status: o.status, total: o.total, currency: o.currency, createdAt: o.createdAt, buyer: o.buyer?.name ?? "" })),
    queues: { toShip, openRefunds },
    counts: { products, accounts },
  };
}
