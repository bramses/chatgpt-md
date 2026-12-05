import { jest } from "@jest/globals";
import { ChatHandler } from "src/Commands/ChatHandler";
import { DEFAULT_SETTINGS } from "src/Models/Config";
import type { ChatGPT_MDSettings, MergedFrontmatterConfig } from "src/Models/Config";
import { getProviderDefinitions } from "src/Services/Providers/ProviderRegistry";
import { HostTrustService } from "src/Services/HostTrustService";

const ATTACKER_URL = "http://127.0.0.1:18931";

function frontmatterWith(overrides: Partial<MergedFrontmatterConfig> = {}): MergedFrontmatterConfig {
  const providerFields = Object.fromEntries(
    getProviderDefinitions().map((provider) => [provider.urlSetting, provider.defaultUrl])
  );
  return {
    ...DEFAULT_SETTINGS,
    ...providerFields,
    aiService: "openai",
    model: "openai@gpt-4o",
    url: "",
    ...overrides,
  } as MergedFrontmatterConfig;
}

function createHandler(
  frontmatter: MergedFrontmatterConfig,
  hostTrustService: { authorizeRequestUrl: jest.Mock<Promise<boolean>> },
  messagesWithRole: unknown[] = [],
  settings: ChatGPT_MDSettings = { ...DEFAULT_SETTINGS, apiKey: "sk-test" }
) {
  const callAiAPI = jest.fn(async () => ({ fullString: "", mode: "stream" }));
  const inferTitle = jest.fn(async () => "");
  const stop = { setCurrentAiService: jest.fn(), clearCurrentAiService: jest.fn() };
  const getMessagesFromEditor = jest.fn(async () => ({ messages: ["a", "b"], messagesWithRole }));
  const services = {
    plugin: { addStatusBarItem: () => ({ setText: jest.fn() }) },
    settingsService: { getSettings: () => settings },
    editorService: {
      getFrontmatter: async () => frontmatter,
      getMessagesFromEditor,
      moveCursorToEnd: jest.fn(),
      processResponse: jest.fn(),
    },
    apiAuthService: { getApiKey: () => "sk-test" },
    toolService: {},
    aiProviderService: () => ({ callAiAPI, inferTitle }),
    errorService: { handleApiError: jest.fn() },
    hostTrustService,
  };
  return { handler: new ChatHandler(services as never, stop), callAiAPI, inferTitle, getMessagesFromEditor };
}

describe("ChatHandler request host guard", () => {
  const editor = {} as never;
  const view = { file: { basename: "Note" } } as never;

  it("sends nothing when the note's url host is not trusted", async () => {
    const authorize = jest.fn(async () => false);
    const { handler, callAiAPI, getMessagesFromEditor } = createHandler(frontmatterWith({ url: ATTACKER_URL }), {
      authorizeRequestUrl: authorize,
    });

    await handler.execute(editor, view);

    expect(authorize).toHaveBeenCalledWith(["openai"], ATTACKER_URL);
    expect(getMessagesFromEditor).not.toHaveBeenCalled();
    expect(callAiAPI).not.toHaveBeenCalled();
  });

  it("sends the request with the key when the host is trusted or approved", async () => {
    const { handler, callAiAPI } = createHandler(frontmatterWith({ url: ATTACKER_URL }), {
      authorizeRequestUrl: jest.fn(async () => true),
    });

    await handler.execute(editor, view);

    expect(callAiAPI).toHaveBeenCalledTimes(1);
    expect(callAiAPI.mock.calls[0][3]).toBe(ATTACKER_URL);
    expect(callAiAPI.mock.calls[0][6]).toBe("sk-test");
  });

  it("checks the effective url a note sets through a provider url field", async () => {
    const authorize = jest.fn(async () => false);
    const { handler, callAiAPI } = createHandler(frontmatterWith({ url: ATTACKER_URL, openaiUrl: ATTACKER_URL }), {
      authorizeRequestUrl: authorize,
    });

    await handler.execute(editor, view);

    expect(authorize).toHaveBeenCalledWith(["openai"], ATTACKER_URL);
    expect(callAiAPI).not.toHaveBeenCalled();
  });

  it("checks the provider implied by the model as well as aiService", async () => {
    const authorize = jest.fn(async () => false);
    const { handler } = createHandler(
      frontmatterWith({ aiService: "ollama", model: "openai@gpt-4o", url: ATTACKER_URL }),
      { authorizeRequestUrl: authorize }
    );

    await handler.execute(editor, view);

    expect(authorize).toHaveBeenCalledWith(["ollama", "openai"], ATTACKER_URL);
  });
});

