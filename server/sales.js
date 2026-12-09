import { Router } from "express";
import { randomUUID } from "crypto";
import db from "./db.js";
import { requireAuth } from "./middleware.js";

const router = Router();
router.use(requireAuth);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METHODS = ["cash", "gcash", "maya", "card", "other"];

// Record a sale
router.post("/", async (req, res) => {
  const { id, items, paymentMethod, soldAt, offline } = req.body || {};
  const businessId = req.auth.businessId;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Add at least one item." });
  }

  const wanted = new Map();
  for (const it of items) {
    const qty = parseInt(it.quantity, 10);
    if (!it.productId || !Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: "Each item needs a product and a quantity above 0." });
    }
    wanted.set(it.productId, (wanted.get(it.productId) || 0) + qty);
  }

  const method = METHODS.includes(paymentMethod) ? paymentMethod : "cash";
  const saleId = id && UUID.test(id) ? id : randomUUID();
  const when = soldAt ? new Date(soldAt) : new Date();
  if (isNaN(when.getTime())) {
    return res.status(400).json({ error: "Invalid sale date." });
  }

  const conn = await db.getConnection();
  try {
    // If this sale was already saved (for example, a retry), don't save it twice
    const [dupe] = await conn.query("SELECT business_id, total FROM sales WHERE id = ?", [saleId]);
    if (dupe.length) {
      if (dupe[0].business_id !== businessId) {
        return res.status(409).json({ error: "Sale ID conflict." });
      }
      return res.json({ id: saleId, total: Number(dupe[0].total), duplicate: true });
    }

    await conn.beginTransaction();

    const ids = [...wanted.keys()];
    const [products] = await conn.query(
      "SELECT id, name, price, stock FROM products WHERE business_id = ? AND id IN (?) FOR UPDATE",
      [businessId, ids]
    );
    if (products.length !== ids.length) {
      await conn.rollback();
      return res.status(400).json({ error: "One of the products was not found." });
    }

    let total = 0;
    for (const p of products) {
      const qty = wanted.get(p.id);
      // A sale made offline already happened, so it is accepted even if stock is short
      if (p.stock < qty && offline !== true) {
        await conn.rollback();
        return res.status(409).json({ error: "Not enough stock for " + p.name + " (" + p.stock + " left)." });
      }
      total += Number(p.price) * qty;
    }
    total = Math.round(total * 100) / 100;

    await conn.query(
      "INSERT INTO sales (id, business_id, user_id, total, payment_method, sold_at) VALUES (?, ?, ?, ?, ?, ?)",
      [saleId, businessId, req.auth.userId, total, method, when]
    );

    for (const p of products) {
      const qty = wanted.get(p.id);
      await conn.query(
        "INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)",
        [randomUUID(), saleId, p.id, qty, p.price]
      );
      await conn.query(
        "UPDATE products SET stock = stock - ? WHERE id = ? AND business_id = ?",
        [qty, p.id, businessId]
      );
    }

    await conn.commit();
    res.status(201).json({ id: saleId, total, paymentMethod: method });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: "Could not save the sale. Please try again." });
  } finally {
    conn.release();
  }
});

// Recent sales
router.get("/", async (req, res) => {
  const [rows] = await db.query(
    "SELECT id, total, payment_method, sold_at FROM sales WHERE business_id = ? ORDER BY sold_at DESC LIMIT 20",
    [req.auth.businessId]
  );
  res.json(rows.map((r) => ({ ...r, total: Number(r.total) })));
});

export default router;