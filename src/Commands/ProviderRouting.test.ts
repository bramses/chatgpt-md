import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { HORIZONTAL_LINE_MD } from "src/Constants";
import { createChatWorkspace } from "src/__mocks__/chatWorkspace";
import { ServiceContainer } from "src/core/ServiceContainer";
import { getProviderDefinition } from "src/Services/Providers/ProviderRegistry";
import { ChatHandler } from "./ChatHandler";
import { InferTitleHandler } from "./InferTitleHandler";
import { StopStreamingHandler } from "./StopStreamingHandler";

afterEach(() => {
  jest.restoreAllMocks();
});

// Run the real commands, SDK and browser/mobile transport. Stub only the final network call.
function setup(frontmatter: Record<string, unknown>) {
  const notes = createChatWorkspace("20240101120000");
  notes.file.content = ["one", "two", "three", "four", "five"].join(HORIZONTAL_LINE_MD);
  Object.assign(notes.app, {
    secretStorage: { getSecret: (id: string) => `synthetic-${id}`, setSecret: jest.fn(), listSecrets: () => [] },
  });
  const services = ServiceContainer.create(notes.app, { addStatusBarItem: () => ({ setText: jest.fn() }) } as never);
  services.settingsService.updateSettings({ autoInferTitle: true, apiKey: "synthetic-openai" });
  jest.spyOn(services.frontmatterManager, "readFrontmatter").mockReturnValue({ stream: false, ...frontmatter });
  const checkHost = services.hostTrustService.authorizeRequestUrl.bind(services.hostTrustService);
  const authorize = jest.spyOn(services.hostTrustService, "authorizeRequestUrl");
  const requests: { url: string; auth: string | null; model: string }[] = [];
  const bodies: { model: string; messages: { role: string; content: string }[]; stream?: boolean }[] = [];
  Object.assign(globalThis, { window: globalThis });
  jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const body = JSON.parse(String(init?.body)) as (typeof bodies)[number];
    bodies.push(body);
    const { model } = body;
    requests.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), model });
    if (String(url).endsWith("/responses")) {
      return Response.json({
        id: "response",
        model,
        created_at: 1700000000,
        output: [
          {
            id: "message",
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Test response", annotations: [] }],
          },
        ],
        usage: { input_tokens: 2, output_tokens: 3 },
      });
    }
    if (body.stream) {
      const chunk = {
        id: "test",
        object: "chat.completion.chunk",
        created: 1700000000,
        model,
        choices: [{ index: 0, delta: { role: "assistant", content: "Streamed reply" }, finish_reason: "stop" }],
      };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
        headers: { "content-type": "text/event-stream" },
      });
    }
    return Response.json({
      id: "test",
      object: "chat.completion",
      created: 1700000000,
      model,
      choices: [{ index: 0, message: { role: "assistant", content: "Test response" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
    });
  });
  const stop = new StopStreamingHandler(services);
  const chat = () => new ChatHandler(services, stop).execute(notes.editor, notes.view);
  const title = () => new InferTitleHandler(services, stop).execute(notes.editor, notes.view);
  return { ...notes, chat, title, services, checkHost, authorize, requests, bodies };
}

