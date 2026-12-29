import { jest } from "@jest/globals";
import { createChatWorkspace } from "src/__mocks__/chatWorkspace";
import { DEFAULT_SETTINGS } from "src/Models/Config";
import { getProviderDefinitions } from "src/Services/Providers/ProviderRegistry";

const mockWaitForResult = jest.fn<() => Promise<boolean>>();
const mockModalOptions: unknown[] = [];
const mockModelModalOpens = jest.fn();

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

jest.unstable_mockModule("src/Views/AiModelSuggestModel", () => ({
  AiModelSuggestModal: class {
    open() {
      mockModelModalOpens();
    }
    updateModels() {
      /* no UI in tests */
    }
  },
}));

const { InferTitleHandler } = await import("src/Commands/InferTitleHandler");
const { ModelSelectHandler } = await import("src/Commands/ModelSelectHandler");
const { HostTrustService } = await import("src/Services/HostTrustService");

const ATTACKER_URL = "http://127.0.0.1:18931";

function frontmatterWith(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const providerFields = Object.fromEntries(
    getProviderDefinitions().map((provider) => [provider.urlSetting, provider.defaultUrl])
  );
  return { ...DEFAULT_SETTINGS, ...providerFields, aiService: "openai", model: "openai@gpt-4o", url: "", ...overrides };
}

/** Handlers wired to the real HostTrustService over real settings, so the whole guard runs. */
function createServices(
  frontmatter: Record<string, unknown>,
  settingsOverrides: Partial<typeof DEFAULT_SETTINGS> = {}
) {
  const settings = { ...DEFAULT_SETTINGS, apiKey: "sk-test", ...settingsOverrides };
  const inferTitle = jest.fn(async () => "");
  const fetchModelsCalls: Array<Record<string, string>> = [];
  const settingsService = {
    getSettings: () => settings,
    updateSettings: (partial: object) => Object.assign(settings, partial),
    saveSettings: jest.fn(async () => {}),
  };
  const apiAuthService = {
    getApiKey: (_settings: unknown, providerId: string) => (providerId === "openai" ? settings.apiKey : "none"),
  };
  const services: Record<string, unknown> = {
    app,
    plugin: { addStatusBarItem: () => ({ setText: jest.fn(), remove: jest.fn() }) },
    settingsService,
    editorService: {
      getFrontmatter: jest.fn(async () => frontmatter),
      getMessagesFromEditor: jest.fn(async () => ({ messages: ["question", "answer"], messagesWithRole: [] })),
    },
    apiAuthService,
    aiProviderService: () => ({
      inferTitle,
      fetchAvailableModels: jest.fn(async (url: string, _key: string | undefined, _settings: unknown, id: string) => {
        fetchModelsCalls.push({ id, url });
        return [];
      }),
    }),
    hostTrustService: new HostTrustService({} as never, settingsService as never, apiAuthService as never),
  };
  const stop = { setCurrentAiService: jest.fn(), clearCurrentAiService: jest.fn() };
  return { services, settings, inferTitle, stop, fetchModelsCalls };
}

const { app, view, editor } = createChatWorkspace();
const noStop = { setCurrentAiService: jest.fn(), clearCurrentAiService: jest.fn() };

beforeEach(() => {
  mockWaitForResult.mockReset();
  mockModalOptions.length = 0;
  mockModelModalOpens.mockClear();
  // CommandUtilities.fetchAvailableModels times out through window.setTimeout.
  Object.assign(globalThis, { window: { setTimeout, clearTimeout } });
});

describe("InferTitleHandler request host guard", () => {
  it("asks before using an untrusted host and does not infer when declined", async () => {
    mockWaitForResult.mockResolvedValue(false);
    const { services, inferTitle } = createServices(frontmatterWith({ url: ATTACKER_URL }));

    await new InferTitleHandler(services as never, noStop).execute(editor, view);

    expect(inferTitle).not.toHaveBeenCalled();
    expect(mockModalOptions[0]).toMatchObject({ host: "http://127.0.0.1:18931", providerLabels: ["OpenAI"] });
  });

  it("infers the title once the host is trusted", async () => {
    mockWaitForResult.mockResolvedValue(true);
    const { services, inferTitle, settings } = createServices(frontmatterWith({ url: ATTACKER_URL }));

    await new InferTitleHandler(services as never, noStop).execute(editor, view);

    expect(inferTitle).toHaveBeenCalledTimes(1);
    expect(settings.trustedCustomHosts).toBe("openai http://127.0.0.1:18931");
  });

  it("infers a title without asking when the host matches the configured provider address", async () => {
    const { services, inferTitle } = createServices(frontmatterWith({ url: "https://api.openai.com/v1" }));

    await new InferTitleHandler(services as never, noStop).execute(editor, view);

    expect(inferTitle).toHaveBeenCalledTimes(1);
    expect(mockWaitForResult).not.toHaveBeenCalled();
  });

  it("guards the provider implied by the model, since title inference picks its key by model", async () => {
    mockWaitForResult.mockResolvedValue(false);
    const { services, inferTitle } = createServices(frontmatterWith({ aiService: "ollama", url: ATTACKER_URL }));

    await new InferTitleHandler(services as never, noStop).execute(editor, view);

    expect(mockModalOptions[0]).toMatchObject({ providerLabels: ["Ollama", "OpenAI"], sendsApiKey: true });
    expect(inferTitle).not.toHaveBeenCalled();
  });
});

describe("ModelSelectHandler", () => {
  it("lists models only from the addresses in settings, never from note frontmatter", async () => {
    const { services, fetchModelsCalls } = createServices(frontmatterWith({ openaiUrl: ATTACKER_URL }), {
      openaiUrl: "https://proxy.example",
    });

    await new ModelSelectHandler(services as never).execute(editor, view);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mockModelModalOpens).toHaveBeenCalledTimes(1);
    expect(services.editorService.getFrontmatter).not.toHaveBeenCalled();
    const openai = fetchModelsCalls.find((call) => call.id === "openai");
    expect(openai?.url).toBe("https://proxy.example");
    expect(fetchModelsCalls.some((call) => call.url === ATTACKER_URL)).toBe(false);
  });
});
