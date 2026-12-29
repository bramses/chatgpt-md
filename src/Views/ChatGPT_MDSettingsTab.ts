import { App, Notice, Plugin, PluginSettingTab, Setting } from "obsidian";
import { ChatGPT_MDSettings } from "src/Models/Config";
import { getCompatibleBaseUrl } from "src/Services/Adapters/OpenAICompatibleAdapter";
import { ApiAuthService, isValidApiKey, isValidSecretId } from "src/Services/ApiAuthService";
import { CredentialDefinition, getCredentialDefinitions } from "src/Services/Providers/ProviderRegistry";
import { COLLAPSIBLE_GROUPS, createSettingsSchema, SettingDefinition } from "./settingsSchema";
import { ConfirmationModal } from "./ConfirmationModal";

interface SettingsProvider {
  settings: ChatGPT_MDSettings;
  updateSettings: (settings: Partial<ChatGPT_MDSettings>) => void;
  saveSettings: () => Promise<void>;
  retryCredentialMigration: () => Promise<unknown>;
  deleteInsecureCredentialCopy: (definition: CredentialDefinition) => Promise<boolean>;
  apiAuthService: ApiAuthService;
}

const NUMERIC_RANGES: Partial<Record<keyof ChatGPT_MDSettings, { min: number; max: number }>> = {
  headingLevel: { min: 0, max: 6 },
  maxWebSearchResults: { min: 1, max: 10 },
  openaiDefaultTemperature: { min: 0, max: 2 },
  anthropicDefaultTemperature: { min: 0, max: 1 },
  geminiDefaultTemperature: { min: 0, max: 2 },
  openrouterDefaultTemperature: { min: 0, max: 2 },
  atlascloudDefaultTemperature: { min: 0, max: 2 },
  zaiDefaultTemperature: { min: 0, max: 1 },
  ollamaDefaultTemperature: { min: 0, max: 2 },
  lmstudioDefaultTemperature: { min: 0, max: 2 },
  openaiDefaultTopP: { min: 0, max: 1 },
  geminiDefaultTopP: { min: 0, max: 1 },
  openrouterDefaultTopP: { min: 0, max: 1 },
  atlascloudDefaultTopP: { min: 0, max: 1 },
  ollamaDefaultTopP: { min: 0, max: 1 },
  lmstudioDefaultTopP: { min: 0, max: 1 },
  openaiDefaultPresencePenalty: { min: -2, max: 2 },
  openaiDefaultFrequencyPenalty: { min: -2, max: 2 },
  openrouterDefaultPresencePenalty: { min: -2, max: 2 },
  openrouterDefaultFrequencyPenalty: { min: -2, max: 2 },
  atlascloudDefaultPresencePenalty: { min: -2, max: 2 },
  atlascloudDefaultFrequencyPenalty: { min: -2, max: 2 },
  lmstudioDefaultPresencePenalty: { min: -2, max: 2 },
  lmstudioDefaultFrequencyPenalty: { min: -2, max: 2 },
};

const INVALID_GATEWAY_URL = "Enter an HTTP or HTTPS base URL without credentials, query parameters or a fragment.";

export function parseSettingValue(schema: SettingDefinition, value: string | boolean): string | number | boolean {
  if (schema.id === "compatibleUrl" && typeof value === "string") {
    const url = value.trim();
    if (url && !getCompatibleBaseUrl(url)) {
      throw new Error(INVALID_GATEWAY_URL);
    }
    return url;
  }
  if (schema.valueType !== "number") return value;

  const parsedValue = typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  const range = NUMERIC_RANGES[schema.id];
  const outsideRange = range && (parsedValue < range.min || parsedValue > range.max);

  if (!Number.isFinite(parsedValue) || outsideRange) {
    const rangeDescription = range ? ` between ${range.min} and ${range.max}` : "";
    throw new Error(`${schema.name} must be a valid number${rangeDescription}.`);
  }

  return parsedValue;
}

