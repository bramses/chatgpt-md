import { getProviderDefinitions, getProviderDefinition } from "src/Services/Providers/ProviderRegistry";
import { aiProviderFromKeys, aiProviderFromUrl } from "./ProviderHelpers";

it("honors every registered prefix before legacy URL detection", () => {
  for (const { id } of getProviderDefinitions()) {
    expect(aiProviderFromUrl("https://openrouter.ai", `${id}@owner/model`)).toBe(id);
  }
  expect(aiProviderFromUrl(undefined, "local@model")).toBe("ollama");
  expect(aiProviderFromUrl("https://openrouter.ai", "owner/model")).toBe("openrouter");
});

describe.each(["atlascloud", "trustedrouter"] as const)("%s opt-in routing", (id) => {
  const { defaultUrl, apiKeySetting } = getProviderDefinition(id);
  it("does not switch existing endpoints to the new provider", () => {
    expect(aiProviderFromUrl(defaultUrl + "/v1", "owner/model")).toBeUndefined();
    expect(aiProviderFromUrl(defaultUrl, "openai@owner/model")).toBe("openai");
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
