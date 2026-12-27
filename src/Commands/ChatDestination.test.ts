import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { HORIZONTAL_LINE_MD, TRUNCATION_ERROR_INDICATOR } from "src/Constants";
import { createChatWorkspace } from "src/__mocks__/chatWorkspace";

const streamText = jest.fn();
const generateText = jest.fn<() => Promise<{ text: string }>>();
const Notice = jest.fn();
const obsidian = await import("obsidian");
jest.unstable_mockModule("obsidian", () => ({ ...obsidian, Notice }));
jest.unstable_mockModule("ai", () => ({ streamText, generateText }));

const { ChatHandler } = await import("./ChatHandler");
const { InferTitleHandler } = await import("./InferTitleHandler");
const { StopStreamingHandler } = await import("./StopStreamingHandler");
const { ServiceContainer } = await import("src/core/ServiceContainer");

beforeEach(() => {
  streamText.mockReset();
  generateText.mockReset();
  Notice.mockClear();
  Object.assign(globalThis, { window: { setInterval, clearInterval } });
});

function setup({ stream = true, autoInferTitle = false, generateAtCursor = false, enableToolCalling = false } = {}) {
  const notes = createChatWorkspace("20240101120000");
  const services = ServiceContainer.create(notes.app, { addStatusBarItem: () => ({ setText: jest.fn() }) } as never);
  services.settingsService.updateSettings({ autoInferTitle, generateAtCursor, enableToolCalling, apiKey: "test-key" });
  const frontmatter = jest
    .spyOn(services.frontmatterManager, "readFrontmatter")
    .mockReturnValue({ model: "openai@gpt-4o", stream });
  const authorize = jest.spyOn(services.hostTrustService, "authorizeRequestUrl");
  const stop = new StopStreamingHandler(services);
  const chat = () => new ChatHandler(services, stop).execute(notes.editor, notes.view);
  const title = () => new InferTitleHandler(services, stop).execute(notes.editor, notes.view);
  const switchNote = () => notes.open(notes.other);
  const verifyOtherNote = () => {
    expect(notes.other).toMatchObject({ content: "Unrelated note", path: "Chats/B.md" });
    expect(notes.workspace.offref).toHaveBeenCalledTimes(1);
  };
  return { ...notes, services, chat, title, switchNote, verifyOtherNote, stop, authorize, frontmatter };
}

function stream(chunks: AsyncIterable<string> | string[], toolCalls: unknown[] = []) {
  return { textStream: chunks, finishReason: Promise.resolve("stop"), toolCalls: Promise.resolve(toolCalls) };
}

const conversation = ["one", "two", "three", "four", "five"].join(HORIZONTAL_LINE_MD);

describe.each(["chat", "title"] as const)("%s before sending", (command) => {
  it("stops if frontmatter resolution outlives the original view", async () => {
    const test = setup();
    const done = test[command]();
    test.switchNote();
    await done;
    expect(test.frontmatter).toHaveBeenCalledWith(test.targetFile);
    expect(test.authorize).not.toHaveBeenCalled();
    expect(test.editor.getValue).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("Nothing was sent"));
    test.verifyOtherNote();
  });

  it("does not read the new note when the user changes notes during host approval", async () => {
    const test = setup();
    test.authorize.mockImplementationOnce(async () => {
      test.switchNote();
      return true;
    });
    await test[command]();
    expect(test.authorize).toHaveBeenCalledTimes(1);
    expect(test.editor.getValue).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
    expect(streamText).not.toHaveBeenCalled();
    test.verifyOtherNote();
  });

  it("stops before dispatch if navigation happens while links expand", async () => {
    const test = setup();
    test.file.content = "[[reference]]";
    jest.spyOn(test.services.fileService, "getLinkedNoteContent").mockImplementation(async () => {
      test.switchNote();
      return "linked text";
    });
    await test[command]();
    expect(test.editor.getValue).toHaveBeenCalledTimes(1);
    expect(test.editor.setCursor).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
    expect(streamText).not.toHaveBeenCalled();
    test.verifyOtherNote();
  });
});

