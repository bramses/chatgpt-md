import { App, TFile, TFolder } from "obsidian";
import { DEFAULT_SETTINGS } from "src/Models/Config";
import { ChatTemplatesSuggestModal } from "./ChatTemplatesSuggestModal";

describe("ChatTemplatesSuggestModal", () => {
  it("finds templates at every depth inside the configured folder", () => {
    const app = new App();
    const root = new TFolder("Templates");
    const nested = new TFolder("Templates/Work");
    const deep = new TFolder("Templates/Work/Reports");
    const summary = new TFile("Templates/Work/Reports/Summary.md");
    const notes = new TFile("Templates/Notes.md");
    const brief = new TFile("Templates/Work/Brief.md");
    root.children.push(notes, nested, new TFolder("Templates/Empty"));
    nested.children.push(deep, brief);
    deep.children.push(summary);
    app.vault.getAbstractFileByPath.mockReturnValue(root);

    const modal = new ChatTemplatesSuggestModal(app, { ...DEFAULT_SETTINGS, chatTemplateFolder: root.path }, "Today");

    expect(modal.getSuggestions("").map(({ file }) => file)).toEqual([brief, notes, summary]);
    expect(app.vault.getAbstractFileByPath).toHaveBeenCalledWith("Templates");
    expect(modal.getSuggestions("SUM")).toEqual([{ title: "Summary", file: summary }]);
  });
});
