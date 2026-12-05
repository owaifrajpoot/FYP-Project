import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import multer from "multer";

import { config, isProduction } from "./config.js";
import { currentPause, usageToday } from "./lib/aiState.js";
import { HttpError } from "./lib/http.js";
import { requireAuth, requireRole } from "./middleware/auth.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { examsRouter, questionsRouter } from "./modules/exams/exams.routes.js";
import { gradesRouter } from "./modules/grading/grading.routes.js";
import { resultsRouter } from "./modules/results/results.routes.js";
import { rubricsRouter } from "./modules/rubrics/rubrics.routes.js";
import { examScriptsRouter, scriptsRouter } from "./modules/scripts/scripts.routes.js";
import { getSettings } from "./modules/settings/settings.model.js";
import { aiClient } from "./services/aiClient.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "5mb" }));
  app.use(cookieParser());

  app.get("/api/health", async (_req, res) => {
    const ai = await aiClient.health();
    res.json({
      status: "ok",
      db: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
      ai: ai ? { status: ai.status, provider: ai.provider, model: ai.model } : null,
    });
  });

  /** For the banner every signed-in page shows: is AI work paused by the provider's limit? */
  app.get("/api/ai-status", requireAuth, async (_req, res) => {
    const [pause, usage, ai, settings] = await Promise.all([
      currentPause(),
      usageToday(),
      aiClient.health(),
      getSettings(),
    ]);
    res.json({
      reachable: Boolean(ai),
      provider: ai?.provider ?? null,
      model: ai?.model ?? null,
      paused: pause ? { until: pause.pausedUntil, daily: pause.daily } : null,
      today: usage,
      defaultSplitMode: settings.defaultSplitMode ?? "cover",
    });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/exams", requireAuth, examsRouter, examScriptsRouter);
  app.use("/api/questions", requireAuth, questionsRouter, rubricsRouter);
  app.use("/api/grades", requireAuth, gradesRouter);
  app.use("/api/admin", requireAuth, requireRole("admin"), adminRouter);
  app.use("/api", requireAuth, scriptsRouter, resultsRouter);

  app.use((_req, _res, next) => next(new HttpError(404, "Route not found")));

  // Express 5 forwards errors thrown in async handlers here.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    if (err instanceof multer.MulterError) {
      const message =
        err.code === "LIMIT_FILE_SIZE" ? `The file is larger than ${config.MAX_UPLOAD_MB} MB` : `Upload failed: ${err.message}`;
      res.status(400).json({ error: message });
      return;
    }
    if (err instanceof mongoose.Error.ValidationError) {
      res.status(400).json({ error: "Invalid data", details: err.errors });
      return;
    }
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ error: "Request body is not valid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: isProduction ? "Internal server error" : String(err) });
  });

  return app;
}
