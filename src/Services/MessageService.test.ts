import { describe, expect, it, jest } from "@jest/globals";
import { TFile } from "obsidian";
import { FileService } from "./FileService";
import { MessageService } from "./MessageService";

describe("MessageService.getMessagesFromEditor", () => {
  it("expands internal markdown links that include the .md extension", async () => {
    const linkedNote = new TFile("Secret_Word.md");
    const getFirstLinkpathDest = jest.fn((linkPath: string) => (linkPath === "Secret_Word" ? linkedNote : null));
    const app = {
      metadataCache: { getFirstLinkpathDest },
      vault: { read: jest.fn(async () => "alfredo") },
    };
    const fileService = new FileService(app as never, {} as never);
    const messageService = new MessageService(fileService, {} as never);
    const editor = { getValue: () => "What is the [Secret_Word](Secret_Word.md)?" };

    const { messages } = await messageService.getMessagesFromEditor(editor as never, {} as never);

    expect(getFirstLinkpathDest).toHaveBeenCalledWith("Secret_Word", "");
    expect(messages[0]).toContain("alfredo");
    expect(messages[0]).not.toContain("[Secret_Word](Secret_Word.md)");
  });
});
