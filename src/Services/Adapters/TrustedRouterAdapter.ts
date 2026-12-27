import { ChatGPT_MDSettings } from "src/Models/Config";
import { ProviderType } from "./ProviderAdapter";
import { BaseProviderAdapter } from "./BaseProviderAdapter";

/** OpenAI-compatible adapter for TrustedRouter text models. */
export class TrustedRouterAdapter extends BaseProviderAdapter {
  readonly type: ProviderType = "trustedrouter";
  readonly displayName = "TrustedRouter";

  getAuthHeaders(apiKey: string): Record<string, string> {
    return {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };
  }

  async fetchModels(
    url: string,
    apiKey: string | undefined,
    _settings: ChatGPT_MDSettings | undefined,
    makeGetRequest: (url: string, headers: Record<string, string>, provider: string) => Promise<unknown>
  ): Promise<string[]> {
    if (!this.validateApiKey(apiKey)) return [];

    try {
      const baseUrl = url.replace(/\/+$/, "");
      const response = await makeGetRequest(
        `${baseUrl}${this.getApiPathSuffix(baseUrl)}/models`,
        this.getAuthHeaders(apiKey!),
        this.type
      );
      return this.getObjectArray(response, "data")
        .filter((model) => this.writesText(model))
        .map((model) => model.id)
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        .sort((a, b) => a.localeCompare(b))
        .map((id) => this.prefixModelId(id));
    } catch (error) {
      this.handleFetchError(error);
      return [];
    }
  }

  /** The model list also has image, speech and embedding models, which cannot answer a chat. */
  private writesText(model: Record<string, unknown>): boolean {
    const outputs = (model.architecture as { output_modalities?: unknown } | null | undefined)?.output_modalities;
    return !Array.isArray(outputs) || outputs.includes("text");
  }
}
