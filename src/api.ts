import type { Alerts } from "./alerts.ts";
import { collectPatients, parsePage } from "./pagination.ts";
import { isRecord } from "./validation.ts";

const baseUrl = "https://assessment.ksensetech.com/api";
const timeoutMs = 15_000;

function retryDelay(header: string | null, attempt: number, baseMs: number) {
  if (header !== null) {
    const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
    if (ms > 60_000) throw new Error("Retry-After exceeds one minute. Run analysis later.");
    if (Number.isFinite(ms)) return Math.max(0, ms);
  }
  return baseMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 200);
}

async function getPage(key: string, page: number) {
  const url = `${baseUrl}/patients?page=${page}&limit=20`;
  let maxAttempts = 4;
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let retryAfter: string | null = null;
    const response = await fetch(url, {
      headers: { "x-api-key": key },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    }).catch(() => null);

    if (!response) {
      problem = "network failure or timeout";
    } else if (!response.ok) {
      await response.body?.cancel();
      problem = `HTTP ${response.status}`;
      if (response.status !== 429 && response.status < 500) {
        throw new Error(`Page ${page} failed: ${problem}.`);
      }
      retryAfter = response.headers.get("retry-after");
    } else {
      try {
        return parsePage(await response.json(), page);
      } catch (error) {
        // A malformed response can be transient. Never log the response body.
        problem = error instanceof Error && !(error instanceof SyntaxError)
          ? error.message
          : "invalid JSON";
      }
    }

    // A throttled page gets one extra attempt, even if the next failure is a 5xx.
    const rateLimited = response?.status === 429;
    if (rateLimited) maxAttempts = 5;
    if (attempt >= maxAttempts) {
      throw new Error(`Page ${page} failed after ${attempt} attempts: ${problem}`);
    }
    const ms = retryDelay(retryAfter, attempt, rateLimited ? 2_000 : 300);
    console.warn(`Page ${page}: ${problem}. Retrying in ${ms} ms.`);
    await new Promise(resolve => setTimeout(resolve, ms));
  }
}

export function getPatients(key: string) {
  return collectPatients(page => getPage(key, page));
}

export async function submitAlerts(key: string, alerts: Alerts) {
  // A lost response does not tell us whether an attempt was spent. Never replay a POST.
  const response = await fetch(`${baseUrl}/submit-assessment`, {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify(alerts),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error",
  }).catch(() => {
    throw new Error("Submission outcome unknown. Check the assessment before trying again.");
  });

  if (!response.ok) {
    throw new Error(`Submission returned HTTP ${response.status}. Check your remaining attempts.`);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!isRecord(body) || body.success !== true) {
    throw new Error("Submission unconfirmed. Check the assessment before trying again.");
  }
  return body;
}
