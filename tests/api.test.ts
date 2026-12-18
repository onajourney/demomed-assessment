import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getPatients, submitAlerts } from "../src/api.ts";

const request = vi.fn<typeof fetch>();
const success = () => Response.json({
  data: [{ patient_id: "A" }],
  pagination: { hasNext: false },
});
const failure = (status: number) => new Response(null, { status });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request.mockReset());
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("retries 429, 500 and 503 on the same page, with Retry-After and backoff", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  request
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "2" } }))
    .mockResolvedValueOnce(failure(500))
    .mockResolvedValueOnce(failure(503))
    .mockResolvedValueOnce(success());
  const pending = getPatients("test-key");
  await vi.advanceTimersByTimeAsync(1999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(600);
  expect(request).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1200);
  expect(request).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(4);
  for (const [url] of request.mock.calls) expect(String(url)).toContain("page=1&limit=20");
});

it("handles a date in Retry-After", async () => {
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  request
    .mockResolvedValueOnce(new Response(null, {
      status: 503, headers: { "Retry-After": "Thu, 01 Jan 2026 00:00:03 GMT" },
    }))
    .mockResolvedValueOnce(success());
  const pending = getPatients("test-key");
  await vi.advanceTimersByTimeAsync(2999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect(pending).resolves.toHaveLength(1);
});

it("keeps earlier pages when the last page is rate limited four times without Retry-After", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  request.mockResolvedValueOnce(Response.json({
    data: [{ patient_id: "A" }],
    pagination: { page: 1, total: 2, hasNext: true },
  }));
  for (let i = 0; i < 4; i++) request.mockResolvedValueOnce(failure(429));
  request.mockResolvedValueOnce(Response.json({
    data: [{ patient_id: "B" }],
    pagination: { page: 2, total: 2, hasNext: false },
  }));

  const pending = getPatients("test-key");
  for (const [i, delay] of [2000, 4000, 8000, 16000].entries()) {
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(request).toHaveBeenCalledTimes(i + 2);
    await vi.advanceTimersByTimeAsync(1);
  }
  expect((await pending).map(p => p.patient_id)).toEqual(["A", "B"]);
  expect(request).toHaveBeenCalledTimes(6);
  for (const [url] of request.mock.calls.slice(1)) expect(String(url)).toContain("page=2&limit=20");
});

it("stops after five consecutive rate limits", async () => {
  request.mockImplementation(async () => failure(429));
  const check = expect(getPatients("test-key")).rejects.toThrow(/5 attempts.*429/);
  await vi.runAllTimersAsync();
  await check;
  expect(request).toHaveBeenCalledTimes(5);
});

it("keeps the fifth attempt when a rate limit is followed by a server error", async () => {
  for (const status of [429, 429, 429, 503]) request.mockResolvedValueOnce(failure(status));
  request.mockResolvedValueOnce(success());
  const check = expect(getPatients("test-key")).resolves.toHaveLength(1);
  await vi.runAllTimersAsync();
  await check;
  expect(request).toHaveBeenCalledTimes(5);
});

it("stops instead of retrying before a long Retry-After has elapsed", async () => {
  request.mockResolvedValueOnce(new Response(null, {
    status: 429, headers: { "Retry-After": "120" },
  }));
  await expect(getPatients("test-key")).rejects.toThrow(/Retry-After/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("recovers from network, JSON and envelope failures", async () => {
  request
    .mockRejectedValueOnce(new TypeError("Network failure"))
    .mockResolvedValueOnce(new Response("{"))
    .mockResolvedValueOnce(Response.json({ data: null }))
    .mockResolvedValueOnce(success());
  const pending = getPatients("test-key");
  await vi.runAllTimersAsync();
  await expect(pending).resolves.toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(4);
});

it("stops after four failed reads", async () => {
  request.mockImplementation(async () => failure(503));
  const check = expect(getPatients("test-key")).rejects.toThrow(/4 attempts.*503/);
  await vi.runAllTimersAsync();
  await check;
  expect(request).toHaveBeenCalledTimes(4);
});

it.each([400, 401, 403, 404])("does not retry HTTP %i", async status => {
  request.mockResolvedValueOnce(failure(status));
  await expect(getPatients("test-key")).rejects.toThrow(String(status));
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([429, 500, 503, 200])("never retries an unconfirmed submission (HTTP %i)", async status => {
  request.mockResolvedValueOnce(Response.json({ success: false }, { status }));
  const payload = { high_risk_patients: [], fever_patients: [], data_quality_issues: [] };
  await expect(submitAlerts("test-key", payload)).rejects.toThrow(/Submission/);
  expect(request).toHaveBeenCalledTimes(1);
});