describe.each(["atlascloud"] as const)("%s routing", (id) => {
  const { credential, defaultUrl, urlSetting } = getProviderDefinition(id);
  const model = `${id}@owner/model`;

  it("uses the selected provider for chat and automatic title inference", async () => {
    const t = setup({ model, [credential!.secretIdSetting]: "unrelated" });
    t.services.settingsService.updateSettings({ [credential!.secretIdSetting]: id });
    await t.chat();
    expect(t.authorize).toHaveBeenNthCalledWith(1, [id], defaultUrl);
    expect(t.authorize).toHaveBeenNthCalledWith(2, [id], defaultUrl, { prompt: false });
    const request = { url: `${defaultUrl}/v1/chat/completions`, auth: `Bearer synthetic-${id}`, model: "owner/model" };
    expect(t.requests).toEqual([request, request]);
    expect(t.file.path).toBe("Chats/Test response.md");
  });

  it("uses the configured compatible endpoint and key for a standalone title", async () => {
    const url = "https://gateway.example/proxy/v1/";
    const t = setup({ model, [credential!.legacySetting]: "unrelated" });
    t.services.settingsService.updateSettings({ [credential!.legacySetting]: "synthetic-custom", [urlSetting]: url });
    await t.title();
    expect(t.authorize).toHaveBeenCalledWith([id], url);
    expect(t.requests).toEqual([
      { url: url + "chat/completions", auth: "Bearer synthetic-custom", model: "owner/model" },
    ]);
  });

  it.each([
    { aiService: id, model: "owner/model" },
    { aiService: "openai", model },
    { aiService: id, model: "openai@owner/model" },
  ])("stops before dispatch when the service and model disagree ($aiService / $model)", async (frontmatter) => {
    const t = setup(frontmatter);
    t.authorize.mockResolvedValue(true);
    await t.chat();
    await t.title();
    expect(t.editor.getValue).not.toHaveBeenCalled();
    expect(t.requests).toEqual([]);
  });

  it("does not reuse another provider's host approval for the OpenAI title fallback", async () => {
    const t = setup({ model: "owner/model", url: defaultUrl });
    t.services.settingsService.updateSettings({
      apiKey: "",
      apiKeySecretId: "openai",
      anthropicApiKey: "synthetic-legacy",
      trustedCustomHosts: `anthropic ${defaultUrl}`,
    });
    t.authorize.mockImplementation((ids, url) => t.checkHost(ids, url, { prompt: false }));
    await t.title();
    expect(t.authorize).toHaveBeenCalledWith(["anthropic", "openai"], defaultUrl);
    expect(t.requests).toEqual([]);
  });

  it.each(["chat", "title"] as const)("does not trust an unprefixed model on the %s path", async (command) => {
    const t = setup({ model: "owner/model", url: defaultUrl });
    t.services.settingsService.updateSettings({ [credential!.legacySetting]: "synthetic-other" });
    t.authorize.mockImplementation((ids, url) => t.checkHost(ids, url, { prompt: false }));
    await t[command]();
    expect(t.authorize).toHaveBeenCalledWith(["openai"], defaultUrl);
    expect(t.editor.getValue).not.toHaveBeenCalled();
    expect(t.requests).toEqual([]);
  });
});

describe("OpenAI-compatible gateway", () => {
  const base = "https://gateway.example/tenant/v1";
  const model = "compatible@owner/chat@revision";
  const settings = { compatibleUrl: base, compatibleApiKeySecretId: "gateway" };

  it.each([false, true])(
    "sends a system message and the gateway credential for chat and title (stream %s)",
    async (stream) => {
      const t = setup({ model, stream, compatibleApiKeySecretId: "unrelated", compatibleUrl: "https://wrong.example" });
      t.services.settingsService.updateSettings({
        ...settings,
        compatibleUrl: base + "/chat/completions/",
        pluginSystemMessage: "Synthetic system prompt",
        defaultChatFrontmatter: "model: openai@old\nurl: https://unrelated.example/v1",
      });
      await t.chat();
      const expected = {
        url: base + "/chat/completions",
        model: "owner/chat@revision",
        auth: "Bearer synthetic-gateway",
      };
      expect(t.requests).toEqual([expected, expected]);
      expect(t.bodies[0].messages[0]).toMatchObject({ role: "system", content: "Synthetic system prompt" });
      expect(Boolean(t.bodies[0].stream)).toBe(stream);
      expect(t.bodies[1].stream).toBeFalsy();
      expect(t.authorize).toHaveBeenLastCalledWith(["compatible"], base + "/chat/completions/", { prompt: false });
      expect(t.file.path).toBe("Chats/Test response.md");
      if (stream) expect(t.file.content).toContain("Streamed reply");
    }
  );

  it("uses a keyless custom path for standalone title inference even with a stored OpenAI key", async () => {
    const t = setup({ model, compatibleApiKey: "unrelated" });
    t.services.settingsService.updateSettings({ compatibleUrl: "http://localhost:8111/custom/" });
    await t.title();
    expect(t.requests).toEqual([
      { url: "http://localhost:8111/custom/chat/completions", auth: null, model: "owner/chat@revision" },
    ]);
  });

  it("keeps a legacy chat on the OpenAI Responses API", async () => {
    const t = setup({ model: "gpt-4.1-mini", presence_penalty: null, frequency_penalty: null });
    t.services.settingsService.updateSettings({ ...settings, autoInferTitle: false });
    await t.chat();
    expect(t.requests).toEqual([
      { url: "https://api.openai.com/v1/responses", auth: "Bearer synthetic-openai", model: "gpt-4.1-mini" },
    ]);
  });

  it("leaves search-preview routing on the OpenAI chat endpoint", async () => {
    const t = setup({ model: "openai@gpt-4o-search-preview", temperature: null });
    t.services.settingsService.updateSettings({ ...settings, autoInferTitle: false });
    await t.chat();
    expect(t.requests).toEqual([
      {
        url: "https://api.openai.com/v1/chat/completions",
        auth: "Bearer synthetic-openai",
        model: "gpt-4o-search-preview",
      },
    ]);
  });

  it.each([
    { note: { model, url: "https://other.example" }, configured: "" },
    { note: { model, compatibleUrl: base }, configured: "" },
    { note: { model, url: "https://user:pass@gateway.example" }, configured: base },
    { note: { model, url: "https://gateway.example/v1?key=value" }, configured: base },
    { note: { model, url: "https://approved.example" }, configured: "bad-address" },
    { note: { model: "compatible@" }, configured: base },
    { note: { model: "owner/model", aiService: "compatible" }, configured: base },
    { note: { model, aiService: "openai" }, configured: base },
  ])("stops an incomplete or conflicting route before reading the note ($#)", async ({ note, configured }) => {
    const t = setup(note);
    t.services.settingsService.updateSettings({ ...settings, compatibleUrl: configured });
    await t.chat();
    await t.title();
    expect(t.authorize).not.toHaveBeenCalled();
    expect(t.editor.getValue).not.toHaveBeenCalled();
    expect(t.requests).toEqual([]);
  });

  it.each(["chat", "title"] as const)("checks a note override before reading text for %s", async (command) => {
    const url = "https://other.example/custom";
    const t = setup({ model, url });
    t.services.settingsService.updateSettings({
      ...settings,
      trustedCustomHosts: "openai https://other.example",
      defaultChatFrontmatter: `url: ${url}`,
    });
    t.authorize.mockImplementation((ids, target) => t.checkHost(ids, target, { prompt: false }));
    await t[command]();
    expect(t.authorize).toHaveBeenCalledWith(["compatible"], url);
    expect(t.editor.getValue).not.toHaveBeenCalled();
    expect(t.requests).toEqual([]);
  });

  it("requires compatible approval for a custom host even if only an automatic title remains", async () => {
    const t = setup({ model, url: "https://approved.example/api" });
    t.services.settingsService.updateSettings({
      ...settings,
      trustedCustomHosts: "compatible https://approved.example",
    });
    t.authorize.mockImplementation(async (ids, target, options) => {
      const allowed = await t.checkHost(ids, target, { prompt: false });
      if (options?.prompt !== false) t.services.settingsService.updateSettings({ trustedCustomHosts: "" });
      return allowed;
    });
    await t.chat();
    expect(t.requests).toEqual([
      {
        url: "https://approved.example/api/chat/completions",
        auth: "Bearer synthetic-gateway",
        model: "owner/chat@revision",
      },
    ]);
    expect(t.authorize).toHaveBeenCalledTimes(2);
  });
});

