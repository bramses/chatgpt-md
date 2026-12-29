import { Editor, MarkdownView, Notice } from "obsidian";
import { AI_SERVICE_COMPATIBLE } from "src/Constants";
import {
  getCompatibleBaseUrl,
  getCompatibleModel,
  usesCompatibleCatalog,
} from "src/Services/Adapters/OpenAICompatibleAdapter";
import { ServiceContainer } from "src/core/ServiceContainer";
import { AiModelSuggestModal } from "src/Views/AiModelSuggestModel";
import { fetchAvailableModels, getDefaultApiUrls } from "./CommandUtilities";
import { CommandMetadata, EditorViewCommandHandler } from "./CommandHandler";
import { Logger } from "src/Utilities/Logger";

function isCompatibleModel(model: string): boolean {
  return model.startsWith(`${AI_SERVICE_COMPATIBLE}@`);
}

/**
 * Handler for the model selection command
 */
export class ModelSelectHandler implements EditorViewCommandHandler {
  private availableModels: string[] = [];
  private latestRequest = 0;
  private catalogGatewayUrl = "";

  constructor(private services: ServiceContainer) {}

  getCommand(): CommandMetadata {
    return {
      id: "select-model-command",
      name: "Select Model",
      icon: "list",
    };
  }

  /**
   * Execute the model selection command
   */
  async execute(editor: Editor, view: MarkdownView): Promise<void> {
    const { editorService, settingsService, apiAuthService } = this.services;
    const settings = settingsService.getSettings();

    // Keep a manually configured model available even when the server has no catalog.
    const request = ++this.latestRequest;
    const initialModels = this.getAvailableModels();
    const gatewayUrl = settings.compatibleUrl;
    const manualModel = settings.compatibleDefaultModel;
    const initialModal = new AiModelSuggestModal(this.services.app, editor, editorService, initialModels, settings);
    initialModal.open();

    // Catalog requests can carry API keys, so only use destinations from settings.
    const currentUrls = getDefaultApiUrls(settings);
    const aiService = this.services.aiProviderService();
    void fetchAvailableModels(aiService, currentUrls, apiAuthService, settingsService)
      .then((freshModels) => {
        if (
          request !== this.latestRequest ||
          gatewayUrl !== settings.compatibleUrl ||
          manualModel !== settings.compatibleDefaultModel
        ) {
          return;
        }
        if (getCompatibleBaseUrl(gatewayUrl) && !freshModels.some(isCompatibleModel)) {
          new Notice("No models found for the gateway. Check its URL and key or enter a valid model ID in settings.");
        }
        // Keep the previous cache if every catalog is temporarily unavailable.
        if (freshModels.length > 0) {
          this.catalogGatewayUrl = usesCompatibleCatalog(settings) ? gatewayUrl : "";
          this.availableModels = freshModels;
        }
        initialModal.updateModels(this.getAvailableModels());
      })
      .catch((error: unknown) => {
        Logger.error("[ChatGPT MD] Error fetching fresh models in background", { error });
      });
  }

  /**
   * Get the cached available models list
   */
  getAvailableModels(): string[] {
    const settings = this.services.settingsService.getSettings();
    const manual = getCompatibleModel(settings);
    if (
      usesCompatibleCatalog(settings) &&
      settings.compatibleUrl &&
      this.catalogGatewayUrl === settings.compatibleUrl
    ) {
      return this.availableModels;
    }

    const otherModels = this.availableModels.filter((model) => !isCompatibleModel(model));
    return manual ? [manual, ...otherModels] : otherModels;
  }

  /**
   * Initialize available models on plugin startup
   */
  async initializeAvailableModels(): Promise<void> {
    const request = ++this.latestRequest;
    try {
      const { settingsService, apiAuthService } = this.services;
      const settings = settingsService.getSettings();
      // Use default URLs for initialization, assuming frontmatter isn't available yet
      const defaultUrls = getDefaultApiUrls(settings);

      const aiService = this.services.aiProviderService();
      const models = await fetchAvailableModels(aiService, defaultUrls, apiAuthService, settingsService, "startup");
      // A user-triggered catalog refresh can finish before startup does.
      if (request === this.latestRequest) this.availableModels = models;
    } catch (error) {
      Logger.error("[ChatGPT MD] Error initializing available models", { error });
    }
  }
}
