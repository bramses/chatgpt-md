import { App, Editor, MarkdownView, Notice } from "obsidian";
import { ChatTarget, ChatTargetError } from "src/Services/ChatTarget";
import { isValidApiKey } from "src/Services/ApiAuthService";
import { ChatGPT_MDSettings, MergedFrontmatterConfig } from "src/Models/Config";
import { IAiApiService } from "src/Types/AiTypes";
import { getCompatibleBaseUrl } from "src/Services/Adapters/OpenAICompatibleAdapter";
import { AI_SERVICE_COMPATIBLE, FETCH_MODELS_TIMEOUT_MS } from "src/Constants";
import { getApiUrlsFromFrontmatter } from "src/Utilities/FrontmatterHelpers";
import {
  findProviderDefinition,
  getProviderDefinitions,
  findProviderByModel,
  getProviderUrl,
} from "src/Services/Providers/ProviderRegistry";
import { Logger } from "src/Utilities/Logger";

/** Capture the file before frontmatter resolution or a host approval can yield. */
export async function withChatTarget(
  app: App,
  editor: Editor,
  view: MarkdownView,
  run: (target: ChatTarget) => Promise<void>
): Promise<void> {
  if (!view.file) {
    new Notice("Open a note first. Nothing was sent.");
    return;
  }

  const target = new ChatTarget(app, view, editor, view.file);
  try {
    target.requireEditor();
    await run(target);
  } catch (error) {
    if (!(error instanceof ChatTargetError)) throw error;
    new Notice(error.message);
  } finally {
    target.dispose();
  }
}

/** Chat selects a key by service, while the adapter and title use the model prefix. */
export function validateModelProvider(
  { aiService, model, url }: MergedFrontmatterConfig,
  settings: ChatGPT_MDSettings
): boolean {
  const selected = findProviderByModel(model);
  if (selected?.id === AI_SERVICE_COMPATIBLE) {
    if (!getCompatibleBaseUrl(settings.compatibleUrl) || !getCompatibleBaseUrl(url)) {
      new Notice("Nothing was sent. Check the gateway base URL in settings and the URL in this note.");
      return false;
    }
    if (!model.slice(AI_SERVICE_COMPATIBLE.length + 1).trim() || /[\r\n]/.test(model)) {
      new Notice("Nothing was sent. Choose a model or enter a model ID after compatible@.");
      return false;
    }
  }
  if (selected?.id === aiService) return true;
  if (!selected?.requiresModelPrefix && !findProviderDefinition(aiService)?.requiresModelPrefix) return true;

  new Notice("Nothing was sent. Use the model picker and remove any conflicting aiService from the note.");
  return false;
}

/**
 * Get the API URLs for all AI services based on frontmatter
 * Delegates to FrontmatterHelpers utility
 */
export function getAiApiUrls(frontmatter: Record<string, unknown>): Record<string, string> {
  return getApiUrlsFromFrontmatter(frontmatter);
}

/**
 * Get default API URLs for all services from settings
 */
export function getDefaultApiUrls(settings: ChatGPT_MDSettings): { [key: string]: string } {
  return Object.fromEntries(
    getProviderDefinitions().map((provider) => [provider.id, getProviderUrl(settings, provider)])
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      () => {
        window.clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

/**
 * Fetch available models from all services
 */
export async function fetchAvailableModels(
  aiService: IAiApiService,
  urls: { [key: string]: string },
  apiAuthService: { getApiKey(settings: ChatGPT_MDSettings, serviceType: string): string },
  settingsService: { getSettings(): ChatGPT_MDSettings },
  source: "picker" | "startup" = "picker"
): Promise<string[]> {
  try {
    const settings = settingsService.getSettings();
    const promises = getProviderDefinitions()
      .map((provider) => {
        if (
          provider.id === AI_SERVICE_COMPATIBLE &&
          (source === "startup" || !getCompatibleBaseUrl(settings.compatibleUrl))
        ) {
          return null;
        }
        const providerApiKey = apiAuthService.getApiKey(settings, provider.id);
        if (provider.requiresApiKey && !isValidApiKey(providerApiKey)) {
          return null;
        }

        return withTimeout(
          aiService.fetchAvailableModels(urls[provider.id], providerApiKey, settings, provider.id),
          FETCH_MODELS_TIMEOUT_MS,
          []
        );
      })
      .filter((promise): promise is Promise<string[]> => promise !== null);

    const results = await Promise.all(promises);
    return results.flat();
  } catch (error) {
    // Handle potential errors during fetch or Promise.all
    new Notice("Error fetching models: " + (error instanceof Error ? error.message : String(error)));
    Logger.error("Error fetching models", { error });
    // Depending on desired behavior, you might return [] or rethrow
    return []; // Return empty array on error to avoid breaking the modal
  }
}
