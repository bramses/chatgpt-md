import { jest } from "@jest/globals";
import { requestUrl } from "obsidian";
import { DEFAULT_SETTINGS } from "src/Models/Config";
import { Logger } from "src/Utilities/Logger";
import { ApiAuthService } from "./ApiAuthService";
import { ToolApprovalGateway } from "./Tools/ToolApprovalCoordinator";
import { ToolService } from "./ToolService";
import { WebSearchService } from "./WebSearchService";

type Request = Exclude<Parameters<typeof requestUrl>[0], string>;

const requestUrlMock = jest.mocked(requestUrl);
const image = "data:image/png;base64,iVBORw0KGgo=";
const redirect = "https://www.google.com/goto?url=CAESopaque";
const success = { search_metadata: { status: "Success" } };
const noResults = { ...success, error: "Google didn't return any results." };
const searchApiResponse = {
  ...success,
  inline_recipes: [{ title: "Side block", thumbnail: image }],
  organic_results: [
    {
      position: 1,
      title: "First",
      link: "https://first.example/page",
      domain: "first.example",
      snippet: "first snippet",
      date: "Sep 24, 2025",
      favicon: image,
      thumbnail: image,
    },
    { position: 2, title: "Second", link: redirect, domain: "second.example", snippet: "second snippet" },
    { position: 3, link: "https://third.example" },
  ],
};

function response(json: unknown, status = 200) {
  return { status, headers: {}, arrayBuffer: new ArrayBuffer(0), json, text: "" };
}

function mockJson(json: unknown, status = 200): void {
  requestUrlMock.mockResolvedValueOnce(response(json, status));
}

