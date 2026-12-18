import { expect, it } from "vitest";
import { analyze, assertAlerts } from "../src/alerts.ts";

it("computes the two examples in the brief and distinguishes totals 3 and 4", () => {
  const { alerts, invalid } = analyze([
    { patient_id: "DEMO001", blood_pressure: "120/80", temperature: 98.6, age: 45 },
    { patient_id: "DEMO002", blood_pressure: "140/90", temperature: 99.2, age: 67 },
    { patient_id: "DEMO003", blood_pressure: "130/78", temperature: "99.6", age: "40" },
    { patient_id: "DEMO004", blood_pressure: "118/78", temperature: 99.6, age: 39 },
  ]);
  expect(alerts).toEqual({
    high_risk_patients: ["DEMO002", "DEMO003"],
    fever_patients: ["DEMO003", "DEMO004"],
    data_quality_issues: [],
  });
  expect(invalid).toEqual({ blood_pressure: 0, temperature: 0, age: 0 });
});

it("keeps valid points, sorts IDs, and counts each patient once per applicable list", () => {
  const { alerts, invalid } = analyze([
    { patient_id: "Z", blood_pressure: "150/", temperature: 101, age: 66 }, // 0 + 2 + 2
    { patient_id: "A" },
    { patient_id: "B", blood_pressure: "142/72", age: 65 }, // 3 + 0 + 1
  ]);
  expect(alerts).toEqual({
    high_risk_patients: ["B", "Z"],
    fever_patients: ["Z"],
    data_quality_issues: ["A", "B", "Z"],
  });
  expect(invalid).toEqual({ blood_pressure: 2, temperature: 2, age: 1 });
  expect(() => assertAlerts(alerts)).not.toThrow();
});

it("rejects invalid payloads before submission", () => {
  const { alerts } = analyze([]);
  for (const input of [
    null, {}, { ...alerts, extra: [] }, { ...alerts, fever_patients: ["A", "A"] },
    { ...alerts, data_quality_issues: [" "] }, { ...alerts, high_risk_patients: [13] },
  ]) {
    expect(() => assertAlerts(input)).toThrow();
  }
});
