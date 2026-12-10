import { defineConfig } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const storage = mkdtempSync(join(tmpdir(), "mailpilot-browser-"));
process.on("exit", () => {
  try { rmSync(storage, { recursive: true, force: true }); }
  catch { /* Windows may hold files briefly as test servers stop. */ }
});
const python = process.env.MAILPILOT_TEST_PYTHON ?? "python";
const origin = "http://localhost:3100";
const backend = "http://127.0.0.1:8100";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  use: {
    baseURL: origin,
    channel: process.env.MAILPILOT_BROWSER_CHANNEL || undefined,
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 960 },
  },
  webServer: [
    {
      command: '"' + python + '" -m alembic upgrade head && "' + python + '" -m uvicorn app.main:app --host 127.0.0.1 --port 8100 --no-access-log',
      cwd: "../backend",
      url: backend + "/api/health",
      env: {
        APP_ENV: "development", FRONTEND_URL: origin, MAIL_SANDBOX: "true",
        DATABASE_URL: "sqlite:///" + join(storage, "mailpilot.db").replaceAll("\\", "/"),
        STORAGE_PATH: join(storage, "private"), STORAGE_BUCKET: "", SECRET_KEY: "mailpilot-ui-tests-only-key",
      },
    },
    {
      command: "npm run dev -- --port 3100",
      url: origin,
      env: { BACKEND_URL: backend, NEXT_TELEMETRY_DISABLED: "1" },
      timeout: 90_000,
    },
  ],
});
