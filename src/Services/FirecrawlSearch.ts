import { requestUrl } from "obsidian";
import { WebSearchResult } from "src/Models/Tool";
import { isWebResultUrl } from "src/Utilities/isWebResultUrl";

const FIRECRAWL_SEARCH_URL = "https://api.firecrawl.dev/v2/search";
/** Identifies requests from this plugin to Firecrawl. */
const FIRECRAWL_ORIGIN = "chatgpt-md";

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Run only the approved query; Firecrawl returns query-relevant excerpts from each result page. */
export async function searchFirecrawl(query: string, apiKey: string, limit: number): Promise<WebSearchResult[]> {
  const response = await requestUrl({
    url: FIRECRAWL_SEARCH_URL,
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query,
      limit,
      origin: FIRECRAWL_ORIGIN,
    }),
  });

  const data: unknown = response.json;
  const body = record(data);
  if (!body || body.success === false) throw new Error("Firecrawl search failed");
  const web = record(body.data)?.web;
  if (!Array.isArray(web)) return [];

  return web
    .flatMap((value): WebSearchResult[] => {
      const result = record(value);
      if (!result || !isWebResultUrl(result.url)) return [];
      return [{ title: text(result.title) || "Untitled", url: result.url, snippet: text(result.description) }];
    })
    .slice(0, limit);
}
