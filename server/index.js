import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import db from "./db.js";
import authRouter from "./auth.js";
import productsRouter from "./products.js";
import salesRouter from "./sales.js";
import reportsRouter from "./reports.js";
import { requireAuth } from "./middleware.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());

app.get("/api/ping", (req, res) => res.json({ ok: true }));

app.get("/api/health", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT COUNT(*) AS businesses FROM businesses");
    res.json({ ok: true, database: "connected", businesses: rows[0].businesses });
  } catch (err) {
    res.status(500).json({ ok: false, database: "error", code: err.code });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/products", productsRouter);
app.use("/api/sales", salesRouter);
app.use("/api/reports", reportsRouter);
app.get("/api/me", requireAuth, (req, res) => res.json({ auth: req.auth }));

app.use(express.static(path.join(__dirname, "../public")));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Server running on port " + PORT));