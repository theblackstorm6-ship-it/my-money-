import { loadEnv } from "vite";
import { validateTrialConfig } from "./trial-config.mjs";
try {
  validateTrialConfig(
    loadEnv("production", process.cwd(), ""),
    process.argv.includes("--allow-unconfigured"),
  );
  console.log(
    "Frontend environment check passed. This does not verify backend connectivity.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