describe("chat after dispatch", () => {
  it.each([false, true])("keeps a buffered response and delimiter in A (at cursor %s)", async (generateAtCursor) => {
    const t = setup({ generateAtCursor });
    streamText.mockImplementation(() => {
      t.switchNote();
      jest.mocked(t.editor.setCursor).mockClear();
      return stream(["  first", " and last"]);
    });
    await t.chat();
    expect(t.file.content).toMatch(/role::assistant[\s\S]*first and last[\s\S]*role::user\n\n$/);
    expect(t.vault.process).toHaveBeenCalledTimes(2);
    expect(t.editor.setCursor).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("preserves insertion at the cursor when a separate pane receives focus", async () => {
    const t = setup({ generateAtCursor: true });
    t.editor.setCursor({ line: 0, ch: 3 });
    streamText.mockImplementation(() => {
      t.workspace.on.mock.calls[0][1](t.other);
      return stream(["reply"]);
    });
    await t.chat();
    expect(t.file.content).toMatch(/^Que[\s\S]*role::assistant[\s\S]*reply[\s\S]*role::user\n\nstion$/);
    expect(t.editor.replaceSelection).toHaveBeenCalledWith("reply");
    expect(t.vault.process).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("writes a complete non-streamed response when the tab closes", async () => {
    const t = setup({ stream: false });
    generateText.mockImplementation(async () => {
      t.workspace.getLeavesOfType.mockReturnValue([]);
      return { text: "final" };
    });
    await t.chat();
    expect(t.file.content).toMatch(/^Question[\s\S]*role::assistant\n\nfinal[\s\S]*role::user\n\n$/);
    expect(t.vault.process).toHaveBeenCalledTimes(1);
    expect(t.editor.replaceRange).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("waits for the final file write before automatic title inference", async () => {
    const t = setup({ autoInferTitle: true });
    t.file.content = conversation;
    const finalWrite = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    t.vault.process.mockImplementation(async (file, update) => {
      const updated = update(file.content);
      if (updated.includes("role::user")) {
        finalWrite.resolve();
        await gate.promise;
      }
      file.content = updated;
      return updated;
    });
    streamText.mockImplementation(() => {
      t.switchNote();
      return stream(["answer"]);
    });
    generateText.mockResolvedValue({ text: "New name" });
    const done = t.chat();
    await finalWrite.promise;
    expect(generateText).not.toHaveBeenCalled();
    gate.resolve();
    await done;
    expect(t.authorize).toHaveBeenCalledTimes(2);
    expect(t.file.content).toMatch(/answer[\s\S]*role::user\n\n$/);
    expect(t.file.path).toBe("Chats/New name.md");
    t.verifyOtherNote();
  });

  it("preserves partial output on cancellation, without error, user header or title", async () => {
    const t = setup({ autoInferTitle: true });
    t.file.content = conversation;
    streamText.mockReturnValue(
      stream(
        (async function* () {
          yield "partial";
          t.switchNote();
          t.stop.execute();
          throw new Error("cancelled");
        })()
      )
    );
    await t.chat();
    expect(t.file.content.endsWith("partial")).toBe(true);
    expect(generateText).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("routes stream errors to the original file and skips title inference", async () => {
    const t = setup({ autoInferTitle: true });
    t.file.content = conversation;
    streamText.mockReturnValue(
      stream(
        (async function* () {
          yield "partial ";
          t.switchNote();
          throw new Error("disconnected");
        })()
      )
    );
    await t.chat();
    expect(t.file.content).toContain("partial Error: disconnected");
    expect(generateText).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("reports a write failure and skips the delimiter and title", async () => {
    const t = setup({ autoInferTitle: true });
    t.file.content = conversation;
    t.vault.process.mockRejectedValueOnce(new Error("disk full"));
    streamText.mockImplementation(() => {
      t.switchNote();
      return stream(["answer"]);
    });
    await t.chat();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("Could not save"));
    expect(t.vault.process).toHaveBeenCalledTimes(1);
    expect(generateText).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("does not start tool approval after the preceding write fails", async () => {
    const t = setup({ enableToolCalling: true });
    const approve = jest.spyOn(t.services.toolService, "handleToolCalls").mockResolvedValue([]);
    t.vault.process.mockRejectedValueOnce(new Error("disk full"));
    streamText.mockImplementation(() => {
      t.switchNote();
      return stream(["before"], [{ toolName: "vault_search" }]);
    });
    await t.chat();
    expect(approve).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("Could not save"));
    t.verifyOtherNote();
  });

  it.each([false, true])("keeps tool approvals out of both documents (cancel %s)", async (cancel) => {
    const t = setup({ enableToolCalling: true });
    const tool = jest.spyOn(t.services.toolService, "handleToolCalls").mockImplementation(async () => {
      t.switchNote();
      if (cancel) t.stop.execute();
      return [];
    });
    const selection = jest.spyOn(t.services.toolService, "processToolResults").mockResolvedValue({
      filteredResults: [],
      contextMessages: [{ role: "user", content: "chosen result" }],
    });
    streamText
      .mockReturnValueOnce(stream(["before"], [{ toolName: "vault_search" }]))
      .mockReturnValueOnce(stream([" after"]));
    await t.chat();
    expect(tool).toHaveBeenCalledTimes(1);
    expect(selection).toHaveBeenCalledTimes(cancel ? 0 : 1);
    expect(streamText).toHaveBeenCalledTimes(cancel ? 1 : 2);
    expect(t.file.content).not.toContain("Tool approval");
    expect(t.file.content).toContain(cancel ? "before" : "before after");
    if (cancel) expect(t.file.content).not.toContain("role::user");
    else
      expect(streamText.mock.calls[1][0]).toMatchObject({
        messages: expect.arrayContaining([{ role: "user", content: "chosen result" }]),
      });
    t.verifyOtherNote();
  });
});

describe("manual title", () => {
  it("renames only the originating note while preserving the selected provider and collision handling", async () => {
    const t = setup();
    t.file.content = conversation;
    t.frontmatter.mockReturnValue({ model: "openrouter@org/model" });
    t.vault.adapter.exists.mockResolvedValueOnce(true);
    const getKey = jest.spyOn(t.services.apiAuthService, "getApiKey").mockReturnValue("test");
    generateText.mockImplementation(async () => {
      t.switchNote();
      return { text: "Name: one" };
    });
    await t.title();
    expect(getKey).toHaveBeenLastCalledWith(expect.anything(), "openrouter");
    expect(t.file.path).toBe("Chats/Name- one (1).md");
    t.verifyOtherNote();
  });

  it("leaves truncation details in the original note", async () => {
    const t = setup();
    t.file.content = conversation;
    generateText.mockImplementation(async () => {
      t.switchNote();
      return { text: TRUNCATION_ERROR_INDICATOR };
    });
    await t.title();
    expect(t.file.content).toContain(TRUNCATION_ERROR_INDICATOR);
    expect(t.fileManager.renameFile).not.toHaveBeenCalled();
    t.verifyOtherNote();
  });

  it("does not overwrite a manual rename during the model request", async () => {
    const t = setup();
    t.file.content = conversation;
    generateText.mockImplementation(async () => {
      t.file.path = "Manual.md";
      return { text: "Suggested" };
    });
    await t.title();
    expect(t.file.path).toBe("Manual.md");
    expect(t.fileManager.renameFile).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("title was not changed"));
  });

  it("rechecks file identity after asynchronous filename collision checks", async () => {
    const t = setup();
    t.file.content = conversation;
    generateText.mockResolvedValue({ text: "Suggested" });
    t.vault.adapter.exists.mockImplementation(async () => {
      t.vault.getFileByPath.mockReturnValue({ ...t.file });
      return false;
    });
    await t.title();
    expect(t.fileManager.renameFile).not.toHaveBeenCalled();
    expect(Notice).toHaveBeenCalledWith(expect.stringContaining("title was not changed"));
  });
});
