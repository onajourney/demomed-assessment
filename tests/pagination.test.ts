import { expect, it, vi } from "vitest";
import { collectPatients, parsePage } from "../src/pagination.ts";

function page(ids: string[], pagination: object = {}) {
  return { data: ids.map(patient_id => ({ patient_id })), pagination };
}

function collect(...responses: unknown[]) {
  return collectPatients(async n => parsePage(responses[n - 1], n));
}

it("keeps earlier totals when metadata disappears mid-run", async () => {
  const patients = await collect(
    page(["A"], { total: "3", totalPages: 3, page: "1" }),
    { patients: [{ patient_id: "B" }] },
    { results: [{ patient_id: "C" }] },
  );
  expect(patients.map(p => p.patient_id)).toEqual(["A", "B", "C"]);
});

it("continues past short pages when there is no metadata", async () => {
  const patients = await collect([{ patient_id: "A" }], page(["B"]), []);
  expect(patients.map(p => p.patient_id)).toEqual(["A", "B"]);
});

it("accepts totals that first appear on the empty page after the last patient", async () => {
  const patients = await collect(
    page(["A", "B"]),
    page(["C"]),
    page([], { page: 3, total: 3, totalPages: 2, hasNext: false }),
  );
  expect(patients.map(p => p.patient_id)).toEqual(["A", "B", "C"]);
});

it("can finish from hasNext alone", async () => {
  await expect(collect(page(["A"], { hasNext: true }), page(["B"], { hasNext: false })))
    .resolves.toHaveLength(2);
});

it.each([
  { title: "duplicate IDs", pages: [page(["A"]), page(["A"])] },
  { title: "repeated page index", pages: [page(["A"]), page(["B"], { page: 1 })] },
  { title: "contradictory totals", pages: [page(["A"], { total: 2, hasNext: false })] },
  { title: "a changing total", pages: [page(["A"], { total: 2 }), page(["B"], { total: 3 })] },
  { title: "a promised but missing page", pages: [page(["A"], { hasNext: true }), []] },
  { title: "a missing array", pages: [{ pagination: { hasNext: false } }] },
  { title: "a blank patient ID", pages: [page([" "])] },
  { title: "an unidentifiable patient", pages: [[{ age: 32 }]] },
  { title: "an empty dataset", pages: [[]] },
  { title: "more patients than advertised", pages: [page(["A", "B"], { total: 1 })] },
  { title: "patients on a nonexistent page", pages: [page(["A"], { totalPages: 0 })] },
  { title: "a probe that contradicts the total", pages: [page(["A"]), page([], { total: 2, totalPages: 1 })] },
  { title: "a probe too far past the end", pages: [page(["A"]), page(["B"]), page([], { totalPages: 1 })] },
])("rejects $title", async ({ pages }) => {
  await expect(collect(...pages)).rejects.toThrow();
});

it("bounds requests when the server never indicates an end", async () => {
  const next = vi.fn(async (n: number) => parsePage(page([String(n)]), n));
  await expect(collectPatients(next)).rejects.toThrow(/safety limit/);
  expect(next).toHaveBeenCalledTimes(100);
});
