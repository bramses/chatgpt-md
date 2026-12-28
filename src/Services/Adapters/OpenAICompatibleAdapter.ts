import { ChatGPT_MDSettings } from "src/Models/Config";
import { BaseProviderAdapter } from "./BaseProviderAdapter";

export abstract class OpenAICompatibleAdapter extends BaseProviderAdapter {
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
      const response = await makeGetRequest(this.getModelsUrl(url), this.getAuthHeaders(apiKey!), this.type);
      return this.getObjectArray(response, "data")
        .map((model) => model.id)
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        .sort((a, b) => a.localeCompare(b))
        .map((id) => this.prefixModelId(id));
    } catch (error) {
      this.handleFetchError(error);
      return [];
    }
  }
}