export class ChatGPT_MDSettingsTab extends PluginSettingTab {
  settingsProvider: SettingsProvider;
  private displayInProgress = false;

  constructor(app: App, plugin: Plugin, settingsProvider: SettingsProvider) {
    super(app, plugin);
    this.settingsProvider = settingsProvider;
  }

  /**
   * Type-safe helper method to update settings
   */
  private updateSetting<K extends keyof ChatGPT_MDSettings>(key: K, value: ChatGPT_MDSettings[K]): void {
    this.settingsProvider.updateSettings({ [key]: value });
  }

  display(): void {
    void this.displayAfterMigration();
  }

  private async displayAfterMigration(): Promise<void> {
    if (this.displayInProgress) return;
    this.displayInProgress = true;
    try {
      await this.settingsProvider.retryCredentialMigration();
    } catch {
      new Notice("Some credentials could not be migrated. They remain available and will be retried.");
    }

    try {
      this.renderSettings();
    } finally {
      this.displayInProgress = false;
    }
  }

  private renderSettings(): void {
    const { containerEl } = this;
    containerEl.empty();
    const settingsSchema = createSettingsSchema(this.settingsProvider.settings);
    const { regularGroups, collapsibleGroups } = this.groupSettings(settingsSchema);
    this.renderPriorityGroups(containerEl, regularGroups);
    this.renderProviderGroups(containerEl, collapsibleGroups);
    this.renderRemainingGroups(containerEl, regularGroups);
  }

  private groupSettings(settingsSchema: SettingDefinition[]): {
    regularGroups: Record<string, SettingDefinition[]>;
    collapsibleGroups: Record<string, SettingDefinition[]>;
  } {
    return settingsSchema.reduce<{
      regularGroups: Record<string, SettingDefinition[]>;
      collapsibleGroups: Record<string, SettingDefinition[]>;
    }>(
      (groups, setting) => {
        const target = COLLAPSIBLE_GROUPS.includes(setting.group) ? groups.collapsibleGroups : groups.regularGroups;
        target[setting.group] = [...(target[setting.group] || []), setting];
        return groups;
      },
      { regularGroups: {}, collapsibleGroups: {} }
    );
  }

  private renderPriorityGroups(container: HTMLElement, regularGroups: Record<string, SettingDefinition[]>): void {
    this.renderRegularGroup(container, regularGroups, "API Keys");
    this.renderRegularGroup(container, regularGroups, "Chat Behavior");
  }

  private renderRegularGroup(
    container: HTMLElement,
    regularGroups: Record<string, SettingDefinition[]>,
    group: string
  ): void {
    const settings = regularGroups[group];
    if (!settings) return;

    this.renderGroupHeader(container, group);
    settings.forEach((setting) => this.createSettingElement(container, setting));
    container.createEl("hr");
    delete regularGroups[group];
  }

  private renderProviderGroups(container: HTMLElement, collapsibleGroups: Record<string, SettingDefinition[]>): void {
    if (Object.keys(collapsibleGroups).length === 0) return;

    this.renderGroupHeader(container, "Provider Settings");
    container.createEl("p", {
      text: "Configure default settings for each AI provider. Click to expand.",
      cls: "setting-item-description chatgpt-md-settings-provider-note",
    });

    Object.entries(collapsibleGroups).forEach(([group, settings]) => {
      this.renderCollapsibleGroup(container, group, settings);
    });
    container.createEl("hr");
  }

  private renderRemainingGroups(container: HTMLElement, regularGroups: Record<string, SettingDefinition[]>): void {
    Object.keys(regularGroups).forEach((group) => this.renderRegularGroup(container, regularGroups, group));
  }

  /**
   * Render a group header
   */
  private renderGroupHeader(container: HTMLElement, title: string): void {
    new Setting(container).setName(title).setHeading();
  }

