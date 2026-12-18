import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { run } from "../src/cli.ts";

const request = vi.fn<typeof fetch>();
const key = "test-key";
const url = "https://assessment.ksensetech.com/api";
const expected = {
  high_risk_patients: ["B", "C"],
  fever_patients: ["C"],
  data_quality_issues: ["C"],
};
let dir: string;
let path: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "demomed-"));
  path = join(dir, "alerts.json");
  vi.stubGlobal("fetch", request.mockReset());
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

it("uses authenticated GETs, saves only IDs and submits the reviewed payload once", async () => {
  request
    .mockResolvedValueOnce(Response.json({
      data: [
        { patient_id: "A", blood_pressure: "120/80", temperature: 98.6, age: 45, name: "Example" },
        { patient_id: "B", blood_pressure: "140/90", temperature: 99.2, age: 67 },
      ],
      pagination: { page: 1, total: 3, hasNext: true },
    }))
    .mockResolvedValueOnce(Response.json({
      patients: [{ patient_id: "C", blood_pressure: "/90", temperature: "101", age: 70 }],
      pagination: { page: 2, total: 3, hasNext: false },
    }))
    .mockResolvedValueOnce(Response.json({ success: true, results: { attempt_number: 1 } }));

  await run("analyze", key, dir);
  expect(request).toHaveBeenCalledTimes(2);
  for (const n of [1, 2]) {
    expect(request).toHaveBeenNthCalledWith(n, `${url}/patients?page=${n}&limit=20`,
      expect.objectContaining({ headers: { "x-api-key": key }, signal: expect.any(AbortSignal) }));
  }
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual(expected);

  await run("submit", key, dir);
  expect(request).toHaveBeenLastCalledWith(`${url}/submit-assessment`, expect.objectContaining({
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify(expected),
    redirect: "error",
  }));
  await expect(run("submit", key, dir)).rejects.toThrow(/No pending alerts/);
  expect(request).toHaveBeenCalledTimes(3);
});

it("does not replay a POST after an ambiguous network failure", async () => {
  await writeFile(path, JSON.stringify(expected));
  request.mockRejectedValueOnce(new Error("connection lost"));
  await expect(run("submit", key, dir)).rejects.toThrow(/outcome unknown/);
  await expect(run("submit", key, dir)).rejects.toThrow(/No pending alerts/);
  expect(JSON.parse(await readFile(join(dir, "attempted.json"), "utf8"))).toEqual(expected);
  expect(request).toHaveBeenCalledTimes(1);
});

it("discards a stale payload if a new analysis fails", async () => {
  await writeFile(path, JSON.stringify(expected));
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(run("analyze", key, dir)).rejects.toThrow(/401/);
  await expect(run("submit", key, dir)).rejects.toThrow(/No pending alerts/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("blocks missing credentials and invalid files without sending anything", async () => {
  await expect(run("analyze", undefined, dir)).rejects.toThrow(/DEMOMED_API_KEY/);
  await writeFile(path, JSON.stringify({ ...expected, fever_patients: [null] }));
  await expect(run("submit", key, dir)).rejects.toThrow(/fever_patients/);
  expect(request).not.toHaveBeenCalled();
});
