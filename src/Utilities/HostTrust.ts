import { AI_SERVICE_COMPATIBLE } from "src/Constants";
import { ChatGPT_MDSettings } from "src/Models/Config";
import {
  findProviderDefinition,
  getModelProviderId,
  getProviderDefinitions,
} from "src/Services/Providers/ProviderRegistry";
import { aiProviderFromUrl } from "src/Utilities/ProviderHelpers";
import { parseSettingsFrontmatter } from "src/Utilities/YamlHelpers";

/**
 * Decides whether a request URL chosen by note frontmatter is trusted.
 *
 * Note frontmatter can replace the provider URL (`url:`). That URL is
 * trusted only when its origin matches an address the user configured in
 * settings, or the user approved that host. The list of approved hosts is
 * read from plugin settings only, never from merged frontmatter, because a
 * note could otherwise approve itself.
 */

/** Returns the normalized origin of an http(s) URL, or null when it is not one. */
export function getRequestUrlOrigin(url: unknown): string | null {
  if (typeof url !== "string" || url.trim() === "") return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    // The desktop transport connects to 127.0.0.1 for "localhost"; treat both as one host.
    const hostname = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;
    return `${parsed.protocol}//${hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  } catch {
    return null;
  }
}

/** Host shown to the user in prompts and notices. */
export function describeRequestUrl(url: string): string {
  return getRequestUrlOrigin(url) ?? url.trim();
}

/** One approved host per line, formatted as `<provider id> <origin>`. */
export function formatTrustedCustomHost(providerId: string, origin: string): string {
  return `${providerId} ${origin}`;
}

export function parseTrustedCustomHosts(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** Addresses the user configured for a provider, as origins. */
function getConfiguredOrigins(settings: ChatGPT_MDSettings, providerId: string): string[] {
  const provider = findProviderDefinition(providerId);
  const candidates: unknown[] = [];
  if (providerId !== AI_SERVICE_COMPATIBLE)
    candidates.push(parseSettingsFrontmatter(settings.defaultChatFrontmatter ?? "").url);
  if (provider) candidates.unshift(settings[provider.urlSetting], provider.defaultUrl);
  return candidates.map(getRequestUrlOrigin).filter((origin): origin is string => origin !== null);
}

/**
 * True when `url` may be used for `providerId` without asking. An unknown
 * provider id is never trusted.
 */
export function isUrlTrustedForProvider(url: string, providerId: string, settings: ChatGPT_MDSettings): boolean {
  if (!findProviderDefinition(providerId)) return false;

  const origin = getRequestUrlOrigin(url);
  if (origin === null) return false;
  if (getConfiguredOrigins(settings, providerId).includes(origin)) return true;

  return parseTrustedCustomHosts(settings.trustedCustomHosts).includes(formatTrustedCustomHost(providerId, origin));
}

/**
 * Providers whose credentials may be used for a request: the resolved service
 * and the provider implied by the model prefix. Title inference selects its key
 * by model, so checking only `aiService` would miss that key.
 */
export function getRequestProviderIds(aiService: string, model: string, url: string): string[] {
  return [...new Set([aiService, aiProviderFromUrl(url, model)].filter((id): id is string => Boolean(id)))];
}

/** A bare model can resolve to a legacy service by URL or key, but titles use the adapter's credential. */
export function getTitleProviderIds(aiService: string, model: string, url: string): string[] {
  return [...new Set([...getRequestProviderIds(aiService, model, url), getModelProviderId(model)])];
}

/** The configured address of a provider, for display next to an untrusted host. */
export function getConfiguredProviderUrl(settings: ChatGPT_MDSettings, providerId: string): string {
  const provider = findProviderDefinition(providerId);
  if (!provider) return "";
  return settings[provider.urlSetting] || provider.defaultUrl;
}

export function getProviderLabel(providerId: string): string {
  return getProviderDefinitions().find((provider) => provider.id === providerId)?.label ?? providerId;
}

/** Appends an approved host to the newline-separated setting, without duplicates. */
export function withTrustedCustomHost(current: unknown, providerId: string, origin: string): string {
  const entry = formatTrustedCustomHost(providerId, origin);
  const entries = parseTrustedCustomHosts(current);
  return entries.includes(entry) ? entries.join("\n") : [...entries, entry].join("\n");
}