function sentRequest(): Request {
  return requestUrlMock.mock.calls[0][0] as Request;
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

beforeEach(() => {
  requestUrlMock.mockReset();
  // The timeout uses window timers, which the node test environment does not have.
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
      clearTimeout: (timer: number) => clearTimeout(timer),
    },
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

describe("WebSearchService SearchApi provider", () => {
  let showWarning: jest.Mock;
  let service: WebSearchService;
  const search = (limit?: number, key: string | undefined = "searchapi-test-key") =>
    service.searchWeb({ query: "private query & more", limit }, "searchapi", key);

  beforeEach(() => {
    showWarning = jest.fn();
    service = new WebSearchService({ showWarning } as never);
  });

  it("sends only the approved query, with the key in the Authorization header", async () => {
    mockJson(searchApiResponse);

    await search(3, " searchapi-test-key ");

    expect(requestUrlMock).toHaveBeenCalledTimes(1);
    const url = new URL(sentRequest().url);
    expect(url.origin + url.pathname).toBe("https://www.searchapi.io/api/v1/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({ engine: "google", q: "private query & more" });
    expect(sentRequest().method).toBe("GET");
    expect(sentRequest().headers).toEqual({ Accept: "application/json", Authorization: "Bearer searchapi-test-key" });
  });

  it("maps text fields only and names the site of a Google redirect", async () => {
    mockJson(searchApiResponse);

    await expect(search()).resolves.toEqual([
      { title: "First", url: "https://first.example/page", snippet: "Sep 24, 2025 - first snippet" },
      { title: "Second (second.example)", url: redirect, snippet: "second snippet" },
      { title: "https://third.example", url: "https://third.example", snippet: "" },
    ]);
    expect(showWarning).not.toHaveBeenCalled();
  });

  it("falls back to the source name when a redirect has no domain", async () => {
    mockJson({ ...success, organic_results: [{ title: "Post", link: redirect, source: "Medium · Author" }] });

    await expect(search()).resolves.toEqual([{ title: "Post (Medium · Author)", url: redirect, snippet: "" }]);
  });

  it("skips unusable rows before limiting the results", async () => {
    const unusable = [null, {}, { link: "javascript:alert(1)" }, { link: "https://user@example.invalid" }];
    mockJson({ ...success, organic_results: [...unusable, ...searchApiResponse.organic_results] });

    const results = await search(1);

    expect(results.map((result) => result.title)).toEqual(["First"]);
  });

  it("caps the results at the plugin maximum", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ title: `${i}`, link: `https://example.com/${i}` }));
    mockJson({ ...success, organic_results: rows });

    await expect(search(50)).resolves.toHaveLength(10);
  });

  it.each([
    ["Google's no-results message", noResults],
    ["a successful search without rows", success],
    ["an explicit empty list", { organic_results: [] }],
  ])("returns an empty list without a warning for %s", async (_name, json) => {
    mockJson(json);

    await expect(search()).resolves.toEqual([]);
    expect(showWarning).not.toHaveBeenCalled();
  });

  it.each([
    ["401", { error: "secret body" }, 401, /key was rejected \(HTTP 401\).*settings/],
    ["429", { error: "secret body" }, 429, /too many requests \(HTTP 429\)/],
    ["500", null, 500, /HTTP 500/],
    ["another error on a 200", { ...searchApiResponse, error: "secret body" }, 200, /reported an error \(HTTP 200\)/],
    ["the no-results message without a status", { error: noResults.error }, 200, /reported an error/],
    ["an unfinished search", { search_metadata: { status: "Processing" }, organic_results: [] }, 200, /not complete/],
    ["a response without a status or rows", {}, 200, /not complete/],
    ["malformed rows", { ...success, organic_results: "unexpected" }, 200, /unexpected response/],
    ["rows without a usable link", { ...success, organic_results: [{ title: "x" }] }, 200, /no usable links/],
  ])("warns and throws for %s", async (_name, json, status, message) => {
    mockJson(json, status);

    await expect(search()).rejects.toThrow(message);
    expect(showWarning).toHaveBeenCalledWith(expect.stringMatching(message));
    expect(JSON.stringify(showWarning.mock.calls)).not.toContain("secret body");
  });

  it("throws for a body that is not JSON", async () => {
    const invalid = Object.defineProperty(response(null), "json", {
      get: () => {
        throw new SyntaxError("Unexpected token <");
      },
    });
    requestUrlMock.mockResolvedValueOnce(invalid);

    await expect(search()).rejects.toThrow("unexpected response (HTTP 200)");
  });

  it("stops waiting after 30 seconds", async () => {
    jest.useFakeTimers();
    requestUrlMock.mockReturnValueOnce(new Promise(() => undefined) as never);

    const outcome = expect(search()).rejects.toThrow("no response within 30 seconds");
    await jest.advanceTimersByTimeAsync(30_000);

    await outcome;
    expect(showWarning).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["missing", " ", /no key is set.*settings/],
    ["not a valid header value", "bad\nkey", /invalid characters.*settings/],
  ])("sends nothing when the key is %s", async (_name, key, message) => {
    await expect(search(5, key)).rejects.toThrow(message);
    expect(requestUrlMock).not.toHaveBeenCalled();
  });

  it("keeps the query and the key out of diagnostics when the request fails", async () => {
    const spies = [
      jest.spyOn(Logger, "debug"),
      jest.spyOn(Logger, "error"),
      jest.spyOn(console, "error").mockImplementation(() => undefined),
    ];
    requestUrlMock.mockRejectedValueOnce(new Error("private query with searchapi-test-key failed"));

    const error = await search().catch((reason: Error) => reason.message);

    const diagnostics = JSON.stringify([error, showWarning.mock.calls, ...spies.map((spy) => spy.mock.calls)]);
    expect(diagnostics).toContain("could not reach the API");
    expect(diagnostics).not.toContain("private query");
    expect(diagnostics).not.toContain("searchapi-test-key");
  });

  it("answers two simultaneous searches independently", async () => {
    requestUrlMock.mockImplementation((async (request: Request) => {
      const q = new URL(request.url).searchParams.get("q")!;
      return response({ ...success, organic_results: [{ title: q, link: `https://example.com/${q}` }] });
    }) as never);

    const results = await Promise.all(
      ["one", "two"].map((query) => service.searchWeb({ query }, "searchapi", "searchapi-test-key"))
    );

    expect(results.map(([result]) => result.title)).toEqual(["one", "two"]);
  });
});

