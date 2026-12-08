import express from "express";

const app = express();
app.use(express.json());

app.get("/", (req, res) => res.send("POS app is running!"));
app.get("/api/ping", (req, res) => res.json({ ok: true }));

app.listen(process.env.PORT || 3000, () => {
  console.log("Server running on port 3000");
});