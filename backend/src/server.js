import "./config/env.js";
import http from "http";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { initTerminalWS } from "./ws/terminal.ws.js";
import projectRoutes from "./routes/project.routes.js";
import userRoutes from "./routes/user.js";
import { dockerService } from "./services/docker.service.js";
import { sessionCleanupService } from "./services/session-cleanup.service.js";
import cookieParser from "cookie-parser";
import errorHandler from "./middleware/errorHandler.js";


const app = express();
const server = http.createServer(app);

// ===============================
// Middleware
// ===============================
app.use(helmet());
app.use(
  cors({
    origin: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());
app.use(morgan("dev"));

app.get("/health", (req, res) => {
  res.json({ status: "OK", message: "Web IDE backend running" });
});

app.use("/api/projects", projectRoutes);
app.use("/api/v1", userRoutes);

app.use(errorHandler);

const DEFAULT_PORT = 5000;
const FALLBACK_PORT = 5001;
const PORT = process.env.PORT ? Number(process.env.PORT) : DEFAULT_PORT;
const MONGO_URI =
  process.env.MONGO_URI || "mongodb://127.0.0.1:27017/neweditor";

function listen(serverPort) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(serverPort, () => {
      server.off("error", reject);
      console.log(`🚀 Server running on port ${serverPort}`);
      resolve(serverPort);
    });
  });
}

async function startServer() {
  try {
    await mongoose.connect(MONGO_URI);
    console.log("✅ MongoDB connected");

    sessionCleanupService.start();

    try {
      await listen(PORT);
    } catch (error) {
      if (error.code === "EADDRINUSE") {
        console.warn(
          `⚠️ Port ${PORT} is already in use. Falling back to ${FALLBACK_PORT}.`,
        );
        await listen(FALLBACK_PORT);
      } else {
        throw error;
      }
    }

    initTerminalWS(server);

    dockerService
      .ensureImages()
      .catch((err) =>
        console.error("⚠️ Background Docker image verification error:", err.message),
      );
  } catch (error) {
    console.error("❌ Server startup failed:", error.message);
    process.exit(1);
  }
}

startServer();
