export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPatientId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value === value.trim();
}

// Accept decimal strings, but reject partial parses and JavaScript coercions like Number("").
export function decimal(value: unknown): number | null {
  if (typeof value === "string" && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())) {
    value = Number(value);
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export type Patient = {
  patient_id: string;
  blood_pressure?: unknown;
  temperature?: unknown;
  age?: unknown;
};

export function parsePatient(row: unknown): Patient {
  if (!isRecord(row) || !isPatientId(row.patient_id)) {
    throw new Error("A patient has no usable patient_id.");
  }

  const { patient_id, blood_pressure, temperature, age } = row;
  return { patient_id, blood_pressure, temperature, age };
}
