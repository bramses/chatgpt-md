import { getCredentialDefinitions } from "src/Services/Providers/ProviderRegistry";
import { parseSettingValue } from "./ChatGPT_MDSettingsTab";
import { createSettingsSchema, SettingDefinition } from "./settingsSchema";
import { DEFAULT_SETTINGS } from "src/Models/Config";

function numericSetting(id: SettingDefinition["id"], name = "Value"): SettingDefinition {
  return { id, name, description: "", type: "text", valueType: "number", group: "Test" };
}

describe("credential settings schema", () => {
  it("associates all legacy fields with distinct reference fields", () => {
    const credentials = createSettingsSchema(DEFAULT_SETTINGS).filter((setting) => setting.type === "credential");

    const fields = getCredentialDefinitions()
      .map((c) => [c.legacySetting, c.secretIdSetting].join(":"))
      .sort();
    expect(credentials.map((s) => [s.id, s.secretIdSetting].join(":")).sort()).toEqual(fields);
    expect(new Set(credentials.map((setting) => setting.id)).size).toBe(credentials.length);
    expect(new Set(credentials.map((setting) => setting.secretIdSetting)).size).toBe(credentials.length);
  });
});

describe("parseSettingValue", () => {
  it("parses finite numeric values", () => {
    expect(parseSettingValue(numericSetting("openaiDefaultMaxTokens"), "800")).toBe(800);
  });

  it("rejects empty and non-numeric values", () => {
    expect(() => parseSettingValue(numericSetting("openaiDefaultMaxTokens"), "")).toThrow("valid number");
    expect(() => parseSettingValue(numericSetting("openaiDefaultMaxTokens"), "abc")).toThrow("valid number");
  });

  it.each(["atlascloud"] as const)("validates %s sampling parameters", (provider) => {
    expect(() => parseSettingValue(numericSetting(`${provider}DefaultTemperature`), "3")).toThrow();
    expect(() => parseSettingValue(numericSetting(`${provider}DefaultTopP`), "1.1")).toThrow();
    expect(() => parseSettingValue(numericSetting(`${provider}DefaultPresencePenalty`), "-3")).toThrow();
    expect(() => parseSettingValue(numericSetting(`${provider}DefaultFrequencyPenalty`), "3")).toThrow();
  });

  it("enforces documented ranges", () => {
    expect(parseSettingValue(numericSetting("headingLevel", "Heading Level"), "6")).toBe(6);
    expect(() => parseSettingValue(numericSetting("headingLevel", "Heading Level"), "7")).toThrow("between 0 and 6");
    expect(() => parseSettingValue(numericSetting("maxWebSearchResults"), "0")).toThrow("between 1 and 10");
  });
});

describe("OpenAI-compatible setup", () => {
  const fields = createSettingsSchema(DEFAULT_SETTINGS).filter((setting) => setting.group === "OpenAI-compatible");
  it("keeps the URL, optional secret and manual model in one place", () => {
    expect(fields.map(({ id }) => id)).toEqual(["compatibleUrl", "compatibleApiKey", "compatibleDefaultModel"]);
    expect(fields[1]).toMatchObject({ type: "credential", secretIdSetting: "compatibleApiKeySecretId" });
  });

  it("supports disabling the gateway and rejects URLs containing credentials", () => {
    expect(parseSettingValue(fields[0], "  ")).toBe("");
    expect(parseSettingValue(fields[0], " https://gateway.example/custom/ ")).toBe("https://gateway.example/custom/");
    expect(() => parseSettingValue(fields[0], "https://gateway.example/v1?token=synthetic")).toThrow("base URL");
    expect(() => parseSettingValue(fields[0], "https://user:pass@gateway.example")).toThrow("base URL");
  });
});

describe("search provider setting", () => {
  it("offers Parallel and Keenable in the existing provider dropdown while keeping Brave as default", () => {
    const setting = createSettingsSchema(DEFAULT_SETTINGS).find((item) => item.id === "webSearchProvider");
    expect(setting?.options).toHaveProperty("parallel", "Parallel (keyless)");
    expect(setting?.options).toHaveProperty("keenable", "Keenable");
    expect(setting?.options).toHaveProperty("brave");
    expect(setting?.options).toHaveProperty("custom");
    expect(DEFAULT_SETTINGS.webSearchProvider).toBe("brave");
  });
});
