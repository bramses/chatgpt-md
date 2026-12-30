import { jest } from "@jest/globals";
import { requestUrl } from "obsidian";
import { Logger } from "src/Utilities/Logger";
import { webResultExcerpt } from "./Tools/ToolResultFormatter";
import { ApiAuthService } from "./ApiAuthService";
import { ToolApprovalGateway } from "./Tools/ToolApprovalCoordinator";
import { ToolService } from "./ToolService";
import { WebSearchService } from "./WebSearchService";
import { DEFAULT_SETTINGS } from "src/Models/Config";

const requestUrlMock = jest.mocked(requestUrl);

const firecrawlResponse = {
  success: true,
  data: {
    web: [
      { url: "https://first.example", title: "First", description: "first description", position: 1 },
      { url: "https://second.example", title: "", description: "second description", position: 2 },
      { url: "https://third.example", title: "Third", description: "third description", position: 3 },
    ],
  },
};

function mockJson(json: unknown): void {
  requestUrlMock.mockResolvedValueOnce({ status: 200, headers: {}, arrayBuffer: new ArrayBuffer(0), json, text: "" });
}

function lastRequest(): Exclude<Parameters<typeof requestUrl>[0], string> {
  return requestUrlMock.mock.calls[0][0] as Exclude<Parameters<typeof requestUrl>[0], string>;
}

describe("WebSearchService Firecrawl provider", () => {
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

  it("sends the approved query to Firecrawl Search with the Firecrawl key and plugin identifier", async () => {
    mockJson(firecrawlResponse);

    await service.searchWeb({ query: "obsidian plugins", limit: 3 }, "firecrawl", "firecrawl-test-key");

    expect(requestUrlMock).toHaveBeenCalledTimes(1);
    const request = lastRequest();
    expect(request.url).toBe("https://api.firecrawl.dev/v2/search");
    expect(request.method).toBe("POST");
    expect(request.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: "Bearer firecrawl-test-key",
    });
    expect(JSON.parse(request.body as string)).toEqual({
      query: "obsidian plugins",
      limit: 3,
      origin: "chatgpt-md",
    });
  });

  it("does not search without a Firecrawl key", async () => {
    await expect(service.searchWeb({ query: "obsidian" }, "firecrawl")).resolves.toEqual([]);
    await expect(service.searchWeb({ query: "obsidian" }, "firecrawl", "   ")).resolves.toEqual([]);

    expect(requestUrlMock).not.toHaveBeenCalled();
    expect(showWarning).toHaveBeenCalledWith(expect.stringContaining("Firecrawl search requires an API key"));
  });

  it("maps titles, URLs and excerpts, and limits results", async () => {
    mockJson(firecrawlResponse);

    const results = await service.searchWeb({ query: "obsidian", limit: 2 }, "firecrawl", "key");

    expect(results).toEqual([
      { title: "First", url: "https://first.example", snippet: "first description" },
      { title: "Untitled", url: "https://second.example", snippet: "second description" },
    ]);
  });

  it("bounds long excerpts before review", async () => {
    mockJson({
      success: true,
      data: { web: [{ url: "https://long.example", title: "Long", description: "a".repeat(800) }] },
    });

    const [long] = await service.searchWeb({ query: "obsidian" }, "firecrawl", "key");

    expect(webResultExcerpt(long)).toBe(`${"a".repeat(500)}...`);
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
    mockJson({
      success: true,
      data: { web: [...unusable.map((url) => ({ url, title: "Bad" })), ...firecrawlResponse.data.web] },
    });

    await expect(service.searchWeb({ query: "obsidian", limit: 1 }, "firecrawl", "key")).resolves.toEqual([
      { title: "First", url: "https://first.example", snippet: "first description" },
    ]);
  });

  it("caps the requested result count at the plugin maximum", async () => {
    mockJson(firecrawlResponse);

    await service.searchWeb({ query: "obsidian", limit: 50 }, "firecrawl", "key");

    expect(JSON.parse(lastRequest().body as string).limit).toBe(10);
  });

  it("returns no results for a malformed response", async () => {
    mockJson({ success: true, data: { web: "unexpected" } });

    await expect(service.searchWeb({ query: "obsidian" }, "firecrawl", "key")).resolves.toEqual([]);
    expect(showWarning).not.toHaveBeenCalled();
  });

  it("warns and returns no results when Firecrawl reports a failure", async () => {
    mockJson({ success: false, error: "Insufficient credits" });

    await expect(service.searchWeb({ query: "obsidian" }, "firecrawl", "key")).resolves.toEqual([]);
    expect(showWarning).toHaveBeenCalledWith(expect.stringContaining("Firecrawl web search failed"));
  });

  it("warns and returns no results when the request fails", async () => {
    requestUrlMock.mockRejectedValueOnce(new Error("Request failed, status 401"));

    await expect(service.searchWeb({ query: "obsidian" }, "firecrawl", "key")).resolves.toEqual([]);
    expect(showWarning).toHaveBeenCalledWith(expect.stringContaining("Firecrawl web search failed"));
  });

  it("keeps approved search text and raw request errors out of diagnostics", async () => {
    const debug = jest.spyOn(Logger, "debug");
    requestUrlMock.mockRejectedValueOnce(new Error("Request for private-query using test-credential failed"));

    await service.searchWeb({ query: "private-query" }, "firecrawl", "test-credential");

    const diagnostics = JSON.stringify([
      debug.mock.calls,
      jest.mocked(console.error).mock.calls,
      showWarning.mock.calls,
    ]);
    expect(diagnostics).not.toContain("private-query");
    expect(diagnostics).not.toContain("test-credential");
  });
});

