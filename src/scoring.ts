import { decimal } from "./validation.ts";

type Risk =
  | { valid: true; score: number }
  | { valid: false; score: 0 };

const invalid: Risk = { valid: false, score: 0 };

function valid(score: number): Risk {
  return { valid: true, score };
}

export function bloodPressureRisk(value: unknown): Risk {
  if (typeof value !== "string") return invalid;
  const parts = value.split("/");
  if (parts.length !== 2) return invalid;
  const systolic = decimal(parts[0]);
  const diastolic = decimal(parts[1]);
  if (systolic === null || diastolic === null) return invalid;

  // Checking both readings at each stage, highest first, resolves split readings.
  if (systolic >= 140 || diastolic >= 90) return valid(3);
  if (systolic >= 130 || diastolic >= 80) return valid(2);
  if (systolic >= 120) return valid(1);
  return valid(0);
}

export function temperatureRisk(value: unknown): Risk {
  const degrees = decimal(value);
  if (degrees === null) return invalid;
  if (degrees >= 101) return valid(2);
  if (degrees >= 99.6) return valid(1);
  return valid(0);
}

export function ageRisk(value: unknown): Risk {
  const years = decimal(value);
  if (years === null) return invalid;
  if (years > 65) return valid(2);
  if (years >= 40) return valid(1);
  return valid(0);
}
