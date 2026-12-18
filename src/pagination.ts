import { decimal, isRecord, parsePatient, type Patient } from "./validation.ts";

function count(value: unknown): number | undefined {
  if (value == null) return undefined;
  const n = decimal(value);
  if (n === null || !Number.isSafeInteger(n) || n < 0) {
    throw new Error("Invalid pagination count.");
  }
  return n;
}

export function parsePage(body: unknown, page: number) {
  const envelope = isRecord(body) ? body : {};
  const rows = Array.isArray(body) ? body : envelope.data ?? envelope.patients ?? envelope.results;
  if (!Array.isArray(rows)) throw new Error("Missing patient array.");

  const meta = envelope.pagination ?? {};
  if (!isRecord(meta)) throw new Error("Invalid pagination object.");
  if (meta.page != null && count(meta.page) !== page) throw new Error("Unexpected page number.");
  const { hasNext } = meta;
  if (hasNext != null && typeof hasNext !== "boolean") throw new Error("Invalid hasNext.");

  return {
    patients: rows.map(parsePatient),
    hasNext,
    total: count(meta.total),
    totalPages: count(meta.totalPages),
  };
}

type Page = ReturnType<typeof parsePage>;

export async function collectPatients(getPage: (page: number) => Promise<Page>) {
  const patients: Patient[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  let totalPages: number | undefined;
  let promisedNext = false;

  // Guard against a server that never signals the end of pagination.
  for (let page = 1; page <= 100; page++) {
    const batch = await getPage(page);
    total ??= batch.total;
    totalPages ??= batch.totalPages;
    if ((batch.total !== undefined && batch.total !== total) ||
        (batch.totalPages !== undefined && batch.totalPages !== totalPages)) {
      throw new Error("Pagination totals changed during analysis.");
    }
    if (totalPages !== undefined && page > totalPages) {
      // With no earlier metadata, the first empty page may finally report the totals.
      const endProbe = page === totalPages + 1 && batch.patients.length === 0;
      if (!endProbe) throw new Error("Page number exceeds the reported page count.");
    }

    for (const patient of batch.patients) {
      if (seen.has(patient.patient_id)) throw new Error(`Duplicate patient ID on page ${page}.`);
      seen.add(patient.patient_id);
      patients.push(patient);
    }

    if (total !== undefined && patients.length > total) throw new Error("Exceeded patient total.");
    const signals: boolean[] = [];
    if (batch.hasNext != null) signals.push(batch.hasNext);
    if (totalPages !== undefined) signals.push(page < totalPages);
    if (total !== undefined) signals.push(patients.length < total);
    if (signals.includes(true) && signals.includes(false)) {
      throw new Error(`Conflicting pagination on page ${page}.`);
    }

    const empty = batch.patients.length === 0;
    if (empty && (promisedNext || signals.includes(true) || patients.length === 0)) {
      throw new Error(`Unexpected empty page ${page}.`);
    }
    // Without metadata even a short page may have a successor. Probe until an empty array.
    if (empty || signals.includes(false)) return patients;
    promisedNext = signals.includes(true);
  }
  throw new Error("Reached the 100-page safety limit without completing pagination.");
}