// The README's MartLLM walkthrough, checked with synthetic data. MartLLM adds `cost_usd` to `usage`
// (streaming: an extra chunk with no choices before [DONE]); the reply must still render.
describe("MartLLM setup example", () => {
  const base = "https://api.martllm.com/v1";
  const model = "compatible@deepseek/deepseek-v4-pro";
  const usage = { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5, cost_usd: 0.00000021 };

  function withMartLLMUsage(t: ReturnType<typeof setup>) {
    const reply = jest.mocked(globalThis.fetch).getMockImplementation()!;
    jest.mocked(globalThis.fetch).mockImplementation(async (url, init) => {
      const response = await reply(url, init);
      if (response.headers.get("content-type")?.includes("text/event-stream")) {
        const chunk = {
          id: "test",
          object: "chat.completion.chunk",
          created: 1700000000,
          model: "x",
          choices: [],
          usage,
        };
        const text = (await response.text()).replace("data: [DONE]", `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]`);
        return new Response(text, { headers: { "content-type": "text/event-stream" } });
      }
      const body = (await response.json()) as Record<string, unknown>;
      return Response.json({ ...body, usage });
    });
    return t;
  }

  it.each([false, true])("sends chat and title to MartLLM with the selected key (stream %s)", async (stream) => {
    const t = withMartLLMUsage(setup({ model, stream }));
    t.services.settingsService.updateSettings({
      compatibleUrl: base,
      compatibleApiKeySecretId: "martllm",
      compatibleDefaultModel: model,
    });
    await t.chat();
    const expected = {
      url: "https://api.martllm.com/v1/chat/completions",
      auth: "Bearer synthetic-martllm",
      model: "deepseek/deepseek-v4-pro",
    };
    expect(t.requests).toEqual([expected, expected]);
    expect(t.authorize).toHaveBeenNthCalledWith(1, ["compatible"], base);
    expect(t.file.path).toBe("Chats/Test response.md");
    expect(t.file.content).toContain(stream ? "Streamed reply" : "Test response");
  });
});
