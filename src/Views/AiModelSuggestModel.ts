import { App, Editor, Notice, SuggestModal } from "obsidian";
import { EditorService } from "../Services/EditorService";
import { ChatGPT_MDSettings } from "src/Models/Config";
import { isModelWhitelisted } from "src/Services/ToolSupportDetector";
import { Logger } from "src/Utilities/Logger";

export class AiModelSuggestModal extends SuggestModal<string> {
  private modelNames: string[];
  private editor: Editor;
  private editorService: EditorService;
  private settings: ChatGPT_MDSettings;

  constructor(
    app: App,
    editor: Editor,
    editorService: EditorService,
    modelNames: string[] = [],
    settings: ChatGPT_MDSettings
  ) {
    super(app);
    this.modelNames = modelNames;
    this.editor = editor;
    this.editorService = editorService;
    this.settings = settings;
    this.limit = this.modelNames.length;
    if (this.modelNames.length > 0) {
      this.setPlaceholder("Select large language model");
    } else {
      this.setPlaceholder("Loading available models...");
    }
  }

  /** Refresh results without reopening a dismissed picker or losing an in-progress search. */
  updateModels(models: string[]): void {
    if (!this.inputEl.isConnected) return;
    if (
      models.length &&
      models.length === this.modelNames.length &&
      models.every((id, i) => id === this.modelNames[i])
    ) {
      return;
    }
    this.modelNames = models;
    this.limit = models.length;
    if (models.length > 0) {
      this.setPlaceholder("Select large language model");
    } else {
      this.setPlaceholder("No models available");
      this.emptyStateText = "Check your provider settings or enter a gateway model ID.";
    }
    this.inputEl.dispatchEvent(new Event("input", { bubbles: true }));
  }

  getSuggestions(query: string): string[] {
    return this.modelNames.filter((model) => model.toLowerCase().includes(query.toLowerCase()));
  }

  renderSuggestion(model: string, el: HTMLElement) {
    const container = el.createDiv({ cls: "ai-model-suggestion" });
    container.createSpan({ text: model });

    // Enhanced tool indicator badge if tool calling is enabled and model supports tools
    if (this.settings?.enableToolCalling && isModelWhitelisted(model, this.settings.toolEnabledModels)) {
      const badge = container.createSpan({
        cls: "ai-model-tool-badge",
        text: "Tools",
      });
      badge.title = "This model supports tool calling (vault search, file read, web search)";
    }
  }

  onChooseSuggestion(modelName: string, _evt: MouseEvent | KeyboardEvent): void {
    void this.applyModel(modelName);
  }

  private async applyModel(modelName: string): Promise<void> {
    if (this.modelNames.indexOf(modelName) === -1 || this.modelNames.length === 0) {
      return;
    }

    new Notice(`Selected model: ${modelName}`);
    try {
      await this.editorService.setModel(this.editor, modelName);
    } catch (error) {
      Logger.error("[ChatGPT MD] Error setting model in frontmatter", { error });
      new Notice(`Error setting model: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
