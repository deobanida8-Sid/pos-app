import express from "express";
import db from "./db.js";

const app = express();
app.use(express.json());

app.get("/", (req, res) => res.send("POS app is running!"));
app.get("/api/ping", (req, res) => res.json({ ok: true }));

// Checks the database connection and that the tables exist
app.get("/api/health", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT COUNT(*) AS businesses FROM businesses");
    res.json({ ok: true, database: "connected", businesses: rows[0].businesses });
  } catch (err) {
    res.status(500).json({ ok: false, database: "error", code: err.code });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Server running on port " + PORT));