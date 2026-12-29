import { Editor, MarkdownView, Notice } from "obsidian";
import { ServiceContainer } from "src/core/ServiceContainer";
import { AI_SERVICE_OPENROUTER, INFER_TITLE_COMMAND_ID, NOTICE_DURATION_LONG_MS, PLUGIN_PREFIX } from "src/Constants";
import { describeRequestUrl, getProviderLabel, getTitleProviderIds } from "src/Utilities/HostTrust";
import { getAiApiUrls, validateModelProvider, withChatTarget } from "./CommandUtilities";
import type { ChatTarget } from "src/Services/ChatTarget";
import { CommandMetadata, EditorViewCommandHandler, StatusBarManager } from "./CommandHandler";
import { AbortableAiService } from "./StopStreamingHandler";

/**
 * Handler for inferring titles from conversations
 */
export class InferTitleHandler implements EditorViewCommandHandler {
  private statusBarManager: StatusBarManager;

  constructor(
    private services: ServiceContainer,
    private stopStreamingHandler: {
      setCurrentAiService: (aiService: AbortableAiService) => void;
      clearCurrentAiService: (aiService: AbortableAiService) => void;
    }
  ) {
    this.statusBarManager = new StatusBarManager(services.plugin);
  }

  async execute(editor: Editor, view: MarkdownView): Promise<void> {
    return withChatTarget(this.services.app, editor, view, (target) => this.inferTitle(target, view));
  }

  private async inferTitle(target: ChatTarget, view: MarkdownView): Promise<void> {
    const { editorService, settingsService, apiAuthService } = this.services;
    const settings = settingsService.getSettings();

    // Get frontmatter
    const frontmatter = await editorService.getFrontmatter(view);
    target.requireEditor();
    if (!validateModelProvider(frontmatter, settings)) return;
    const aiService = this.services.aiProviderService();

    // Ensure model is set
    if (!frontmatter.model) {
      new Notice("Model not set in frontmatter. Please configure a model in settings or frontmatter.");
      return;
    }

    this.statusBarManager.setText(`Calling ${frontmatter.model}`);
    this.stopStreamingHandler.setCurrentAiService(aiService);

    try {
      const requestUrl = frontmatter.url || getAiApiUrls(frontmatter)[frontmatter.aiService];
      const providerIds = getTitleProviderIds(frontmatter.aiService, frontmatter.model, requestUrl);
      if (!(await this.services.hostTrustService.authorizeRequestUrl(providerIds, requestUrl))) {
        const providers = providerIds.map(getProviderLabel).join(", ");
        new Notice(
          `${PLUGIN_PREFIX} Nothing was sent. This note uses ${describeRequestUrl(requestUrl)}, which is not your ` +
            `configured ${providers} address. Check the url in this note's frontmatter.`,
          NOTICE_DURATION_LONG_MS
        );
        return;
      }

      const { messages } = await editorService.getMessagesFromEditor(target.requireEditor(), settings);
      target.requireEditor();
      const settingsWithApiKey = {
        ...settings,
        ...frontmatter,
        openrouterApiKey: apiAuthService.getApiKey(settings, AI_SERVICE_OPENROUTER),
        url: requestUrl,
      };

      await aiService.inferTitle(target, settingsWithApiKey, messages, editorService);
    } finally {
      this.stopStreamingHandler.clearCurrentAiService(aiService);
      this.statusBarManager.clear();
    }
  }

  getCommand(): CommandMetadata {
    return {
      id: INFER_TITLE_COMMAND_ID,
      name: "Infer title",
      icon: "subtitles",
    };
  }
}
