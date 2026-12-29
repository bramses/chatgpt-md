import { requestUrl } from "obsidian";
import { NotificationService } from "./NotificationService";
import { WebSearchResult } from "src/Models/Tool";
import { isWebResultUrl } from "src/Utilities/isWebResultUrl";

import { searchParallel } from "./ParallelSearch";
import { searchSearchApi } from "./SearchApiSearch";
import { toErrorMessage } from "src/Utilities/AiErrorFormatter";
import { Logger } from "src/Utilities/Logger";
/**
 * Maximum number of web search results to return
 */
const MAX_WEB_RESULTS = 10;

const KEENABLE_SEARCH_URL = "https://api.keenable.ai/v1/search";
const KEENABLE_PUBLIC_SEARCH_URL = "https://api.keenable.ai/v1/search/public";
/** App identifier required by Keenable's keyless public endpoint. */
const KEENABLE_APP_TITLE = "chatgpt-md";

/**
 * Web Search Service
 *
 * Handles external web search integration for AI tools:
 * - Brave Search API (free tier: 1,000 queries/month)
 * - Custom search endpoints
 * - Parallel Unified MCP (keyless)
 * - Keenable Search API (keyless public tier, optional API key)
 * - SearchApi (Google results, requires its own API key)
 *
 * Features:
 * - Provider-specific implementations
 * - Error handling with user notifications
 * - Configurable result limits
 */
export class WebSearchService {
  constructor(private notificationService: NotificationService) {}

