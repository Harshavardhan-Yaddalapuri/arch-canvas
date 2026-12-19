import express from "express";
import { Pool } from "pg";

const app = express();
const pool = new Pool();

app.get("/health", async (_req, res) => {
  await pool.query("select 1");
  await fetch("https://api.stripe.com/v1/charges");
  res.end("ok");
});
