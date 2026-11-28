import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import mongoose from "mongoose";

import { config, isProduction } from "./config.js";
import { HttpError } from "./lib/http.js";
import { requireAuth } from "./middleware/auth.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { examsRouter, questionsRouter } from "./modules/exams/exams.routes.js";
import { gradesRouter, questionGradesRouter } from "./modules/grading/grading.routes.js";
import { rubricsRouter } from "./modules/rubrics/rubrics.routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/exams", requireAuth, examsRouter);
  app.use("/api/questions", requireAuth, questionsRouter, rubricsRouter, questionGradesRouter);
  app.use("/api/grades", requireAuth, gradesRouter);

  app.use((_req, _res, next) => next(new HttpError(404, "Route not found")));

  // Express 5 forwards errors thrown in async handlers here.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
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
