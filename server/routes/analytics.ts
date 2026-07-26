import { Router } from "express";
import { supabase } from "../lib/db";
import { ingestVisit, computeStatsOverview } from "../services/analytics.service";

const router = Router();

// POST /api/track — ingest a visit beacon (pageview or duration). Best-effort.
router.post("/track", async (req, res) => {
  try {
    await ingestVisit(supabase, req.body, req.headers as Record<string, any>);
  } catch { /* analytics must never break anything */ }
  res.status(204).end();
});

// GET /api/stats/overview?range=day|week|month|all — aggregated dashboard data.
router.get("/stats/overview", async (req, res) => {
  const data = await computeStatsOverview(supabase, String(req.query.range || "week"));
  res.setHeader("Cache-Control", "no-store");
  res.json({ success: true, data });
});

export const analyticsRouter = router;
