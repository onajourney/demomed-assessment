import { ageRisk, bloodPressureRisk, temperatureRisk } from "./scoring.ts";
import { isPatientId, isRecord, type Patient } from "./validation.ts";

export type Alerts = {
  high_risk_patients: string[];
  fever_patients: string[];
  data_quality_issues: string[];
};

export function analyze(patients: Patient[]) {
  const alerts: Alerts = {
    high_risk_patients: [],
    fever_patients: [],
    data_quality_issues: [],
  };
  const invalid = { blood_pressure: 0, temperature: 0, age: 0 };

  for (const patient of patients) {
    const id = patient.patient_id;
    const bp = bloodPressureRisk(patient.blood_pressure);
    const temp = temperatureRisk(patient.temperature);
    const age = ageRisk(patient.age);

    if (bp.score + temp.score + age.score >= 4) alerts.high_risk_patients.push(id);
    if (temp.score > 0) alerts.fever_patients.push(id);
    if (!bp.valid || !temp.valid || !age.valid) alerts.data_quality_issues.push(id);

    if (!bp.valid) invalid.blood_pressure++;
    if (!temp.valid) invalid.temperature++;
    if (!age.valid) invalid.age++;
  }

  for (const ids of Object.values(alerts)) ids.sort();
  return { alerts, invalid };
}

// The saved file is a new input boundary. Check it before spending an attempt.
export function assertAlerts(value: unknown): asserts value is Alerts {
  const fields = ["high_risk_patients", "fever_patients", "data_quality_issues"] as const;
  if (!isRecord(value) || Object.keys(value).length !== fields.length) {
    throw new Error("Expected exactly three alert lists.");
  }
  for (const field of fields) {
    const list = value[field];
    if (!Array.isArray(list) || !list.every(isPatientId) || new Set(list).size !== list.length) {
      throw new Error("Expected unique patient IDs in " + field + ".");
    }
  }
}