  /**
   * Render a collapsible group using details/summary elements
   */
  private renderCollapsibleGroup(container: HTMLElement, group: string, settings: SettingDefinition[]): void {
    const details = container.createEl("details", { cls: "chatgpt-md-collapsible-group" });
    details.createEl("summary", { text: group });
    const content = details.createDiv({ cls: "chatgpt-md-collapsible-content" });

    settings.forEach((setting) => {
      this.createSettingElement(content, setting);
    });
  }

  createSettingElement(container: HTMLElement, schema: SettingDefinition): void {
    const setting = new Setting(container).setName(schema.name).setDesc(schema.description);
    this.populateSetting(setting, schema);
  }

  private populateSetting(setting: Setting, schema: SettingDefinition): void {
    if (schema.type === "text") this.addTextSetting(setting, schema);
    if (schema.type === "credential") this.addCredentialSetting(setting, schema);
    if (schema.type === "textarea") this.addTextareaSetting(setting, schema);
    if (schema.type === "toggle") this.addToggleSetting(setting, schema);
    if (schema.type === "dropdown" && schema.options) this.addDropdownSetting(setting, schema);
  }

  private addCredentialSetting(setting: Setting, schema: SettingDefinition): void {
    const SecretControl = this.settingsProvider.apiAuthService.getSecretComponentConstructor();
    if (!SecretControl || !schema.secretIdSetting) {
      this.addTextSetting(setting, schema);
      return;
    }

    const persistedReference = this.settingsProvider.settings[schema.secretIdSetting];
    const control = new SecretControl(this.app, setting.controlEl);
    control.setValue(isValidSecretId(persistedReference) ? persistedReference : "");
    control.onChange((value: unknown) => {
      void this.saveSecretReference(schema.secretIdSetting!, value, schema.name);
    });

    const definition = getCredentialDefinitions().find((item) => item.legacySetting === schema.id);
    if (definition) this.addInsecureCopyAction(setting, definition);
  }

  private addInsecureCopyAction(setting: Setting, definition: CredentialDefinition): void {
    const legacy = this.settingsProvider.settings[definition.legacySetting];
    if (
      !isValidApiKey(legacy) ||
      !this.settingsProvider.apiAuthService.hasValidReference(this.settingsProvider.settings, definition)
    ) {
      return;
    }

    setting.setDesc(
      `${definition.label} has an insecure plaintext copy in plugin data. The secure credential is already authoritative.`
    );
    setting.addButton((button) =>
      button
        .setButtonText("Delete insecure copy")
        .setWarning()
        .onClick(() => {
          new ConfirmationModal(this.app, {
            title: "Delete insecure copy",
            body: `Delete the insecure ${definition.label} plaintext copy? The secure credential is unaffected.`,
            confirmText: "Delete insecure copy",
            onConfirm: async () => {
              try {
                if (await this.settingsProvider.deleteInsecureCredentialCopy(definition)) this.display();
              } catch {
                new Notice("The insecure copy could not be deleted and was retained.");
              }
            },
          }).open();
        })
    );
  }

  private async saveSecretReference(key: keyof ChatGPT_MDSettings, value: unknown, label: string): Promise<void> {
    if (value !== "" && !isValidSecretId(value)) {
      new Notice(`Invalid credential selection for ${label}`);
      return;
    }

    const previous = this.settingsProvider.settings[key];
    this.updateSetting(key, value);
    try {
      await this.settingsProvider.saveSettings();
    } catch {
      this.updateSetting(key, previous);
      new Notice(`Could not save credential selection for ${label}`);
    }
  }

  private addTextSetting(setting: Setting, schema: SettingDefinition): void {
    if (schema.id === "compatibleUrl") {
      this.addGatewayUrl(setting, schema);
      return;
    }
    setting.addText((text) => {
      text
        .setPlaceholder(schema.placeholder || "")
        .setValue(String(this.settingsProvider.settings[schema.id]))
        .onChange((value) => this.saveSetting(schema, value));
      text.inputEl.addClass("chatgpt-md-setting-input");
      return text;
    });
  }

