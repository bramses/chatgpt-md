import { jest } from "@jest/globals";
import { requestUrl } from "obsidian";
import { Logger } from "src/Utilities/Logger";
import { ApiAuthService } from "./ApiAuthService";
import { ToolApprovalGateway } from "./Tools/ToolApprovalCoordinator";
import { ToolService } from "./ToolService";
import { WebSearchService } from "./WebSearchService";
import { DEFAULT_SETTINGS } from "src/Models/Config";

const requestUrlMock = jest.mocked(requestUrl);

const keenableResponse = {
  id: "srh_test",
  query: "obsidian",
  mode: "pro",
  results: [
    {
      id: "1",
      title: "First",
      url: "https://first.example",
      snippet: "first snippet",
      acquired_at: "2026-12-27T00:00:00Z",
    },
    { id: "2", title: "", url: "https://second.example", snippet: "second snippet" },
    { id: "3", title: "Third", url: "https://third.example", snippet: "third snippet" },
  ],
};

function mockJson(json: unknown): void {
  requestUrlMock.mockResolvedValueOnce({ status: 200, headers: {}, arrayBuffer: new ArrayBuffer(0), json, text: "" });
}

describe("WebSearchService Keenable provider", () => {
  let showWarning: jest.Mock;
  let service: WebSearchService;

  beforeEach(() => {
    requestUrlMock.mockReset();
    showWarning = jest.fn();
    service = new WebSearchService({ showWarning } as never);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("uses the keyless public endpoint with the app identifier when no Keenable key is set", async () => {
    mockJson(keenableResponse);

    await service.searchWeb({ query: "obsidian plugins", limit: 3 }, "keenable");

    expect(requestUrlMock).toHaveBeenCalledTimes(1);
    const request = requestUrlMock.mock.calls[0][0] as Exclude<Parameters<typeof requestUrl>[0], string>;
    expect(request.url).toBe("https://api.keenable.ai/v1/search/public");
    expect(request.method).toBe("POST");
    expect(request.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Keenable-Title": "chatgpt-md",
    });
    expect(JSON.parse(request.body as string)).toEqual({ query: "obsidian plugins", max_results: 3 });
  });

  it("treats a blank Keenable key as keyless", async () => {
    mockJson(keenableResponse);

    await service.searchWeb({ query: "obsidian" }, "keenable", "   ");

    const request = requestUrlMock.mock.calls[0][0] as Exclude<Parameters<typeof requestUrl>[0], string>;
    expect(request.url).toBe("https://api.keenable.ai/v1/search/public");
    expect(request.headers).not.toHaveProperty("X-API-Key");
  });

  it("uses the keyed endpoint with X-API-Key when a Keenable key is set", async () => {
    mockJson(keenableResponse);

    await service.searchWeb({ query: "obsidian" }, "keenable", "keenable-test-key");

    const request = requestUrlMock.mock.calls[0][0] as Exclude<Parameters<typeof requestUrl>[0], string>;
    expect(request.url).toBe("https://api.keenable.ai/v1/search");
    expect(request.method).toBe("POST");
    expect(request.headers).toMatchObject({ "X-API-Key": "keenable-test-key" });
    expect(request.headers).not.toHaveProperty("X-Subscription-Token");
    expect(JSON.parse(request.body as string)).toEqual({ query: "obsidian", max_results: 5 });
  });

  it("skips unusable links before limiting the results", async () => {
    const unusable = [
      undefined,
      "",
      "unparseable",
      "ftp://example.invalid/path",
      "https://user@example.invalid/path",
      "https://:password@example.invalid",
    ];
    mockJson({ results: [...unusable.map((url) => ({ url })), ...keenableResponse.results] });
    await expect(service.searchWeb({ query: "obsidian", limit: 1 }, "keenable")).resolves.toEqual([
      { title: "First", url: "https://first.example", snippet: "first snippet" },
    ]);
  });

  it("maps title, url, and snippet and limits results", async () => {
    mockJson(keenableResponse);

    const results = await service.searchWeb({ query: "obsidian", limit: 2 }, "keenable");

    expect(results).toEqual([
      { title: "First", url: "https://first.example", snippet: "first snippet" },
      { title: "Untitled", url: "https://second.example", snippet: "second snippet" },
    ]);
  });

  it("caps the requested result count at the plugin maximum", async () => {
    mockJson(keenableResponse);

    await service.searchWeb({ query: "obsidian", limit: 50 }, "keenable");

    const request = requestUrlMock.mock.calls[0][0] as Exclude<Parameters<typeof requestUrl>[0], string>;
    expect(JSON.parse(request.body as string).max_results).toBe(10);
  });

  it("returns no results for a malformed response", async () => {
    mockJson({ results: "unexpected" });

    await expect(service.searchWeb({ query: "obsidian" }, "keenable")).resolves.toEqual([]);
  });

  it("warns and returns no results when the request fails", async () => {
    requestUrlMock.mockRejectedValueOnce(new Error("Request failed, status 429"));

    await expect(service.searchWeb({ query: "obsidian" }, "keenable")).resolves.toEqual([]);
    expect(showWarning).toHaveBeenCalledWith(expect.stringContaining("Keenable"));
  });

  it("keeps approved search text and raw request errors out of diagnostics", async () => {
    const debug = jest.spyOn(Logger, "debug");
    requestUrlMock.mockRejectedValueOnce(new Error("Request for private-query using test-credential failed"));

    await service.searchWeb({ query: "private-query" }, "keenable", "test-credential");

    const diagnostics = JSON.stringify([
      debug.mock.calls,
      jest.mocked(console.error).mock.calls,
      showWarning.mock.calls,
    ]);
    expect(diagnostics).not.toContain("private-query");
    expect(diagnostics).not.toContain("test-credential");
  });

  it("keeps Brave requests unchanged", async () => {
    mockJson({ web: { results: [{ title: "Brave", url: "https://brave.example", description: "brave snippet" }] } });

    const results = await service.searchWeb({ query: "obsidian", limit: 2 }, "brave", "brave-test-key");

    const request = requestUrlMock.mock.calls[0][0] as Exclude<Parameters<typeof requestUrl>[0], string>;
    expect(request.url).toBe("https://api.search.brave.com/res/v1/web/search?q=obsidian&count=2");
    expect(request.headers).toEqual({ Accept: "application/json", "X-Subscription-Token": "brave-test-key" });
    expect(results).toEqual([{ title: "Brave", url: "https://brave.example", snippet: "brave snippet" }]);
  });
});

describe("ToolService Keenable provider selection", () => {
  function createApprovalGateway(approved: boolean): jest.Mocked<ToolApprovalGateway> {
    return {
      approveTool: jest.fn(async () => ({ approved, approvalId: "approval" })),
      approveVaultResults: jest.fn(async (_query, results) => ({ approved: true, approvedResults: results })),
      approveWebResults: jest.fn(async (_query, results) => ({ approved: true, approvedResults: results })),
    };
  }

  function createService(
    settings: typeof DEFAULT_SETTINGS,
    searchWeb: jest.Mock,
    approval: ToolApprovalGateway,
    auth = new ApiAuthService()
  ) {
    return new ToolService(
      {} as never,
      {} as never,
      { showWarning: jest.fn() } as never,
      settings,
      undefined,
      { searchWeb } as never,
      approval,
      auth
    );
  }

  it("keeps Brave as the default web search provider", () => {
    expect(DEFAULT_SETTINGS.webSearchProvider).toBe("brave");
    expect(DEFAULT_SETTINGS.enableToolCalling).toBe(false);
  });

  it("offers web search for Keenable without any API key when tools are enabled", () => {
    const settings = { ...DEFAULT_SETTINGS, enableToolCalling: true, webSearchProvider: "keenable" as const };
    const service = createService(
      settings,
      jest.fn(async () => []),
      createApprovalGateway(true)
    );

    expect(service.getToolsForRequest(settings)?.web_search).toBeDefined();
  });

  it("does not offer web search for Keenable when tools are disabled", () => {
    const settings = { ...DEFAULT_SETTINGS, enableToolCalling: false, webSearchProvider: "keenable" as const };
    const service = createService(
      settings,
      jest.fn(async () => []),
      createApprovalGateway(true)
    );

    expect(service.getToolsForRequest(settings)?.web_search).toBeUndefined();
  });

  it("dispatches the approved query to Keenable with only the dedicated Keenable key", async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      enableToolCalling: true,
      webSearchProvider: "keenable" as const,
      webSearchApiKey: "brave-secret",
      keenableApiKey: "keenable-secret",
    };
    const searchWeb = jest.fn(async () => []);
    const service = createService(settings, searchWeb, createApprovalGateway(true));

    await service.handleToolCalls([{ toolCallId: "web", toolName: "web_search", input: { query: "privacy" } }]);

    expect(searchWeb).toHaveBeenCalledWith(
      expect.objectContaining({ query: "privacy" }),
      "keenable",
      "keenable-secret",
      ""
    );
    expect(JSON.stringify(searchWeb.mock.calls)).not.toContain("brave-secret");
  });

  it("does not fall back to the Brave key when no Keenable key is set", async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      enableToolCalling: true,
      webSearchProvider: "keenable" as const,
      webSearchApiKey: "brave-secret",
    };
    const searchWeb = jest.fn(async () => []);
    const service = createService(settings, searchWeb, createApprovalGateway(true));

    await service.handleToolCalls([{ toolCallId: "web", toolName: "web_search", input: { query: "privacy" } }]);

    expect(searchWeb).toHaveBeenCalledWith(expect.objectContaining({ query: "privacy" }), "keenable", "", "");
  });

  it("resolves only the dedicated Keenable secret after approval", async () => {
    const settings = { ...DEFAULT_SETTINGS, enableToolCalling: true, webSearchProvider: "keenable" as const };
    const auth = new ApiAuthService();
    const readBrave = jest.spyOn(auth, "resolveWebSearchCredential");
    const readKeenable = jest.spyOn(auth, "resolveKeenableSearchCredential").mockReturnValue("keenable-only");
    const searchWeb = jest.fn(async () => []);
    const approval = createApprovalGateway(false);
    const service = createService(settings, searchWeb, approval, auth);
    const calls = [{ toolCallId: "web", toolName: "web_search", input: { query: "public docs" } }];

    expect(service.getToolsForRequest(settings)?.web_search).toBeDefined();
    await service.handleToolCalls(calls);
    expect(readKeenable).not.toHaveBeenCalled();
    approval.approveTool.mockResolvedValueOnce({ approved: true, approvalId: "approval" });
    await service.handleToolCalls(calls);
    expect(readKeenable).toHaveBeenCalledTimes(1);
    expect(readBrave).not.toHaveBeenCalled();
    expect(searchWeb).toHaveBeenCalledWith(expect.anything(), "keenable", "keenable-only", "");
  });

  it("never searches when Keenable execution is declined", async () => {
    const settings = { ...DEFAULT_SETTINGS, enableToolCalling: true, webSearchProvider: "keenable" as const };
    const searchWeb = jest.fn(async () => []);
    const service = createService(settings, searchWeb, createApprovalGateway(false));

    await service.handleToolCalls([{ toolCallId: "web", toolName: "web_search", input: { query: "privacy" } }]);

    expect(searchWeb).not.toHaveBeenCalled();
  });
});
