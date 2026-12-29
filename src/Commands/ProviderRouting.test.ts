import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { HORIZONTAL_LINE_MD } from "src/Constants";
import { createChatWorkspace } from "src/__mocks__/chatWorkspace";
import { ServiceContainer } from "src/core/ServiceContainer";
import { ApiService } from "src/Services/ApiService";
import { getProviderDefinition } from "src/Services/Providers/ProviderRegistry";
import { ChatHandler } from "./ChatHandler";
import { InferTitleHandler } from "./InferTitleHandler";
import { StopStreamingHandler } from "./StopStreamingHandler";

afterEach(() => {
  jest.restoreAllMocks();
});

// Keep the real commands, host check and SDK, replacing only the network boundary.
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
  jest.spyOn(ApiService.prototype, "createFetchAdapter").mockReturnValue(async (url, init) => {
    const { model } = JSON.parse(String(init?.body)) as { model: string };
    requests.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), model });
    if (String(url).endsWith("/responses")) {
      return Response.json({
        id: "resp_1",
        object: "response",
        created_at: 1700000000,
        status: "completed",
        model,
        output: [
          {
            type: "message",
            id: "msg_1",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: "Test response", annotations: [] }],
          },
        ],
        usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 },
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
  return { ...notes, chat, title, services, checkHost, authorize, requests };
}

it("keeps an approved keyless local URL working for a bare model", async () => {
  const url = "http://localhost:1234/v1";
  const t = setup({ model: "local-chat", url });
  t.services.settingsService.updateSettings({
    apiKey: "",
    autoInferTitle: false,
    trustedCustomHosts: "openai http://127.0.0.1:1234",
  });
  await t.chat();
  expect(t.requests).toHaveLength(1);
  expect(t.requests[0]).toMatchObject({ url: url + "/responses", model: "local-chat" });
});

it.each([
  ["gpt-6.3-astra", "/responses"],
  ["claude-opus-5-6", "/chat/completions"],
  ["gemini-4-argon", "/chat/completions"],
])("uses the same Xindu endpoint for %s chat and title generation", async (model, endpoint) => {
  const t = setup({ model: `xindu@${model}` });
  t.services.settingsService.updateSettings({ xinduApiKeySecretId: "xindu" });
  await t.chat();
  const request = { url: "https://xindu.xyz/v1" + endpoint, model, auth: "Bearer synthetic-xindu" };
  expect(t.requests).toEqual([request, request]);
  expect(t.file.path).toBe("Chats/Test response.md");
});

describe.each(["atlascloud", "xindu"] as const)("%s routing", (id) => {
  const { credential, defaultUrl, urlSetting } = getProviderDefinition(id);
  const model = `${id}@owner/model`;

  it("does not send chat or title requests without a provider key", async () => {
    const t = setup({ model });
    await expect(t.chat()).rejects.toThrow("API key is missing");
    await t.title();
    expect(t.requests).toEqual([]);
  });

  it("uses the selected provider for chat and automatic title inference", async () => {
    const t = setup({ model, [credential!.secretIdSetting]: "unrelated" });
    t.services.settingsService.updateSettings({ [credential!.secretIdSetting]: id });
    await t.chat();
    expect(t.authorize).toHaveBeenNthCalledWith(1, [id], defaultUrl);
    expect(t.authorize).toHaveBeenNthCalledWith(2, [id], defaultUrl, { prompt: false });
    const base = id === "xindu" ? "https://xindu.xyz/v1" : "https://api.atlascloud.ai/v1";
    const request = { url: `${base}/chat/completions`, auth: `Bearer synthetic-${id}`, model: "owner/model" };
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
