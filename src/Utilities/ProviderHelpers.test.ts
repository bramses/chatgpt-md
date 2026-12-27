import { getProviderDefinitions, getProviderDefinition } from "src/Services/Providers/ProviderRegistry";
import { aiProviderFromKeys, aiProviderFromUrl } from "./ProviderHelpers";

it("honors every registered prefix before legacy URL detection", () => {
  for (const { id } of getProviderDefinitions()) {
    expect(aiProviderFromUrl("https://openrouter.ai", `${id}@owner/model`)).toBe(id);
  }
  expect(aiProviderFromUrl(undefined, "local@model")).toBe("ollama");
  expect(aiProviderFromUrl("https://openrouter.ai", "owner/model")).toBe("openrouter");
});

const optInProviders = getProviderDefinitions().filter(({ requiresModelPrefix }) => requiresModelPrefix);

describe.each(optInProviders)("$id opt-in routing", ({ id, defaultUrl, apiKeySetting }) => {
  const url = defaultUrl || "https://gateway.example";
  it("does not switch existing endpoints to the new provider", () => {
    expect(aiProviderFromUrl(url + "/v1", "owner/model")).toBeUndefined();
    expect(aiProviderFromUrl(url, "openai@owner/model")).toBe("openai");
    expect(aiProviderFromUrl(undefined, `owner/${id}@revision`)).toBeUndefined();
  });

  it("leaves key fallback to the legacy providers", () => {
    const added = { [apiKeySetting!]: "test-key" };
    expect(aiProviderFromKeys(added)).toBeNull();
    for (const provider of ["openai", "anthropic", "gemini", "openrouter", "zai"] as const) {
      const key = getProviderDefinition(provider).apiKeySetting!;
      expect(aiProviderFromKeys({ ...added, [key]: "existing" })).toBe(provider);
    }
  });
});