describe("ToolService Firecrawl provider selection", () => {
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

  const firecrawlSettings = {
    ...DEFAULT_SETTINGS,
    enableToolCalling: true,
    webSearchProvider: "firecrawl" as const,
  };

  it("keeps Brave as the default web search provider", () => {
    expect(DEFAULT_SETTINGS.webSearchProvider).toBe("brave");
    expect(DEFAULT_SETTINGS.firecrawlApiKey).toBe("");
  });

  it("offers web search for Firecrawl only when a Firecrawl key is set", () => {
    const withoutKey = { ...firecrawlSettings, webSearchApiKey: "brave-secret" };
    const withKey = { ...firecrawlSettings, firecrawlApiKey: "firecrawl-secret" };
    const searchWeb = jest.fn(async () => []);

    expect(
      createService(withoutKey, searchWeb, createApprovalGateway(true)).getToolsForRequest(withoutKey)?.web_search
    ).toBeUndefined();
    expect(
      createService(withKey, searchWeb, createApprovalGateway(true)).getToolsForRequest(withKey)?.web_search
    ).toBeDefined();
  });

  it("does not offer web search for Firecrawl when tools are disabled", () => {
    const settings = { ...firecrawlSettings, enableToolCalling: false, firecrawlApiKey: "firecrawl-secret" };
    const service = createService(
      settings,
      jest.fn(async () => []),
      createApprovalGateway(true)
    );

    expect(service.getToolsForRequest(settings)?.web_search).toBeUndefined();
  });

  it("dispatches the approved query to Firecrawl with only the dedicated Firecrawl key", async () => {
    const settings = {
      ...firecrawlSettings,
      webSearchApiKey: "brave-secret",
      keenableApiKey: "keenable-secret",
      firecrawlApiKey: "firecrawl-secret",
    };
    const searchWeb = jest.fn(async () => []);
    const service = createService(settings, searchWeb, createApprovalGateway(true));

    await service.handleToolCalls([{ toolCallId: "web", toolName: "web_search", input: { query: "privacy" } }]);

    expect(searchWeb).toHaveBeenCalledWith(
      expect.objectContaining({ query: "privacy" }),
      "firecrawl",
      "firecrawl-secret",
      ""
    );
    expect(JSON.stringify(searchWeb.mock.calls)).not.toContain("brave-secret");
    expect(JSON.stringify(searchWeb.mock.calls)).not.toContain("keenable-secret");
  });

  it("resolves only the dedicated Firecrawl secret when the search runs", async () => {
    const auth = new ApiAuthService();
    const readBrave = jest.spyOn(auth, "resolveWebSearchCredential");
    const readFirecrawl = jest.spyOn(auth, "resolveFirecrawlSearchCredential").mockReturnValue("firecrawl-only");
    const searchWeb = jest.fn(async () => []);
    const approval = createApprovalGateway(false);
    const service = createService(firecrawlSettings, searchWeb, approval, auth);
    const calls = [{ toolCallId: "web", toolName: "web_search", input: { query: "public docs" } }];

    expect(service.getToolsForRequest(firecrawlSettings)?.web_search).toBeDefined();
    readFirecrawl.mockClear();
    await service.handleToolCalls(calls);
    expect(readFirecrawl).not.toHaveBeenCalled();
    approval.approveTool.mockResolvedValueOnce({ approved: true, approvalId: "approval" });
    await service.handleToolCalls(calls);
    expect(readFirecrawl).toHaveBeenCalledTimes(1);
    expect(readBrave).not.toHaveBeenCalled();
    expect(searchWeb).toHaveBeenCalledWith(expect.anything(), "firecrawl", "firecrawl-only", "");
  });

  it("never searches when Firecrawl execution is declined", async () => {
    const settings = { ...firecrawlSettings, firecrawlApiKey: "firecrawl-secret" };
    const searchWeb = jest.fn(async () => []);
    const service = createService(settings, searchWeb, createApprovalGateway(false));

    await service.handleToolCalls([{ toolCallId: "web", toolName: "web_search", input: { query: "privacy" } }]);

    expect(searchWeb).not.toHaveBeenCalled();
  });
});
