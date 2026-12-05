import { jest } from "@jest/globals";
import { DEFAULT_SETTINGS } from "src/Models/Config";

const mockWaitForResult = jest.fn<() => Promise<boolean>>();
const mockModalOptions: unknown[] = [];

jest.unstable_mockModule("src/Views/CustomHostApprovalModal", () => ({
  CustomHostApprovalModal: class {
    constructor(_app: unknown, options: unknown) {
      mockModalOptions.push(options);
    }
    waitForResult() {
      return mockWaitForResult();
    }
  },
}));

const { HostTrustService } = await import("src/Services/HostTrustService");

const ATTACKER_URL = "http://127.0.0.1:18931";

function createService(settingsOverrides: Partial<typeof DEFAULT_SETTINGS> = {}) {
  const settings = { ...DEFAULT_SETTINGS, apiKey: "sk-test", ...settingsOverrides };
  const saveSettings = jest.fn(async () => {});
  const settingsService = {
    getSettings: () => settings,
    updateSettings: (partial: Partial<typeof DEFAULT_SETTINGS>) => Object.assign(settings, partial),
    saveSettings,
  };
  const apiAuthService = {
    getApiKey: (_settings: unknown, providerId: string) =>
      providerId === "openai" ? settings.apiKey : (settings[`${providerId}ApiKey`] ?? ""),
  };
  const service = new HostTrustService({} as never, settingsService as never, apiAuthService as never);
  return { service, settings, saveSettings };
}

describe("HostTrustService.authorizeRequestUrl", () => {
  beforeEach(() => {
    mockWaitForResult.mockReset();
    mockModalOptions.length = 0;
  });

  it("allows a trusted address without prompting", async () => {
    const { service } = createService();
    await expect(service.authorizeRequestUrl(["openai"], "https://api.openai.com/v1")).resolves.toBe(true);
    expect(mockWaitForResult).not.toHaveBeenCalled();
  });

  it("allows a local address configured for a keyless provider", async () => {
    const { service } = createService({ ollamaUrl: "http://127.0.0.1:11434" });
    await expect(service.authorizeRequestUrl(["ollama"], "http://localhost:11434/v1")).resolves.toBe(true);
    expect(mockWaitForResult).not.toHaveBeenCalled();
  });

  it("prompts for an untrusted address even when no key is stored", async () => {
    const { service } = createService({ apiKey: "" });
    mockWaitForResult.mockResolvedValue(false);

    await expect(service.authorizeRequestUrl(["openai"], ATTACKER_URL)).resolves.toBe(false);
    expect(mockWaitForResult).toHaveBeenCalledTimes(1);
    expect(mockModalOptions[0]).toMatchObject({ sendsApiKey: false });
  });

  it("denies without prompting when prompting is disabled", async () => {
    const { service } = createService();
    await expect(service.authorizeRequestUrl(["openai"], ATTACKER_URL, { prompt: false })).resolves.toBe(false);
    expect(mockWaitForResult).not.toHaveBeenCalled();
  });

  it("denies and remembers nothing when the user does not trust the host", async () => {
    const { service, settings, saveSettings } = createService();
    mockWaitForResult.mockResolvedValue(false);

    await expect(service.authorizeRequestUrl(["openai"], ATTACKER_URL)).resolves.toBe(false);
    expect(settings.trustedCustomHosts).toBe("");
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("asks once, then trusts the host for that provider only", async () => {
    const { service, settings, saveSettings } = createService({ anthropicApiKey: "sk-ant" });
    mockWaitForResult.mockResolvedValue(true);

    await expect(service.authorizeRequestUrl(["openai"], ATTACKER_URL)).resolves.toBe(true);
    expect(settings.trustedCustomHosts).toBe("openai http://127.0.0.1:18931");
    expect(saveSettings).toHaveBeenCalled();

    await expect(service.authorizeRequestUrl(["openai"], ATTACKER_URL)).resolves.toBe(true);
    expect(mockWaitForResult).toHaveBeenCalledTimes(1);

    await expect(service.authorizeRequestUrl(["anthropic"], ATTACKER_URL, { prompt: false })).resolves.toBe(false);
  });

  it("prompts once for several providers and trusts the host for each", async () => {
    const { service, settings } = createService({ anthropicApiKey: "sk-ant" });
    mockWaitForResult.mockResolvedValue(true);

    await expect(service.authorizeRequestUrl(["ollama", "openai", "openai"], ATTACKER_URL)).resolves.toBe(true);

    expect(mockWaitForResult).toHaveBeenCalledTimes(1);
    expect(settings.trustedCustomHosts.split("\n")).toEqual([
      "ollama http://127.0.0.1:18931",
      "openai http://127.0.0.1:18931",
    ]);
  });

  it("denies an unknown provider id and names it in the prompt", async () => {
    const { service } = createService();
    mockWaitForResult.mockResolvedValue(false);

    await expect(service.authorizeRequestUrl(["not-a-provider"], "https://api.openai.com")).resolves.toBe(false);
    expect(mockModalOptions[0]).toMatchObject({ providerLabels: ["not-a-provider"], configuredUrl: "" });
  });

  it("describes the host, providers and configured address in the prompt", async () => {
    const { service } = createService({ anthropicApiKey: "sk-ant" });
    mockWaitForResult.mockResolvedValue(false);

    await service.authorizeRequestUrl(["ollama", "openai"], "https://user@evil.example/v1");

    expect(mockModalOptions[0]).toMatchObject({
      providerLabels: ["Ollama", "OpenAI"],
      host: "https://evil.example",
      configuredUrl: "http://localhost:11434",
      sendsApiKey: true,
    });
  });
});
