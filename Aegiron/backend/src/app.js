import "dotenv/config";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { authRouter } from "./routes/auth.routes.js";
import cookieParser from "cookie-parser";
import { robotRouter } from "./routes/robot.routes.js";
const frontendOrigin = process.env.FRONTEND_ORIGIN?.trim();

if (!frontendOrigin) {
  throw new Error("FRONTEND_ORIGIN is required.");
}


const allowedOrigins = [frontendOrigin, "http://localhost:5500", "http://127.0.0.1:5500"];

export const app = express();
app.use(helmet());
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
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use("/api/auth", authRouter);
app.use("/api/robots", robotRouter);
app.get("/api/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "aegiron-backend",
    timestamp: new Date().toISOString(),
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
app.use((error, _request, response, next) => {
  console.error("Unhandled application error:", error);

  if (response.headersSent) {
    next(error);
    return;
  }

  const statusCode =
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
      ? error.status
      : 500;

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