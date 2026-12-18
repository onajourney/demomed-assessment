import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { analyze, assertAlerts } from "./alerts.ts";
import { getPatients, submitAlerts } from "./api.ts";

export async function run(command: string | undefined, apiKey: string | undefined, dir = "output") {
  const key = apiKey?.trim();
  if (!key || key === "YOUR_API_KEY") {
    throw new Error("Set DEMOMED_API_KEY in the environment or .env first.");
  }

  const path = join(dir, "alerts.json");
  if (command === "analyze") {
    // A failed refresh must not leave a previously generated file ready to submit.
    await rm(path, { force: true });
    const patients = await getPatients(key);
    const { alerts, invalid } = analyze(patients);
    await mkdir(dir, { recursive: true });
    await writeFile(path, JSON.stringify(alerts, null, 2) + "\n", { mode: 0o600 });

    console.log(`Patients: ${patients.length}`);
    console.log(`High risk: ${alerts.high_risk_patients.length}`);
    console.log(`Fever: ${alerts.fever_patients.length}`);
    console.log(`Data quality issues: ${alerts.data_quality_issues.length}`);
    console.log("Invalid fields:", invalid);
    console.log(`Review ${path} before running npm run submit.`);
    return;
  }

  if (command === "submit") {
    const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") throw new Error("No pending alerts. Run npm run analyze first.");
      throw error;
    });
    const alerts: unknown = JSON.parse(text);
    assertAlerts(alerts);
    // Claim this file before sending, even if the server's reply never arrives.
    await rename(path, join(dir, "attempted.json"));
    const result = await submitAlerts(key, alerts);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  throw new Error("Use npm run analyze or npm run submit.");
}

if (import.meta.main) {
  run(process.argv[2], process.env.DEMOMED_API_KEY).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Unexpected failure.");
    process.exitCode = 1;
  });
}
