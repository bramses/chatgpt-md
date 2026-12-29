import { AI_SERVICE_COMPATIBLE } from "src/Constants";
import type { ChatGPT_MDSettings } from "src/Models/Config";
import { BaseProviderAdapter } from "./BaseProviderAdapter";

const PREFIX = `${AI_SERVICE_COMPATIBLE}@`;

/** Keep custom paths intact. Only a bare host implies /v1. */
export function getCompatibleBaseUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const raw = value.trim();
  if (!/^https?:\/\/[^/]/i.test(raw) || /[\s\\?#]/.test(raw)) return;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return;
    const path = url.pathname.replace(/\/+$/, "");
    return url.origin + (path ? path.replace(/\/chat\/completions$/, "") : "/v1");
  } catch {
    return;
  }
}

function validModelId(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && !/[\r\n]/.test(value);
}

/** Skip image, speech and embedding models. Entries that don't state their output are kept. */
function canWriteText(model: Record<string, unknown>): boolean {
  const outputs = (model.architecture as { output_modalities?: unknown } | null | undefined)?.output_modalities;
  return !Array.isArray(outputs) || outputs.length === 0 || outputs.includes("text");
}

/** Only a blank manual field opts in to discovery, even if saved settings are malformed. */
export function usesCompatibleCatalog(settings: ChatGPT_MDSettings): boolean {
  const value = settings.compatibleDefaultModel;
  return value == null || (typeof value === "string" && !value.trim());
}

/** Accept both the raw server ID and a model copied from a note. */
export function getCompatibleModel(settings: ChatGPT_MDSettings): string | undefined {
  const value = settings.compatibleDefaultModel;
  if (!validModelId(value) || !getCompatibleBaseUrl(settings.compatibleUrl)) return;
  const model = value.trim();
  const id = model.startsWith(PREFIX) ? model.slice(PREFIX.length).trim() : model;
  return id ? PREFIX + id : undefined;
}

export class OpenAICompatibleAdapter extends BaseProviderAdapter {
  readonly type = AI_SERVICE_COMPATIBLE;
  readonly displayName = "OpenAI-compatible";

  requiresApiKey(): boolean {
    return false;
  }

  getAuthHeaders(apiKey?: string): Record<string, string> {
    return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  }

  getApiBaseUrl(url: string): string {
    const base = getCompatibleBaseUrl(url);
    if (!base) throw new Error("Set a valid OpenAI-compatible base URL in ChatGPT MD settings.");
    return base;
  }

  async fetchModels(
    _url: string,
    apiKey: string | undefined,
    settings: ChatGPT_MDSettings | undefined,
    makeGetRequest: (url: string, headers: Record<string, string>, provider: string) => Promise<unknown>
  ): Promise<string[]> {
    // Never use a note-supplied URL for credentialed discovery.
    const base = getCompatibleBaseUrl(settings?.compatibleUrl);
    if (!settings || !base) return [];
    if (!usesCompatibleCatalog(settings)) {
      const manual = getCompatibleModel(settings);
      return manual ? [manual] : [];
    }

    try {
      const response = await makeGetRequest(`${base}/models`, this.getAuthHeaders(apiKey), this.type);
      const ids = this.getObjectArray(response, "data")
        .filter(canWriteText)
        .map((item) => item.id)
        .filter(validModelId)
        .map((id) => this.prefixModelId(id.trim()));
      return [...new Set(ids)].sort();
    } catch {
      // A server can support chat without exposing a model catalog.
      return [];
    }
  }
}