  /** Commit the complete address together. A partially typed URL is never a request destination. */
  private addGatewayUrl(setting: Setting, schema: SettingDefinition): void {
    const { settings } = this.settingsProvider;
    setting.addText((text) => {
      const refresh = () => {
        text.setValue(settings.compatibleUrl);
        const base = getCompatibleBaseUrl(settings.compatibleUrl);
        setting.setDesc(
          base ? `Chats go to ${base}/chat/completions. Clear the URL to disable this gateway.` : schema.description
        );
      };
      text.setPlaceholder(schema.placeholder || "");
      text.inputEl.addClass("chatgpt-md-setting-input");
      text.inputEl.type = "url";
      refresh();
      text.inputEl.addEventListener("keydown", (event) => {
        if (event.key === "Enter") text.inputEl.blur();
      });
      text.inputEl.addEventListener("change", () => {
        const previous = settings.compatibleUrl;
        const next = text.getValue().trim();
        const base = getCompatibleBaseUrl(next);
        const save = () => this.saveGatewayUrl(schema, next).then(refresh);
        if (
          base &&
          base !== getCompatibleBaseUrl(previous) &&
          (previous || settings.compatibleApiKeySecretId || settings.compatibleApiKey)
        ) {
          refresh();
          new ConfirmationModal(this.app, {
            title: "Change gateway?",
            body: `Existing compatible@ notes without a URL override will use ${base}. This server will receive your requests and any selected gateway key.`,
            confirmText: "Use this gateway",
            onConfirm: save,
          }).open();
        } else {
          void save();
        }
      });
    });
  }

  private async saveGatewayUrl(schema: SettingDefinition, value: string): Promise<void> {
    const previous = this.settingsProvider.settings.compatibleUrl;
    try {
      this.updateSetting("compatibleUrl", String(parseSettingValue(schema, value)));
    } catch {
      new Notice(INVALID_GATEWAY_URL);
      return;
    }
    try {
      await this.settingsProvider.saveSettings();
    } catch {
      this.updateSetting("compatibleUrl", previous);
      new Notice("Could not save the gateway URL.");
    }
  }

  private addTextareaSetting(setting: Setting, schema: SettingDefinition): void {
    setting.addTextArea((text) => {
      text
        .setPlaceholder(schema.placeholder || "")
        .setValue(String(this.settingsProvider.settings[schema.id] || schema.placeholder))
        .onChange((value) => this.saveSetting(schema, value));
      text.inputEl.addClass("chatgpt-md-setting-input");
      this.applyTextareaHeight(text.inputEl, schema);
      return text;
    });
  }

  private addToggleSetting(setting: Setting, schema: SettingDefinition): void {
    setting.addToggle((toggle) =>
      toggle
        .setValue(Boolean(this.settingsProvider.settings[schema.id]))
        .onChange((value) => this.saveSetting(schema, value))
    );
  }

  private addDropdownSetting(setting: Setting, schema: SettingDefinition): void {
    setting.addDropdown((dropdown) => {
      dropdown.addOptions(schema.options || {});
      dropdown.setValue(String(this.settingsProvider.settings[schema.id]));
      dropdown.onChange((value) => this.saveSetting(schema, value));
      dropdown.selectEl.addClass("chatgpt-md-setting-input");
      return dropdown;
    });
  }

  private applyTextareaHeight(inputEl: HTMLTextAreaElement, schema: SettingDefinition): void {
    if (schema.id === "defaultChatFrontmatter" || schema.id === "pluginSystemMessage") {
      inputEl.addClass("chatgpt-md-textarea-large");
    }

    if (schema.id === "toolEnabledModels") {
      inputEl.addClass("chatgpt-md-textarea-medium");
    }
  }

  private async saveSetting(schema: SettingDefinition, value: string | boolean): Promise<void> {
    try {
      const parsedValue = parseSettingValue(schema, value);
      this.updateSetting(schema.id, parsedValue);
      await this.settingsProvider.saveSettings();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : `Invalid value for ${schema.name}`);
    }
  }
}
