import { ChatGPT_MDSettings, DEFAULT_SETTINGS } from "src/Models/Config";
import {
  describeRequestUrl,
  formatTrustedCustomHost,
  getConfiguredProviderUrl,
  getProviderLabel,
  getRequestProviderIds,
  getRequestUrlOrigin,
  isUrlTrustedForProvider,
  parseTrustedCustomHosts,
  withTrustedCustomHost,
} from "src/Utilities/HostTrust";

const ATTACKER_URL = "http://127.0.0.1:18931/v1";

function settingsWith(overrides: Partial<ChatGPT_MDSettings> = {}): ChatGPT_MDSettings {
  return { ...DEFAULT_SETTINGS, apiKey: "sk-test", anthropicApiKey: "sk-ant", ...overrides };
}

describe("getRequestUrlOrigin", () => {
  it("returns the origin for http(s) URLs", () => {
    expect(getRequestUrlOrigin("https://api.openai.com/v1")).toBe("https://api.openai.com");
    expect(getRequestUrlOrigin(" http://127.0.0.1:18931 ")).toBe("http://127.0.0.1:18931");
    expect(getRequestUrlOrigin("HTTPS://API.OPENAI.COM:443/v1")).toBe("https://api.openai.com");
  });

  it("treats localhost as 127.0.0.1, matching the desktop transport", () => {
    expect(getRequestUrlOrigin("http://localhost:11434/v1")).toBe("http://127.0.0.1:11434");
  });

  it("returns null for unparsable or non-http values", () => {
    expect(getRequestUrlOrigin("")).toBeNull();
    expect(getRequestUrlOrigin("not a url")).toBeNull();
    expect(getRequestUrlOrigin("file:///etc/passwd")).toBeNull();
    expect(getRequestUrlOrigin(undefined)).toBeNull();
    expect(getRequestUrlOrigin(42)).toBeNull();
  });
});

describe("isUrlTrustedForProvider", () => {
  it("trusts the Atlas Cloud default address for atlascloud only", () => {
    expect(isUrlTrustedForProvider("https://api.atlascloud.ai/v1", "atlascloud", settingsWith())).toBe(true);
    expect(isUrlTrustedForProvider("https://api.atlascloud.ai/v1", "openai", settingsWith())).toBe(false);
    expect(isUrlTrustedForProvider(ATTACKER_URL, "atlascloud", settingsWith())).toBe(false);
  });

  it("trusts the TrustedRouter default address for trustedrouter only", () => {
    expect(isUrlTrustedForProvider("https://api.trustedrouter.com/v1", "trustedrouter", settingsWith())).toBe(true);
    expect(isUrlTrustedForProvider("https://api.trustedrouter.com/v1", "openai", settingsWith())).toBe(false);
    expect(isUrlTrustedForProvider(ATTACKER_URL, "trustedrouter", settingsWith())).toBe(false);
  });

  it("allows the address configured in settings", () => {
    expect(isUrlTrustedForProvider("https://api.openai.com/v1", "openai", settingsWith())).toBe(true);
  });

  it("allows a custom address configured in settings, on any path", () => {
    const settings = settingsWith({ openaiUrl: "https://proxy.example/openai" });
    expect(isUrlTrustedForProvider("https://proxy.example/other/path", "openai", settings)).toBe(true);
  });

  it("allows an address from the default chat frontmatter", () => {
    const settings = settingsWith({ defaultChatFrontmatter: "url: https://default.example/v1" });
    expect(isUrlTrustedForProvider("https://default.example/v1", "openai", settings)).toBe(true);
  });

  it("denies an attacker-chosen host even with a provider-like path", () => {
    expect(isUrlTrustedForProvider(ATTACKER_URL, "openai", settingsWith())).toBe(false);
  });

  it("denies the same host on a different port or scheme", () => {
    const settings = settingsWith({ openaiUrl: "https://api.openai.com" });
    expect(isUrlTrustedForProvider("http://api.openai.com/v1", "openai", settings)).toBe(false);
    expect(isUrlTrustedForProvider("https://api.openai.com:8443/v1", "openai", settings)).toBe(false);
  });

  it("denies an unparsable URL", () => {
    expect(isUrlTrustedForProvider("not a url", "openai", settingsWith())).toBe(false);
  });

  it("never trusts an unknown provider id", () => {
    expect(isUrlTrustedForProvider("https://api.openai.com/v1", "not-a-provider", settingsWith())).toBe(false);
    expect(isUrlTrustedForProvider(ATTACKER_URL, "not-a-provider", settingsWith())).toBe(false);
  });

  it("denies other hosts for keyless local providers too, since note content is still sent", () => {
    const settings = settingsWith({ ollamaUrl: "http://localhost:11434" });
    expect(isUrlTrustedForProvider("http://localhost:11434/v1", "ollama", settings)).toBe(true);
    expect(isUrlTrustedForProvider("http://127.0.0.1:11434/v1", "ollama", settings)).toBe(true);
    expect(isUrlTrustedForProvider("http://192.168.1.5:11434", "ollama", settings)).toBe(false);
  });

  it("allows a host the user approved for that provider only", () => {
    const entry = formatTrustedCustomHost("openai", "http://127.0.0.1:18931");
    const settings = settingsWith({ trustedCustomHosts: `anthropic https://other.example\n${entry}` });
    expect(isUrlTrustedForProvider(ATTACKER_URL, "openai", settings)).toBe(true);
    expect(isUrlTrustedForProvider(ATTACKER_URL, "anthropic", settings)).toBe(false);
  });
});

