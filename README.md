# DemoMed Healthcare API assessment

[![CI](https://github.com/onajourney/demomed-assessment/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/onajourney/demomed-assessment/actions/workflows/ci.yml)

A TypeScript CLI for the fictional DemoMed dataset. It fetches patients, scores three fields and writes the alert lists for review. Submission is a separate command because the assessment allows three attempts.

## Run locally

Use **Node.js 24.2+** and npm. Node runs the TypeScript directly. There are no runtime dependencies.

```sh
npm ci
npm run check
```

`check` runs strict type checking and the Vitest suite. Tests use synthetic records and mocked HTTP calls. They work without an API key.

1. Copy `.env.example` to `.env` and set `DEMOMED_API_KEY` to your assessment key, or set that environment variable in your shell.
2. Run `npm run analyze`. Review the counts in the terminal and the three sorted ID lists in `output/alerts.json`.
3. When ready to use an attempt, run `npm run submit` with the same key. The server's response prints to the terminal.

Each analysis clears the previous pending file before fetching. Submission validates the saved JSON and moves it to `output/attempted.json` before sending one POST. If a response is lost, **check the assessment's attempt history first**. A second submit command cannot replay that file. Run analysis again to prepare another attempt.

`.env`, `node_modules/` and `output/` are ignored by Git. Only patient IDs go into the saved payload.

## GitHub Actions

CI runs `npm ci` and `npm run check` on pushes to `main` and pull requests targeting `main`. These tests use mocked HTTP responses and run without the assessment key.

To check the real API, open [Live API check](https://github.com/onajourney/demomed-assessment/actions/workflows/live-api.yml) and choose **Run workflow** on `main`. Only the analysis step receives the `DEMOMED_API_KEY` repository secret. The workflow logs summary counts and leaves the generated ID lists on the temporary runner. Neither workflow submits an assessment.

## Decisions and assumptions

- Each scoring function returns points and a validity flag. A missing field contributes zero and flags the patient once. Other fields still count. The three lists can overlap.
- Blood pressure requires two numbers separated by one slash. Testing both numbers from the highest stage down gives precedence to the more severe reading.
- Numeric fields accept finite numbers and trimmed decimal strings. Blank strings, booleans, partial numbers such as `101F` and non-finite values fail validation. The assessment specifies no additional clinical ranges.
- For temperatures with extra precision, the lower thresholds apply without rounding. For example, `99.55` earns zero and `100.95` earns one. A positive temperature score always means fever.
- Reads request 20 patients per page, sequentially. The parser accepts `data`, `patients`, `results` or a bare array. It checks `hasNext`, `totalPages` and `total` for agreement. With no usable metadata it continues to an empty array, even after a short page.
- Missing or duplicate IDs, contradictory totals, an empty dataset or exceeding 100 pages stop analysis. Guessing an ID or silently skipping a page could change all three lists.
- Each GET has a 15-second timeout. Network errors, 5xx and malformed responses allow up to four attempts per page. If a page returns a 429, its limit rises to five attempts even if a later request returns a 5xx. The client honors `Retry-After` in seconds or HTTP date format, stopping if the wait exceeds one minute. Otherwise the delay doubles with each failed attempt, using a base of 2 seconds for a 429 and 300 ms for other errors, plus jitter.

## How I verified this

These hand calculations provided expected results for the tests. The first two patients come from the GET example in the brief.

| Patient | BP | °F | Age | BP + temp + age | Expected alerts |
| --- | --- | --- | --- | --- | --- |
| DEMO001 | 120/80 | 98.6 | 45 | 2 + 0 + 1 = 3 | None |
| DEMO002 | 140/90 | 99.2 | 67 | 3 + 0 + 2 = 5 | High risk |
| Boundary | 130/78 | 99.6 | 40 | 2 + 1 + 1 = 4 | High risk, fever |
| Incomplete BP | 150/ | 101 | 66 | 0 + 2 + 2 = 4 | High risk, fever, data quality |

The tests cover every scoring boundary, malformed inputs and missing fields. One test cross-checks 6,461 BP pairs against the higher of two independently calculated stages. Mocked requests exercise retries, pagination failures and a lost POST response. The CLI tests write real files in temporary directories and compare the outgoing body with the expected lists.

To repeat the failure cases locally, run `npm test -- tests/api.test.ts tests/pagination.test.ts tests/cli.test.ts`. The mocks include four consecutive 429s, a 503 after throttling, and totals first appearing on the empty page after the last patient. The CLI tests check that two submit commands for the same file produce only one mocked POST.

### Live API check

On December 18, 2026, `npm run analyze` fetched 20, 20 and 7 records. All three pages reported a total of 47, and all 47 IDs were unique. A separate Python check fetched the entire dataset again in ten pages of five or fewer patients. Both runs returned the same IDs, including a gap in the numbering. The client uses pagination metadata and never fills in missing IDs.

An independent Python calculation scored systolic and diastolic pressure separately and took the higher stage. It checked all 141 field scores and validity flags against the TypeScript functions. Both page sizes gave the same per-patient totals and exactly the same three lists. The lists contained 20 high-risk patients, 9 with fever and 8 with data quality issues. Five blood pressure readings, one temperature and two ages were invalid or missing.

Two cases illustrate why the lists overlap. A patient with `150/95`, `TEMP_ERROR` and age 41 scored 3 + 0 + 1 = 4 and qualified for both high risk and data quality. Another with `150/`, 99.7°F and age 54 scored 0 + 1 + 1 = 2 and qualified for fever and data quality.

Another live check requested 13 patients per page and got 13, 13, 13 and 8. Two pages lacked pagination metadata. The next page was empty and reported 47 patients across four pages. Replaying these records locally at page sizes 5, 13 and 20 with metadata present or absent on each page gave the same alert lists in all 2,096 combinations. This included the case where only the final empty page reported the totals.

After the pagination and retry changes, a fresh `npm run analyze` produced a byte-for-byte identical alert file. Strict type checking and all 116 tests passed on Node.js 24.24.0. The live results describe this dataset only. No patient IDs or counts are hardcoded in the client.

With more time I would simulate a connection dropping midway through a page and check that retrying never duplicates a patient. I would also test two simultaneous submit commands against a local server and verify that only one request arrives.

## AI usage

OpenAI ChatGPT (Codex) helped interpret the brief, wrote the implementation and tests, ran the local checks, and drafted this README. Codex also ran the live GET requests and wrote a separate Python check for the scores and alert lists. Google Gemini 4 Neon (Antigravity CLI) and Anthropic Claude Opus 5.5 (Claude Code) independently reviewed the code and recalculated the lists using a snapshot of the IDs, scoring fields and pagination. No live assessment submission was made during development.

The original AI-generated client stopped after four attempts. During the five-patient-per-page check, the final page returned four consecutive 429s before succeeding on the fifth request. The initial fix allowed a fifth request only if the fourth response was a 429. Both reviewers pointed out that three 429s followed by a 503 would still stop early. A regression test reproduced the failure. The client now keeps the fifth attempt once the page hits a rate limit.

TLDR: I mostly use Astra 6.3 with other frontier models as verifiers. Most of my work occurs either in a swarm pattern (all running in parallel and communicating through their native harnesses) or having astra drive the other clis directly when needed. My main concerns with the assesment was making sure they didn't operate under false assumptions (ie getting a sample of the patients and extrapolating the types of bad data they would be seen from it - so I had them poll all records). I reviewed the code pre-submission and found no issues with the validation and scoring functions.