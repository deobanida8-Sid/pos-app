import { Router } from "express";
import { randomUUID } from "crypto";
import db from "./db.js";
import { requireAuth } from "./middleware.js";

const router = Router();
router.use(requireAuth);

function clean(body) {
  const name = String(body.name || "").trim();
  const barcode = body.barcode ? String(body.barcode).trim() : null;
  const price = Number(body.price);
  const cost = body.cost === undefined || body.cost === "" ? 0 : Number(body.cost);
  const stock = body.stock === undefined || body.stock === "" ? 0 : parseInt(body.stock, 10);

  if (!name) return { error: "Product name is required." };
  if (!Number.isFinite(price) || price < 0) return { error: "Enter a valid price." };
  if (!Number.isFinite(cost) || cost < 0) return { error: "Enter a valid cost." };
  if (!Number.isInteger(stock) || stock < 0) return { error: "Stock must be a whole number, 0 or more." };
  return { name, barcode, price, cost, stock };
}

// List this business's products
router.get("/", async (req, res) => {
  const [rows] = await db.query(
    "SELECT id, name, barcode, price, cost, stock, updated_at FROM products WHERE business_id = ? ORDER BY name",
    [req.auth.businessId]
  );
  res.json(rows.map((r) => ({ ...r, price: Number(r.price), cost: Number(r.cost) })));
});

// Add a product
router.post("/", async (req, res) => {
  const p = clean(req.body || {});
  if (p.error) return res.status(400).json({ error: p.error });

  const id = randomUUID();
  await db.query(
    "INSERT INTO products (id, business_id, name, barcode, price, cost, stock) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, req.auth.businessId, p.name, p.barcode, p.price, p.cost, p.stock]
  );
  res.status(201).json({ id, ...p });
});

// Edit a product
router.put("/:id", async (req, res) => {
  const p = clean(req.body || {});
  if (p.error) return res.status(400).json({ error: p.error });

  const [result] = await db.query(
    "UPDATE products SET name = ?, barcode = ?, price = ?, cost = ?, stock = ? WHERE id = ? AND business_id = ?",
    [p.name, p.barcode, p.price, p.cost, p.stock, req.params.id, req.auth.businessId]
  );
  if (!result.affectedRows) return res.status(404).json({ error: "Product not found." });
  res.json({ id: req.params.id, ...p });
});

// Add stock
router.post("/:id/restock", async (req, res) => {
  const qty = parseInt(req.body?.quantity, 10);
  if (!Number.isInteger(qty) || qty <= 0) {
    return res.status(400).json({ error: "Enter a quantity greater than 0." });
  }

  const [result] = await db.query(
    "UPDATE products SET stock = stock + ? WHERE id = ? AND business_id = ?",
    [qty, req.params.id, req.auth.businessId]
  );
  if (!result.affectedRows) return res.status(404).json({ error: "Product not found." });

  const [rows] = await db.query(
    "SELECT stock FROM products WHERE id = ? AND business_id = ?",
    [req.params.id, req.auth.businessId]
  );
  res.json({ id: req.params.id, stock: rows[0].stock });
});

export default router;