describe("getRequestProviderIds", () => {
  it("returns the service and the model's provider without duplicates", () => {
    expect(getRequestProviderIds("ollama", "openai@gpt-4o", ATTACKER_URL)).toEqual(["ollama", "openai"]);
    expect(getRequestProviderIds("openai", "openai@gpt-4o", "https://api.openai.com")).toEqual(["openai"]);
    expect(getRequestProviderIds("anthropic", "claude-3", "https://api.anthropic.com")).toEqual(["anthropic"]);
  });

  it("falls back to the service when the model implies nothing", () => {
    expect(getRequestProviderIds("openai", "gpt-4o-mini", ATTACKER_URL)).toEqual(["openai"]);
  });
});

describe("trusted host list", () => {
  it("parses lines and ignores blanks", () => {
    expect(parseTrustedCustomHosts("a https://a.example\n\n  b https://b.example  \n")).toEqual([
      "a https://a.example",
      "b https://b.example",
    ]);
    expect(parseTrustedCustomHosts(undefined)).toEqual([]);
  });

  it("appends without duplicating", () => {
    const first = withTrustedCustomHost("", "openai", "https://a.example");
    expect(first).toBe("openai https://a.example");
    expect(withTrustedCustomHost(first, "openai", "https://a.example")).toBe(first);
    expect(withTrustedCustomHost(first, "anthropic", "https://a.example").split("\n")).toHaveLength(2);
  });
});

describe("display helpers", () => {
  it("shows the origin when parsable and the raw value otherwise", () => {
    expect(describeRequestUrl("https://user@evil.example/path")).toBe("https://evil.example");
    expect(describeRequestUrl(" not a url ")).toBe("not a url");
  });

  it("describes the provider by label and its configured address", () => {
    expect(getProviderLabel("openai")).toBe("OpenAI");
    expect(getProviderLabel("unknown-id")).toBe("unknown-id");
    expect(getConfiguredProviderUrl(settingsWith({ openaiUrl: "https://proxy.example" }), "openai")).toBe(
      "https://proxy.example"
    );
    expect(getConfiguredProviderUrl(settingsWith(), "anthropic")).toBe("https://api.anthropic.com");
  });
});
