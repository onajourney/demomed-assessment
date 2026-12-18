import { describe, expect, it } from "vitest";
import { analyze } from "../src/alerts.ts";
import { ageRisk, bloodPressureRisk, temperatureRisk } from "../src/scoring.ts";

describe("blood pressure", () => {
  it.each([
    ["119/79", 0], ["120/79", 1], ["129/79", 1], ["130/79", 2],
    ["139/79", 2], ["140/79", 3], ["119/80", 2], ["119/89", 2],
    ["119/90", 3], ["120/80", 2], ["135/95", 3], ["150/85", 3],
    [" 128 / 75 ", 1],
  ])("%s scores %i", (reading, score) => {
    expect(bloodPressureRisk(reading)).toEqual({ valid: true, score });
  });

  it("matches the higher of the two independently classified readings", () => {
    for (let s = 90; s <= 180; s++) {
      const systolic = [120, 130, 140].filter(cutoff => s >= cutoff).length;
      for (let d = 50; d <= 120; d++) {
        const diastolic = d < 80 ? 0 : d < 90 ? 2 : 3;
        const reading = `${s}/${d}`;
        expect(bloodPressureRisk(reading).score, reading).toBe(Math.max(systolic, diastolic));
      }
    }
  });
});

describe("temperature", () => {
  it.each([
    [99.5, 0], [99.55, 0], [99.6, 1], [100.9, 1], [100.95, 1],
    [101, 2], [" 101.0 ", 2],
  ])("%s scores %i", (reading, score) => {
    expect(temperatureRisk(reading)).toEqual({ valid: true, score });
  });
});

describe("age", () => {
  it.each([
    [39, 0], [40, 1], [65, 1], [66, 2], [" 65 ", 1], [0, 0],
  ])("%s scores %i", (years, score) => {
    expect(ageRisk(years)).toEqual({ valid: true, score });
  });
});

const missingOrMalformed = [null, undefined, "", " ", false, true, {}, [], NaN, Infinity];
const validPatient = { patient_id: "A", blood_pressure: "118/78", temperature: 98.6, age: 30 };

for (const [field, scoreRisk, examples] of [
  ["blood_pressure", bloodPressureRisk, ["150/", "/90", "INVALID", "N/A", "115", "125/80/90", "120/82mm", " /90", 140]],
  ["temperature", temperatureRisk, ["TEMP_ERROR", "invalid", "101F", "0x65", "99.6.0"]],
  ["age", ageRisk, ["fifty-three", "unknown", "65years", "1e2"]],
] as const) {
  describe(`invalid ${field}`, () => {
    it.each([...missingOrMalformed, ...examples].map(value => ({ value })))(
      "scores $value as zero and flags the ID",
      ({ value }) => {
        expect(scoreRisk(value)).toEqual({ valid: false, score: 0 });
        const { alerts, invalid } = analyze([{ ...validPatient, [field]: value }]);
        expect(alerts.data_quality_issues).toEqual(["A"]);
        expect(alerts.high_risk_patients).toEqual([]);
        expect(alerts.fever_patients).toEqual([]);
        expect(invalid[field]).toBe(1);
      },
    );
  });
}