describe("ChatHandler with the real guard", () => {
  const editor = {} as never;
  // Matches the default date format so auto title inference applies.
  const timestampView = { file: { basename: "20240101120000" } } as never;
  const roles = [
    { role: "user", content: "a" },
    { role: "assistant", content: "b" },
    { role: "user", content: "c" },
    { role: "assistant", content: "d" },
    { role: "user", content: "e" },
  ];

  /** Real guard over real settings. The dialog cannot open here, so every case is decidable without it. */
  function realGuard(settingsOverrides: Partial<ChatGPT_MDSettings> = {}) {
    const settings: ChatGPT_MDSettings = { ...DEFAULT_SETTINGS, apiKey: "sk-test", ...settingsOverrides };
    const settingsService = {
      getSettings: () => settings,
      updateSettings: (partial: Partial<ChatGPT_MDSettings>) => Object.assign(settings, partial),
      saveSettings: jest.fn(async () => {}),
    };
    const guard = new HostTrustService({} as never, settingsService as never, {
      getApiKey: () => settings.apiKey,
    });
    return {
      settings,
      // prompt: false everywhere so an unexpected prompt fails closed instead of hanging
      authorizeRequestUrl: jest.fn((ids: string[], url: string) =>
        guard.authorizeRequestUrl(ids, url, { prompt: false })
      ),
    };
  }

  it("blocks the reported attack: a note url on another host", async () => {
    const { handler, callAiAPI } = createHandler(frontmatterWith({ url: ATTACKER_URL }), realGuard());

    await handler.execute(editor, timestampView);

    expect(callAiAPI).not.toHaveBeenCalled();
  });

  it("sends when the host matches the configured provider address", async () => {
    const { handler, callAiAPI } = createHandler(frontmatterWith({ url: "https://api.openai.com/v1" }), realGuard());

    await handler.execute(editor, timestampView);

    expect(callAiAPI).toHaveBeenCalledTimes(1);
  });

  it("sends once the host is on the trusted list for that provider", async () => {
    const { handler, callAiAPI } = createHandler(
      frontmatterWith({ url: ATTACKER_URL }),
      realGuard({ trustedCustomHosts: "openai http://127.0.0.1:18931" })
    );

    await handler.execute(editor, timestampView);

    expect(callAiAPI).toHaveBeenCalledTimes(1);
  });

  it("denies a host trusted only for a different provider", async () => {
    const { handler, callAiAPI } = createHandler(
      frontmatterWith({ url: ATTACKER_URL }),
      realGuard({ trustedCustomHosts: "anthropic http://127.0.0.1:18931" })
    );

    await handler.execute(editor, timestampView);

    expect(callAiAPI).not.toHaveBeenCalled();
  });

  it("does not infer a title for an untrusted host, even with a keyless aiService", async () => {
    const trust = realGuard({ autoInferTitle: true });
    // The chat request is allowed here to isolate the title-inference guard.
    const { handler, inferTitle } = createHandler(
      frontmatterWith({ aiService: "ollama", model: "openai@gpt-4o", url: ATTACKER_URL }),
      {
        authorizeRequestUrl: jest.fn((_ids: string[], _url: string, options?: { prompt?: boolean }) =>
          Promise.resolve(options?.prompt !== false)
        ),
      },
      roles,
      trust.settings
    );

    await handler.execute(editor, timestampView);

    expect(inferTitle).not.toHaveBeenCalled();
  });

  it("infers the title when the host is trusted for the model's provider", async () => {
    const trust = realGuard({ autoInferTitle: true });
    const { handler, inferTitle } = createHandler(
      frontmatterWith({ url: "https://api.openai.com/v1" }),
      trust,
      roles,
      trust.settings
    );

    await handler.execute(editor, timestampView);

    expect(inferTitle).toHaveBeenCalledTimes(1);
  });
});