  /**
   * Search using Brave Search API
   *
   * Requires API key (free tier available at https://api.search.brave.com/app/keys)
   *
   * @param query - Search query string
   * @param apiKey - Brave Search API key
   * @param limit - Maximum number of results (capped at MAX_WEB_RESULTS)
   * @returns Array of web search results
   */
  private async searchBrave(query: string, apiKey: string, limit: number = 5): Promise<WebSearchResult[]> {
    try {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`;

      const response = await requestUrl({
        url,
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": apiKey,
        },
      });

      const data: unknown = response.json;
      return this.getBraveResults(data);
    } catch (error) {
      Logger.error("[ChatGPT MD] Brave search error", { error });
      this.notificationService.showWarning("Web search failed. Check your API key.");
      return [];
    }
  }

  /**
   * Search using a custom API endpoint
   *
   * Supports any custom endpoint that returns:
   * { results: [{ title, url, snippet }] }
   *
   * @param query - Search query string
   * @param apiUrl - Custom API endpoint URL
   * @param apiKey - Optional API key for authentication
   * @param limit - Maximum number of results (capped at MAX_WEB_RESULTS)
   * @returns Array of web search results
   */
  private async searchCustom(
    query: string,
    apiUrl: string,
    apiKey?: string,
    limit: number = 5
  ): Promise<WebSearchResult[]> {
    try {
      const url = `${apiUrl}?q=${encodeURIComponent(query)}&limit=${limit}`;

      const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json",
      };

      if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
      }

      const response = await requestUrl({ url, method: "GET", headers });
      const data: unknown = response.json;
      return this.getResultRecords(data, "results")
        .slice(0, limit)
        .map((result) => ({
          title: this.stringValue(result.title) || "Untitled",
          url: this.stringValue(result.url) || this.stringValue(result.link),
          snippet: this.stringValue(result.snippet) || this.stringValue(result.description),
        }));
    } catch (error) {
      Logger.error("[ChatGPT MD] Custom search error", { error });
      this.notificationService.showWarning("Custom web search failed. Check your endpoint configuration.");
      return [];
    }
  }

  /**
   * Search using the Keenable Search API
   *
   * Works without an API key via the public endpoint (https://docs.keenable.ai).
   * With an optional Keenable API key, the keyed endpoint is used instead.
   *
   * @param query - Search query string
   * @param apiKey - Optional Keenable API key
   * @param limit - Maximum number of results (capped at MAX_WEB_RESULTS)
   * @returns Array of web search results
   */
  private async searchKeenable(query: string, apiKey: string | undefined, limit: number): Promise<WebSearchResult[]> {
    try {
      const key = apiKey?.trim() ?? "";
      const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Keenable-Title": KEENABLE_APP_TITLE,
      };
      if (key) {
        headers["X-API-Key"] = key;
      }

      const response = await requestUrl({
        url: key ? KEENABLE_SEARCH_URL : KEENABLE_PUBLIC_SEARCH_URL,
        method: "POST",
        headers,
        body: JSON.stringify({ query, max_results: limit }),
      });

      const data: unknown = response.json;
      return this.getResultRecords(data, "results")
        .filter((result) => isWebResultUrl(result.url))
        .slice(0, limit)
        .map((result) => ({
          title: this.stringValue(result.title) || "Untitled",
          url: this.stringValue(result.url),
          snippet: this.stringValue(result.snippet),
        }));
    } catch {
      // A transport error can include the approved query or authentication details.
      this.notificationService.showWarning("Keenable web search failed. Check your connection or API key.");
      return [];
    }
  }

  /** Unlike an empty result, a failed search is rethrown so the model is not told that nothing was found. */
  private async searchWithSearchApi(query: string, apiKey: string | undefined, limit: number) {
    try {
      return await searchSearchApi(query, apiKey, limit);
    } catch (error) {
      this.notificationService.showWarning(toErrorMessage(error));
      throw error;
    }
  }

  private getBraveResults(data: unknown): WebSearchResult[] {
    if (!data || typeof data !== "object") return [];
    const web = (data as Record<string, unknown>).web;
    if (!web || typeof web !== "object") return [];

    return this.getResultRecords(web, "results").map((result) => ({
      title: this.stringValue(result.title) || "Untitled",
      url: this.stringValue(result.url),
      snippet: this.stringValue(result.description),
    }));
  }

  private getResultRecords(data: unknown, key: string): Array<Record<string, unknown>> {
    if (!data || typeof data !== "object") return [];
    const value = (data as Record<string, unknown>)[key];
    return Array.isArray(value)
      ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      : [];
  }

  private stringValue(value: unknown): string {
    return typeof value === "string" ? value : "";
  }

  /**
   * Main search method that routes to the appropriate provider
   *
   * Supported providers:
   * - "brave": Official Brave Search API
   * - "custom": User-defined endpoint
   * - "parallel": Keyless Unified MCP
   * - "keenable": Keenable Search API (keyless, or keyed with an optional Keenable API key)
   * - "searchapi": Google results through SearchApi; throws when the search fails
   *
   * @param args - Search parameters (query, limit)
   * @param provider - Search provider to use
   * @param apiKey - API key for the provider
   * @param customUrl - Custom endpoint URL (for "custom" provider)
   * @returns Array of web search results
   */
  async searchWeb(
    args: { query: string; limit?: number },
    provider: "brave" | "custom" | "parallel" | "keenable" | "searchapi",
    apiKey?: string,
    customUrl?: string
  ): Promise<WebSearchResult[]> {
    const { query, limit = 5 } = args;
    const maxLimit = Math.min(limit, MAX_WEB_RESULTS); // Cap at MAX_WEB_RESULTS

    Logger.debug("[ChatGPT MD] Web search", { provider });

    switch (provider) {
      case "parallel":
        try {
          return await searchParallel(query, maxLimit);
        } catch {
          this.notificationService.showWarning(
            "Parallel web search failed. Try again later or choose another provider."
          );
          return [];
        }

      case "brave":
        if (!apiKey) {
          this.notificationService.showWarning("Brave Search requires an API key. Please configure in settings.");
          return [];
        }
        return this.searchBrave(query, apiKey, maxLimit);

      case "custom":
        if (!customUrl) {
          this.notificationService.showWarning("Custom search requires an API URL. Please configure in settings.");
          return [];
        }
        return this.searchCustom(query, customUrl, apiKey, maxLimit);

      case "keenable":
        return this.searchKeenable(query, apiKey, maxLimit);

      case "searchapi":
        return this.searchWithSearchApi(query, apiKey, maxLimit);

      default:
        this.notificationService.showWarning("Unknown search provider. Please configure in settings.");
        return [];
    }
  }
}
