import { Router } from "express";
import db from "./db.js";
import { requireAuth } from "./middleware.js";

const router = Router();
router.use(requireAuth);

// The Philippines is UTC+8 with no daylight saving time
const OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LOW_STOCK_LIMIT = 5;

function manilaDayStart(date = new Date()) {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - OFFSET_MS);
}

function manilaMonthStart(date = new Date()) {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  const first = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return new Date(first - OFFSET_MS);
}

async function totalsSince(businessId, since) {
  const [[sales]] = await db.query(
    "SELECT COUNT(*) AS sales, COALESCE(SUM(total), 0) AS revenue FROM sales WHERE business_id = ? AND sold_at >= ?",
    [businessId, since]
  );
  const [[items]] = await db.query(
    `SELECT COALESCE(SUM(si.quantity), 0) AS items
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.business_id = ? AND s.sold_at >= ?`,
    [businessId, since]
  );
  return {
    sales: Number(sales.sales),
    revenue: Number(sales.revenue),
    items: Number(items.items),
  };
}

router.get("/dashboard", async (req, res) => {
  const businessId = req.auth.businessId;
  const todayStart = manilaDayStart();
  const monthStart = manilaMonthStart();
  const weekStart = new Date(todayStart.getTime() - 6 * DAY_MS);

  try {
    const [today, month, dailyRows, topRows, lowRows] = await Promise.all([
      totalsSince(businessId, todayStart),
      totalsSince(businessId, monthStart),
      db.query(
        `SELECT DATE_FORMAT(DATE_ADD(sold_at, INTERVAL 8 HOUR), '%Y-%m-%d') AS day,
                COUNT(*) AS sales, SUM(total) AS revenue
         FROM sales WHERE business_id = ? AND sold_at >= ?
         GROUP BY day ORDER BY day`,
        [businessId, weekStart]
      ),
      db.query(
        `SELECT p.name, SUM(si.quantity) AS quantity, SUM(si.quantity * si.unit_price) AS revenue
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         JOIN products p ON p.id = si.product_id
         WHERE s.business_id = ? AND s.sold_at >= ?
         GROUP BY p.id, p.name
         ORDER BY quantity DESC LIMIT 5`,
        [businessId, monthStart]
      ),
      db.query(
        "SELECT id, name, stock FROM products WHERE business_id = ? AND stock <= ? ORDER BY stock ASC, name LIMIT 20",
        [businessId, LOW_STOCK_LIMIT]
      ),
    ]);

    // Fill in days with no sales so the chart always shows 7 days
    const byDay = new Map(dailyRows[0].map((r) => [r.day, r]));
    const last7days = [];
    for (let i = 0; i < 7; i++) {
      const dayStart = new Date(weekStart.getTime() + i * DAY_MS);
      const label = new Date(dayStart.getTime() + OFFSET_MS).toISOString().slice(0, 10);
      const row = byDay.get(label);
      last7days.push({
        date: label,
        sales: row ? Number(row.sales) : 0,
        revenue: row ? Number(row.revenue) : 0,
      });
    }

    res.json({
      today,
      month,
      last7days,
      topProducts: topRows[0].map((r) => ({
        name: r.name,
        quantity: Number(r.quantity),
        revenue: Number(r.revenue),
      })),
      lowStock: lowRows[0],
      lowStockLimit: LOW_STOCK_LIMIT,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load the dashboard." });
  }
});

export default router;