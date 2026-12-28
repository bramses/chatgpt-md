import { jest } from "@jest/globals";
import { AnthropicAdapter } from "./AnthropicAdapter";
import { AtlasCloudAdapter } from "./AtlasCloudAdapter";
import { GeminiAdapter } from "./GeminiAdapter";
import { LmStudioAdapter } from "./LmStudioAdapter";
import { OpenAIAdapter } from "./OpenAIAdapter";
import { OpenRouterAdapter } from "./OpenRouterAdapter";
import { ZaiAdapter } from "./ZaiAdapter";

describe("model discovery", () => {
  it.each([
    [new OpenAIAdapter(), "/v1"],
    [new LmStudioAdapter(), "/v1"],
    [new OpenRouterAdapter(), "/api/v1"],
    [new AtlasCloudAdapter(), "/v1"],
  ] as const)("uses the configured API path exactly once for %s", async (adapter, path) => {
    const base = "https://gateway.example/proxy";
    const request = jest.fn(async () => ({ data: [] }));
    for (const url of [base, base + "/", base + path, base + path + "///"]) {
      await adapter.fetchModels(url, "fixture", undefined, request);
      expect(request).toHaveBeenLastCalledWith(base + path + "/models", expect.anything(), adapter.type);
    }
  });

  it("keeps GPT-6 text models in the OpenAI picker without including audio models", async () => {
    const request = async () => ({ data: [{ id: "gpt-6.3-astra" }, { id: "gpt-4o-audio-preview" }] });
    const models = await new OpenAIAdapter().fetchModels("https://gateway.example", "fixture", undefined, request);
    expect(models).toEqual(["openai@gpt-6.3-astra"]);
  });
});

describe("provider API path suffixes", () => {
  it.each([
    [new OpenAIAdapter(), "https://api.openai.com", "/v1"],
    [new OpenAIAdapter(), "https://example.com/v1", ""],
    [new AtlasCloudAdapter(), "https://api.atlascloud.ai", "/v1"],
    [new AtlasCloudAdapter(), "https://api.atlascloud.ai/v1", ""],
    [new AnthropicAdapter(), "https://api.anthropic.com", "/v1"],
    [new AnthropicAdapter(), "https://example.com/v1", ""],
    [new GeminiAdapter(), "https://generativelanguage.googleapis.com", "/v1beta"],
    [new GeminiAdapter(), "https://example.com/v1beta", ""],
    [new OpenRouterAdapter(), "https://openrouter.ai", "/api/v1"],
    [new OpenRouterAdapter(), "https://openrouter.ai/api/v1", ""],
  ])("normalizes %s with %s", (adapter, url, suffix) => {
    expect(adapter.getApiPathSuffix(url)).toBe(suffix);
  });

  it("normalizes both Z.AI endpoint modes without duplicating paths", () => {
    const adapter = new ZaiAdapter();

    expect(adapter.getApiPathSuffix("https://api.z.ai")).toBe("/api/paas/v4");
    expect(adapter.getApiPathSuffix("https://api.z.ai/api/paas/v4")).toBe("");
    expect(adapter.getApiPathSuffix("https://api.z.ai/api/anthropic")).toBe("/v1");
    expect(adapter.getApiPathSuffix("https://api.z.ai/api/anthropic/v1")).toBe("");
  });
});