describe("ToolService SearchApi provider selection", () => {
  const calls = [{ toolCallId: "web", toolName: "web_search", input: { query: "public docs" } }];
  const settings = {
    ...DEFAULT_SETTINGS,
    enableToolCalling: true,
    webSearchProvider: "searchapi" as const,
    webSearchApiKey: "brave-secret",
    keenableApiKey: "keenable-secret",
    searchApiApiKey: "searchapi-secret",
  };

  function createService(current: typeof DEFAULT_SETTINGS = settings, auth = new ApiAuthService()) {
    const approval: jest.Mocked<ToolApprovalGateway> = {
      approveTool: jest.fn(async () => ({ approved: true, approvalId: "approval" })),
      approveVaultResults: jest.fn(async (_query, results) => ({ approved: true, approvedResults: results })),
      approveWebResults: jest.fn(async (_query, results) => ({ approved: true, approvedResults: results })),
    };
    const notifications = { showWarning: jest.fn() } as never;
    const service = new ToolService(
      {} as never,
      {} as never,
      notifications,
      current,
      undefined,
      undefined,
      approval,
      auth
    );
    return { service, approval };
  }

  async function modelContext(service: ToolService): Promise<string> {
    const { contextMessages } = await service.processToolResults(calls, await service.handleToolCalls(calls));
    return contextMessages.map((message) => message.content).join("\n");
  }

  it("offers web search only when tools are enabled and a SearchApi key is set", () => {
    const offered = (current: typeof DEFAULT_SETTINGS) =>
      createService(current).service.getToolsForRequest(current)?.web_search !== undefined;

    expect(offered(settings)).toBe(true);
    expect(offered({ ...settings, searchApiApiKey: "" })).toBe(false);
    expect(offered({ ...settings, enableToolCalling: false })).toBe(false);
  });

  it("shares approved text with the model and never base64 images", async () => {
    mockJson(searchApiResponse);
    const { service, approval } = createService();

    const context = await modelContext(service);

    expect(context).toContain("Title: Second (second.example)");
    expect(context).toContain("first snippet");
    expect(context).not.toContain("data:image");
    expect(JSON.stringify(approval.approveWebResults.mock.calls)).not.toContain("data:image");
  });

  it("shares only the selected result", async () => {
    mockJson(searchApiResponse);
    const { service, approval } = createService();
    approval.approveWebResults.mockImplementationOnce(async (_query, [first]) => ({
      approved: true,
      approvedResults: [first],
    }));

    const context = await modelContext(service);

    expect(context).toContain("first snippet");
    expect(context).not.toContain("second snippet");
  });

  it("tells the model that a failed search failed, not that nothing was found", async () => {
    mockJson({}, 429);
    const failed = await modelContext(createService().service);
    expect(failed).toContain("search failed");
    expect(failed).not.toContain("no results");

    mockJson(noResults);
    expect(await modelContext(createService().service)).toContain("no results found");
  });

  it("resolves and sends only the SearchApi secret, after approval", async () => {
    const auth = new ApiAuthService();
    const others = [
      jest.spyOn(auth, "resolveWebSearchCredential"),
      jest.spyOn(auth, "resolveKeenableSearchCredential"),
    ];
    const readSearchApi = jest.spyOn(auth, "resolveSearchApiCredential");
    const { service, approval } = createService(settings, auth);

    approval.approveTool.mockResolvedValueOnce({ approved: false, approvalId: "approval" });
    expect(await modelContext(service)).toBe("");
    expect(readSearchApi).not.toHaveBeenCalled();
    expect(requestUrlMock).not.toHaveBeenCalled();

    mockJson(searchApiResponse);
    await service.handleToolCalls(calls);
    expect(sentRequest().headers).toMatchObject({ Authorization: "Bearer searchapi-secret" });
    expect(JSON.stringify(requestUrlMock.mock.calls)).not.toMatch(/brave-secret|keenable-secret/);
    others.forEach((read) => expect(read).not.toHaveBeenCalled());
  });
});
