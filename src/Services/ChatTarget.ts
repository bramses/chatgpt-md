import type { App, Editor, EventRef, MarkdownView, TFile } from "obsidian";

export class ChatTargetError extends Error {}

/**
 * One destination for the lifetime of a chat or title command. Obsidian can
 * reuse both the view and the editor for a different file in the same tab.
 * Based on Vokinloksar's ordered file fallback in bramses/chatgpt-md#206.
 */
export class ChatTarget {
  readonly abortController = new AbortController();
  private readonly originalPath: string;
  private readonly fileOpen: EventRef;
  private redirected = false;
  private pending = Promise.resolve();
  private failure?: ChatTargetError;

  constructor(
    private readonly app: App,
    private readonly view: MarkdownView,
    private readonly editor: Editor,
    readonly file: TFile
  ) {
    this.originalPath = file.path;
    // Catch A → B → A even when it happens entirely between two flushes.
    this.fileOpen = app.workspace.on("file-open", () => this.currentEditor());
  }

  dispose(): void {
    this.app.workspace.offref(this.fileOpen);
  }

  private fileExists(): boolean {
    return this.app.vault.getFileByPath(this.file.path) === this.file;
  }

  checkTitleDestination(): void {
    if (!this.fileExists() || this.file.path !== this.originalPath) {
      throw new ChatTargetError("The original note was moved or deleted. Its title was not changed.");
    }
  }

  currentEditor(): Editor | null {
    if (this.redirected) return null;
    if (
      this.view.file === this.file &&
      this.view.editor === this.editor &&
      this.fileExists() &&
      this.app.workspace.getLeavesOfType("markdown").some((leaf) => leaf.view === this.view)
    ) {
      return this.editor;
    }
    this.redirected = true;
    return null;
  }

  /** Before dispatch we can still cancel without reading or sending another note. */
  requireEditor(): Editor {
    const editor = this.currentEditor();
    if (!editor) throw new ChatTargetError("The original note changed or closed. Nothing was sent.");
    return editor;
  }

  /** Timer callbacks cannot await writes. Keep one ordered queue, including the final delimiter. */
  write(text: string, insert: (editor: Editor, text: string) => void): void {
    if (this.failure) return;
    const editor = this.currentEditor();
    if (editor) {
      try {
        insert(editor, text);
      } catch {
        this.failWrite();
      }
    } else {
      this.pending = this.pending.then(() => this.appendToFile(text)).catch(() => this.failWrite());
    }
  }

  private async appendToFile(text: string): Promise<void> {
    if (this.failure) return;
    if (!this.fileExists()) {
      this.failWrite();
      return;
    }
    const path = this.file.path;
    await this.app.vault.process(this.file, (data) => {
      // The vault may have queued the read behind another operation on this path.
      if (this.file.path !== path || !this.fileExists()) {
        throw new ChatTargetError("The original note was moved or deleted.");
      }
      return data + text;
    });
  }

  private failWrite(): void {
    this.failure = new ChatTargetError("Could not save the reply to the original note. Output stopped.");
    this.abortController.abort();
  }

  async finishWrites(): Promise<void> {
    await this.pending;
    if (this.failure) throw this.failure;
  }
}
