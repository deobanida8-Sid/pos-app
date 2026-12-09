import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import db from "./db.js";

const router = Router();

function makeToken(user) {
  return jwt.sign(
    { userId: user.id, businessId: user.business_id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "30d" }
  );
}

// Create a business account + owner login
router.post("/register", async (req, res) => {
  const { businessName, name, email, password } = req.body || {};
  if (!businessName || !name || !email || !password) {
    return res.status(400).json({ error: "All fields are required." });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }

  const cleanEmail = email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    const [existing] = await conn.query("SELECT id FROM users WHERE email = ?", [cleanEmail]);
    if (existing.length) {
      return res.status(409).json({ error: "That email is already registered." });
    }

    const businessId = randomUUID();
    const userId = randomUUID();
    const hash = await bcrypt.hash(password, 10);

    await conn.beginTransaction();
    await conn.query("INSERT INTO businesses (id, name) VALUES (?, ?)", [businessId, businessName.trim()]);
    await conn.query(
      "INSERT INTO users (id, business_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, 'owner')",
      [userId, businessId, name.trim(), cleanEmail, hash]
    );
    await conn.commit();

    const user = { id: userId, business_id: businessId, role: "owner" };
    res.status(201).json({
      token: makeToken(user),
      user: { id: userId, name: name.trim(), email: cleanEmail, role: "owner" },
      business: { id: businessId, name: businessName.trim() },
    });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  } finally {
    conn.release();
  }
});

// Log in
router.post("/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  try {
    const [rows] = await db.query(
      `SELECT u.id, u.business_id, u.name, u.email, u.role, u.password_hash, b.name AS business_name
       FROM users u JOIN businesses b ON b.id = u.business_id
       WHERE u.email = ?`,
      [email.trim().toLowerCase()]
    );
    const user = rows[0];
    const ok = user && (await bcrypt.compare(password, user.password_hash));
    if (!ok) {
      return res.status(401).json({ error: "Wrong email or password." });
    }

    res.json({
      token: makeToken(user),
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      business: { id: user.business_id, name: user.business_name },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

export default router;