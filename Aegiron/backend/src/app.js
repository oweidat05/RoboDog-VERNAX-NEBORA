import "dotenv/config";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { authRouter } from "./routes/auth.routes.js";
import { isSmtpConfigured } from "./utils/email.js";
import cookieParser from "cookie-parser";
import { robotRouter } from "./routes/robot.routes.js";
const frontendOrigin = process.env.FRONTEND_ORIGIN?.trim();

if (!frontendOrigin) {
  throw new Error("FRONTEND_ORIGIN is required.");
}


const allowedOrigins = [frontendOrigin, "http://localhost:5500", "http://127.0.0.1:5500"];

export const app = express();
// Frontend runs on another origin/port (e.g. :5500). Default Helmet CORP
// "same-origin" blocks the browser from reading API responses across ports.
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  }),
);
const defaultJson = express.json({ limit: "100kb" });
app.use((request, response, next) => {
  // These exact upload routes defer body parsing until after their existing access guards.
  // Every other API route retains the existing 100 KiB JSON limit.
  const snapshotUpload = request.method === "POST"
    && /^\/api\/robots\/[^/]+\/detections\/[^/]+\/snapshot\/?$/i.test(request.path);
  const slamUpload = request.method === "POST"
    && /^\/api\/robots\/[^/]+\/slam\/maps\/?$/i.test(request.path);
  return snapshotUpload || slamUpload ? next() : defaultJson(request, response, next);
});
app.use(cookieParser());
app.use("/api/auth", authRouter);
app.use("/api/robots", robotRouter);
app.get("/api/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "aegiron-backend",
    timestamp: new Date().toISOString(),
    mail: {
      delivery: isSmtpConfigured() ? "smtp" : "dev-file",
    },
  });
});
app.use((_request, response) => {
  response.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found.",
    },
  });
});
// Only these known parser categories can enter the log. Error objects may
// contain request bodies, credentials, or values from the database.
const requestErrorTypes = new Set([
  "entity.parse.failed",
  "entity.too.large",
  "encoding.unsupported",
  "charset.unsupported",
  "request.aborted",
  "request.size.invalid",
]);

app.use((error, _request, response, _next) => {
  const statusCode =
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
      ? error.status
      : 500;

  console.error("Unhandled application error:", {
    status: statusCode,
    category: requestErrorTypes.has(error.type)
      ? error.type
      : statusCode >= 500 ? "application" : "request",
    responseStarted: response.headersSent,
  });

  if (response.headersSent) {
    // A response already in flight cannot be replaced with a JSON error.
    response.destroy();
    return;
  }

  response.status(statusCode).json({
    error: {
      code:
        statusCode >= 500
          ? "INTERNAL_SERVER_ERROR"
          : "REQUEST_ERROR",
      message:
        statusCode >= 500
          ? "An unexpected error occurred."
          : "The request could not be processed.",
    },
  });
});
