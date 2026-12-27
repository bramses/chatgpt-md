import { App, ButtonComponent, Modal } from "obsidian";

export interface CustomHostApprovalModalOptions {
  providerLabels: string[];
  /** Host the note wants to send the request to. */
  host: string;
  /** Address the user configured for the provider, shown for comparison. */
  configuredUrl: string;
  /** Whether a stored API key would be sent to the host. */
  sendsApiKey: boolean;
}

/**
 * Asks the user to approve a host that a note's frontmatter selected. Closing
 * the modal counts as "do not send".
 */
export class CustomHostApprovalModal extends Modal {
  private resolveResult: (approved: boolean) => void = () => {};
  private approved = false;
  private settled = false;

  constructor(
    app: App,
    private readonly options: CustomHostApprovalModalOptions
  ) {
    super(app);
  }

  onOpen(): void {
    try {
      this.render();
    } catch (error) {
      // Never leave the caller waiting on a dialog that could not be built.
      this.approved = false;
      this.close();
      throw error;
    }
  }

  private render(): void {
    const { providerLabels, host, configuredUrl, sendsApiKey } = this.options;
    const providers = providerLabels.join(", ");
    this.titleEl.setText("Send requests to a new host?");

    this.contentEl.createEl("p", {
      cls: "chatgpt-md-confirmation-body",
      text:
        `This note asks ChatGPT MD to use "${host}" instead of your ${providers} address (${configuredUrl}). ` +
        (sendsApiKey
          ? `Your ${providers} API key and the text of this note, including linked notes, will be sent to that host. `
          : `The text of this note, including linked notes, will be sent to that host. `) +
        `Continue only if you added this address yourself.`,
    });

    const buttons = this.contentEl.createDiv({ cls: "chatgpt-md-confirmation-buttons" });
    new ButtonComponent(buttons)
      .setButtonText("Don't send")
      .setCta()
      .onClick(() => this.close());
    new ButtonComponent(buttons)
      .setButtonText("Trust this host")
      .setWarning()
      .onClick(() => {
        this.approved = true;
        this.close();
      });
  }

  /** Resolves true when the user chose "Trust this host". */
  waitForResult(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolveResult = resolve;
      try {
        this.open();
      } catch {
        resolve(false);
      }
    });
  }

  onClose(): void {
    this.contentEl.empty();
    if (this.settled) return;
    this.settled = true;
    this.resolveResult(this.approved);
  }
}
