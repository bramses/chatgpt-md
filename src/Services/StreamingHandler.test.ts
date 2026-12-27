import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { Editor } from "obsidian";
import { createChatWorkspace } from "src/__mocks__/chatWorkspace";
import { ChatTarget, ChatTargetError } from "./ChatTarget";
import { StreamingHandler } from "./StreamingHandler";

describe("StreamingHandler", () => {
  let notes: ReturnType<typeof createChatWorkspace>;
  let editor: Editor;
  let target: ChatTarget;
  let handler: StreamingHandler;

  beforeEach(() => {
    notes = createChatWorkspace();
    editor = notes.editor;
    target = new ChatTarget(notes.app, notes.view, editor, notes.targetFile);
    handler = new StreamingHandler(target, { line: 0, ch: 0 });
  });

  afterEach(() => target.dispose());

  // Adapted from the three note-switch regression cases in #206.
  describe("note-switch redirection", () => {
    it("writes to the editor while it still shows the original note", () => {
      handler.appendText("hello world\n");
      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith("hello world\n", { line: 0, ch: 0 });
      expect(notes.vault.process).not.toHaveBeenCalled();
      expect(target.currentEditor()).toBe(editor);
    });

    it("redirects writes to the original file when the editor navigated away", async () => {
      // A detached editor must also be detected without a file-open event.
      notes.view.file = notes.other as never;
      handler.appendText("hello world\n");
      handler.flush();
      await target.finishWrites();

      expect(editor.replaceRange).not.toHaveBeenCalled();
      expect(notes.vault.process).toHaveBeenCalledWith(notes.file, expect.any(Function));
      expect(target.currentEditor()).toBeNull();
      expect(notes.other.content).toBe("Unrelated note");
    });

    it("stays redirected after returning to the original note", async () => {
      handler.appendText("line 1\n");
      handler.flush();
      expect(editor.replaceRange).toHaveBeenCalledTimes(1);

      notes.open(notes.other);
      handler.appendText("line 2\n");
      handler.flush();
      notes.open(notes.file);
      handler.appendText("line 3\n");
      handler.flush();
      await target.finishWrites();

      expect(editor.replaceRange).toHaveBeenCalledTimes(1);
      expect(notes.vault.process).toHaveBeenCalledTimes(2);
      expect(notes.file.content).toBe("line 1\nQuestionline 2\nline 3\n");
    });

    it("queues a partial line behind a slow flush after a round trip between ticks", async () => {
      notes.open(notes.other);
      notes.open(notes.file);
      const gate = Promise.withResolvers<void>();
      notes.vault.process.mockImplementationOnce(async (file, update) => {
        await gate.promise;
        file.content = update(file.content);
        return file.content;
      });
      handler.appendText("first\nlast");
      handler.flush();
      handler.stopBuffering();
      await Promise.resolve();
      expect(notes.vault.process).toHaveBeenCalledTimes(1);
      gate.resolve();
      await target.finishWrites();
      expect(notes.file.content).toBe("Questionfirst\nlast");
      expect(editor.setCursor).not.toHaveBeenCalled();
    });

    it("stops after the first failed file write and surfaces it to the caller", async () => {
      notes.open(notes.other);
      notes.vault.process.mockRejectedValueOnce(new Error("disk full"));
      handler.appendText("first\nlast");
      handler.flush();
      handler.stopBuffering();
      await expect(target.finishWrites()).rejects.toThrow(ChatTargetError);
      expect(target.abortController.signal.aborted).toBe(true);
      expect(notes.vault.process).toHaveBeenCalledTimes(1);
      expect(editor.replaceRange).not.toHaveBeenCalled();
    });

    it("does not write to a file recreated at the original path", async () => {
      notes.vault.getFileByPath.mockReturnValue({ ...notes.file });
      handler.appendText("lost target");
      handler.stopBuffering();
      await expect(target.finishWrites()).rejects.toThrow(ChatTargetError);
      expect(notes.vault.process).not.toHaveBeenCalled();
      expect(editor.replaceRange).not.toHaveBeenCalled();
    });

    it("rechecks file identity when a delayed vault operation reads a replacement", async () => {
      notes.open(notes.other);
      const replacement = { ...notes.file, content: "new file" };
      notes.vault.process.mockImplementationOnce(async (_file, update) => {
        notes.vault.getFileByPath.mockReturnValue(replacement);
        replacement.content = update(replacement.content);
        return replacement.content;
      });
      handler.appendText("old reply");
      handler.stopBuffering();
      await expect(target.finishWrites()).rejects.toThrow(ChatTargetError);
      expect(replacement.content).toBe("new file");
    });

    it("reports editor failures without retrying a possibly partial insert in the vault", async () => {
      jest.mocked(editor.replaceRange).mockImplementationOnce(() => {
        throw new Error("editor detached");
      });
      handler.appendText("partial");
      handler.stopBuffering();
      await expect(target.finishWrites()).rejects.toThrow(ChatTargetError);
      expect(notes.vault.process).not.toHaveBeenCalled();
    });
  });

  describe("flush", () => {
    it("does nothing when buffer is empty", () => {
      handler.flush();

      expect(editor.replaceRange).not.toHaveBeenCalled();
      expect(handler.getBufferedText()).toBe("");
    });

    it("does not flush when buffer has no newline", () => {
      handler.appendText("partial text");

      handler.flush();

      expect(editor.replaceRange).not.toHaveBeenCalled();
      expect(handler.getBufferedText()).toBe("partial text");
    });

    it("flushes a single complete line", () => {
      handler.appendText("hello world\n");

      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith("hello world\n", { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("");
    });

    it("flushes multiple complete lines and retains partial trailing line", () => {
      handler.appendText("line 1\nline 2\npartial");

      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith("line 1\nline 2\n", { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("partial");
    });

    it("flushes all text when buffer ends with newline", () => {
      handler.appendText("line 1\nline 2\n");

      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith("line 1\nline 2\n", { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("");
    });

    it("handles consecutive newlines correctly", () => {
      handler.appendText("line 1\n\n\npartial");

      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith("line 1\n\n\n", { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("partial");
    });

    it("force flushes when buffer exceeds MAX_BUFFER_SIZE", () => {
      const largeText = "x".repeat(10001);
      handler.appendText(largeText);

      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith(largeText, { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("");
    });

    it("uses line-boundary logic when buffer is under MAX_BUFFER_SIZE", () => {
      const text = "x".repeat(9990) + "\npartial";
      handler.appendText(text);

      handler.flush();

      expect(editor.replaceRange).toHaveBeenCalledWith("x".repeat(9990) + "\n", { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("partial");
    });
  });

  describe("stopBuffering", () => {
    it("flushes remaining partial line on stop", () => {
      handler.appendText("no newline here");

      handler.stopBuffering();

      expect(editor.replaceRange).toHaveBeenCalledWith("no newline here", { line: 0, ch: 0 });
      expect(handler.getBufferedText()).toBe("");
    });

    it("flushes everything including partial line after prior flush", () => {
      handler.appendText("line 1\npartial");

      handler.flush();
      expect(editor.replaceRange).toHaveBeenCalledWith("line 1\n", { line: 0, ch: 0 });

      handler.stopBuffering();
      expect(editor.replaceRange).toHaveBeenCalledTimes(2);
      expect(handler.getBufferedText()).toBe("");
    });

    it("does nothing when buffer is already empty", () => {
      handler.stopBuffering();

      expect(editor.replaceRange).not.toHaveBeenCalled();
    });
  });

  describe("incremental streaming", () => {
    it("accumulates small chunks and flushes at line boundaries", () => {
      handler.appendText("| col1");
      handler.flush();
      expect(editor.replaceRange).not.toHaveBeenCalled();

      handler.appendText(" | col2 |\n");
      handler.flush();
      expect(editor.replaceRange).toHaveBeenCalledWith("| col1 | col2 |\n", { line: 0, ch: 0 });
    });

    it("handles code fence tokens arriving across multiple appends", () => {
      handler.appendText("text before\n");
      handler.flush();
      expect(editor.replaceRange).toHaveBeenCalledTimes(1);

      handler.appendText("```python\nimport os");
      handler.flush();
      expect(editor.replaceRange).toHaveBeenCalledTimes(2);
      expect(handler.getBufferedText()).toBe("import os");

      handler.appendText("\nprint('hello')\n```\n");
      handler.flush();
      expect(editor.replaceRange).toHaveBeenCalledTimes(3);
      expect(handler.getBufferedText()).toBe("");
    });
  });
});
