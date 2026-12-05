import { App } from "obsidian";
import { CustomHostApprovalModal } from "src/Views/CustomHostApprovalModal";
import {
  describeRequestUrl,
  formatTrustedCustomHost,
  getConfiguredProviderUrl,
  getRequestUrlOrigin,
  getProviderLabel,
  isUrlTrustedForProvider,
  parseTrustedCustomHosts,
} from "src/Utilities/HostTrust";
import { Logger } from "src/Utilities/Logger";
import type { ApiAuthService } from "./ApiAuthService";
import type { SettingsService } from "./SettingsService";

export interface AuthorizeRequestUrlOptions {
  /** When false, an untrusted host is denied without showing a prompt. */
  prompt?: boolean;
}

/**
 * Guards request URLs chosen by note frontmatter: a URL is allowed only when
 * its origin matches what the user configured for every involved provider, or
 * the user approved the host. Untrusted URLs are denied regardless of whether
 * a key is stored, because the note's content would still be sent.
 * Callers own user-facing notices for denials.
 */
export class HostTrustService {
  constructor(
    private readonly app: App,
    private readonly settingsService: Pick<SettingsService, "getSettings" | "updateSettings" | "saveSettings">,
    private readonly apiAuthService: Pick<ApiAuthService, "getApiKey">
  ) {}

  /** Resolves true when `url` may be used for every provider in `providerIds`. */
  async authorizeRequestUrl(
    providerIds: string[],
    url: string,
    options: AuthorizeRequestUrlOptions = {}
  ): Promise<boolean> {
    const settings = this.settingsService.getSettings();
    const untrusted = providerIds.filter((providerId) => !isUrlTrustedForProvider(url, providerId, settings));
    if (untrusted.length === 0) return true;

    if (options.prompt === false) return false;

    const approved = await this.confirmCustomHost(untrusted, url, settings);
    if (approved) untrusted.forEach((providerId) => this.rememberCustomHost(providerId, url));
    return approved;
  }

  private confirmCustomHost(
    providerIds: string[],
    url: string,
    settings: ReturnType<SettingsService["getSettings"]>
  ): Promise<boolean> {
    const sendsApiKey = providerIds.some((providerId) => this.apiAuthService.getApiKey(settings, providerId) !== "");
    return new CustomHostApprovalModal(this.app, {
      providerLabels: providerIds.map(getProviderLabel),
      host: describeRequestUrl(url),
      configuredUrl: getConfiguredProviderUrl(settings, providerIds[0]),
      sendsApiKey,
    }).waitForResult();
  }

  private rememberCustomHost(providerId: string, url: string): void {
    const origin = getRequestUrlOrigin(url);
    if (origin === null) return;

    const settings = this.settingsService.getSettings();
    const entry = formatTrustedCustomHost(providerId, origin);
    const entries = parseTrustedCustomHosts(settings.trustedCustomHosts);
    this.settingsService.updateSettings({
      trustedCustomHosts: entries.includes(entry) ? entries.join("\n") : [...entries, entry].join("\n"),
    });
    void this.settingsService.saveSettings().catch((error: unknown) => {
      // The request still proceeds; the user is asked again next time.
      Logger.warn("Could not save the trusted host", { error });
    });
  }
}
