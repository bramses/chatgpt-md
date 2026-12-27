import { jest } from "@jest/globals";
import type { App, Editor, EditorPosition, MarkdownView, TFile } from "obsidian";

/** One editor reused by two in-memory documents, like same-tab navigation. */
export function createChatWorkspace(basename = "A") {
  const file = { basename, path: `Chats/${basename}.md`, parent: { path: "Chats" }, content: "Question" };
  const other = { basename: "B", path: "Chats/B.md", parent: file.parent, content: "Unrelated note" };
  let cursor = { line: 0, ch: 0 };
  const posToOffset = (pos: EditorPosition) => {
    const lines = view.file.content.split("\n");
    if (pos.line >= lines.length) return view.file.content.length;
    return lines.slice(0, pos.line).reduce((sum, line) => sum + line.length + 1, 0) + pos.ch;
  };
  const offsetToPos = (offset: number) => {
    const lines = view.file.content.slice(0, offset).split("\n");
    return { line: lines.length - 1, ch: lines.at(-1)!.length };
  };
  const editor = {
    getValue: jest.fn(() => view.file.content),
    getCursor: jest.fn(() => cursor),
    setCursor: jest.fn((pos: EditorPosition) => {
      cursor = offsetToPos(posToOffset(pos));
    }),
    lastLine: () => view.file.content.split("\n").length - 1,
    getLine: (line: number) => view.file.content.split("\n")[line],
    posToOffset,
    offsetToPos,
    replaceRange: jest.fn((text: string, from: EditorPosition, to: EditorPosition = from) => {
      const current = view.file.content;
      view.file.content = current.slice(0, posToOffset(from)) + text + current.slice(posToOffset(to));
    }),
    replaceSelection: jest.fn((text: string) => {
      const offset = posToOffset(cursor);
      editor.replaceRange(text, cursor);
      cursor = offsetToPos(offset + text.length);
    }),
  };
  const view = { file, editor };
  const listeners = new Set<(file: typeof other) => void>();
  const workspace = {
    getLeavesOfType: jest.fn(() => [{ view }]),
    on: jest.fn((_event: string, fn: (file: typeof other) => void) => {
      listeners.add(fn);
      return fn;
    }),
    offref: jest.fn((fn: (file: typeof other) => void) => listeners.delete(fn)),
  };
  const vault = {
    getFileByPath: jest.fn((path: string) => [file, other].find((f) => f.path === path) ?? null),
    process: jest.fn(async (note: typeof file, update: (data: string) => string) => {
      note.content = update(note.content);
      return note.content;
    }),
    adapter: { exists: jest.fn(async (_path: string) => false) },
  };
  const fileManager = {
    renameFile: jest.fn(async (note: typeof file, path: string) => {
      note.path = path;
    }),
  };
  function open(next: typeof file) {
    view.file = next;
    cursor = { line: 0, ch: 0 };
    listeners.forEach((listener) => listener(next));
  }
  return {
    app: { workspace, vault, fileManager } as unknown as App,
    view: view as unknown as MarkdownView,
    editor: editor as unknown as Editor,
    targetFile: file as unknown as TFile,
    file,
    other,
    workspace,
    vault,
    fileManager,
    open,
  };
}
