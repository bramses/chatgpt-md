import { requestUrl } from "obsidian";
import { WebSearchResult } from "src/Models/Tool";
import { isWebResultUrl } from "src/Utilities/isWebResultUrl";

const SEARCHAPI_URL = "https://www.searchapi.io/api/v1/search";
const SEARCHAPI_TIMEOUT_MS = 30_000;
const NO_RESULTS_ERROR = "Google didn't return any results";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Messages reach the user and must never carry the key, the query or the response body. */
function failure(reason: string): Error {
  return new Error(`SearchApi web search failed: ${reason}`);
}

function statusFailure(status: number): Error {
  if (status === 401) return failure("the key was rejected (HTTP 401). Check the SearchApi API key in settings.");
  if (status === 429) return failure("too many requests (HTTP 429). Try again later.");
  return failure(`HTTP ${status}. Try again later.`);
}

/** requestUrl cannot be aborted, so a late response is ignored instead. */
async function withTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(
      () => reject(failure(`no response within ${SEARCHAPI_TIMEOUT_MS / 1000} seconds.`)),
      SEARCHAPI_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

/** Google often returns an opaque google.com/goto redirect, which hides the site the user is about to share. */
function isGoogleRedirect(link: string): boolean {
  const { hostname, pathname } = new URL(link);
  return ["google.com", "www.google.com"].includes(hostname) && pathname === "/goto";
}

/** Copy text fields only. Rows also carry favicons and thumbnails as base64 images. */
function toResult(row: Record<string, unknown>, url: string): WebSearchResult {
  const title = text(row.title) || url;
  const site = isGoogleRedirect(url) ? text(row.domain) || text(row.source) : "";
  return {
    title: site ? `${title} (${site})` : title,
    url,
    snippet: [text(row.date), text(row.snippet)].filter(Boolean).join(" - "),
  };
}

function parseResults(data: Record<string, unknown>, limit: number): WebSearchResult[] {
  const status = record(data.search_metadata).status;
  const succeeded = status === "Success";
  if (data.error) {
    if (succeeded && text(data.error).startsWith(NO_RESULTS_ERROR)) return [];
    throw failure("the API reported an error (HTTP 200). Try again later.");
  }

  const rows = data.organic_results;
  if ((status !== undefined && !succeeded) || (rows === undefined && !succeeded)) {
    throw failure("the search did not complete (HTTP 200). Try again later.");
  }
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw failure("unexpected response (HTTP 200).");

  const results = rows.map(record).flatMap((row) => {
    const url = text(row.link);
    return isWebResultUrl(url) ? [toResult(row, url)] : [];
  });
  if (rows.length > 0 && results.length === 0) throw failure("no usable links in the response (HTTP 200).");
  return results.slice(0, limit);
}

/** Search Google through SearchApi. Throws when the search did not run; an empty list means nothing was found. */
export async function searchSearchApi(
  query: string,
  apiKey: string | undefined,
  limit: number
): Promise<WebSearchResult[]> {
  const key = apiKey?.trim() ?? "";
  if (!key) throw failure("no key is set. Add the SearchApi API key in settings.");
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw failure("the key has invalid characters. Check the SearchApi API key in settings.");
  }

  const request = requestUrl({
    url: `${SEARCHAPI_URL}?${new URLSearchParams({ engine: "google", q: query }).toString()}`,
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
    throw: false,
  }).catch(() => {
    // A transport error can include the approved query or authentication details.
    throw failure("could not reach the API. Check your connection.");
  });
  const response = await withTimeout(request);
  if (response.status !== 200) throw statusFailure(response.status);

  let data: unknown;
  try {
    data = response.json;
  } catch {
    throw failure("unexpected response (HTTP 200).");
  }
  return parseResults(record(data), limit);
}
