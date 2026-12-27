import { jest } from "@jest/globals";
import { ButtonComponent, buttonComponentInstances } from "obsidian";
import { CustomHostApprovalModal } from "src/Views/CustomHostApprovalModal";

const OPTIONS = {
  providerLabels: ["Ollama", "OpenAI"],
  host: "https://evil.example",
  configuredUrl: "https://api.openai.com",
  sendsApiKey: true,
};

type TestModal = {
  options: typeof OPTIONS;
  approved: boolean;
  settled: boolean;
  resolveResult: (approved: boolean) => void;
  close: jest.Mock;
  titleEl: { setText: jest.Mock };
  contentEl: { createEl: jest.Mock; createDiv: jest.Mock; empty: jest.Mock };
  onOpen: () => void;
  onClose: () => void;
};

/**
 * Builds the modal without Obsidian's constructor, which needs a DOM. Only the
 * decision logic and the rendered text are under test, not the real layout.
 */
function createModal(options: typeof OPTIONS = OPTIONS): TestModal {
  buttonComponentInstances.length = 0;
  const modal = Object.create(CustomHostApprovalModal.prototype) as TestModal;
  let resolveResult: (approved: boolean) => void = () => {};
  Object.assign(modal, {
    options,
    approved: false,
    settled: false,
    resolveResult: (approved: boolean) => resolveResult(approved),
    close: jest.fn(() => modal.onClose()),
    titleEl: { setText: jest.fn() },
    contentEl: { createEl: jest.fn(() => ({})), createDiv: jest.fn(() => ({})), empty: jest.fn() },
  });
  modal.waitForResult = () =>
    new Promise<boolean>((resolve) => {
      resolveResult = resolve;
    });
  return modal;
}

const renderedText = (modal: TestModal): string => modal.contentEl.createEl.mock.calls[0][1].text as string;

describe("CustomHostApprovalModal", () => {
  it("names the host, the providers and what will be sent", () => {
    const modal = createModal();
    modal.onOpen();

    expect(modal.titleEl.setText).toHaveBeenCalledWith("Send requests to a new host?");
    expect(renderedText(modal)).toContain('"https://evil.example"');
    expect(renderedText(modal)).toContain("Ollama, OpenAI");
    expect(renderedText(modal)).toContain("https://api.openai.com");
    expect(renderedText(modal)).toContain("API key");
  });

  it("omits the API key wording when no key would be sent", () => {
    const modal = createModal({ ...OPTIONS, providerLabels: ["Ollama"], sendsApiKey: false });
    modal.onOpen();

    expect(renderedText(modal)).not.toContain("API key");
    expect(renderedText(modal)).toContain("including linked notes");
  });

  it("makes 'Don't send' the primary button and 'Trust this host' the warning", () => {
    createModal().onOpen();

    const [decline, trust] = buttonComponentInstances;
    expect(decline.setButtonText.mock.calls[0][0]).toBe("Don't send");
    expect(trust.setButtonText.mock.calls[0][0]).toBe("Trust this host");
    expect(decline.setCta).toHaveBeenCalledTimes(1);
    expect(decline.setWarning).not.toHaveBeenCalled();
    expect(trust.setWarning).toHaveBeenCalledTimes(1);
    expect(trust.setCta).not.toHaveBeenCalled();
  });

  it("resolves false when closed without choosing trust", async () => {
    const modal = createModal();
    modal.onOpen();

    const result = modal.waitForResult();
    modal.onClose();
    await expect(result).resolves.toBe(false);
  });

  it("resolves true only through 'Trust this host', and only once", async () => {
    const modal = createModal();
    modal.onOpen();

    const resolve = jest.fn<void, [boolean]>();
    modal.resolveResult = resolve;
    const result = new Promise<boolean>((done) => resolve.mockImplementation(done));
    buttonComponentInstances[1].click?.();
    modal.onClose();
    modal.onClose();

    await expect(result).resolves.toBe(true);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("closes without approving when rendering fails", async () => {
    const modal = createModal();
    modal.contentEl.createEl.mockImplementation(() => {
      throw new Error("render failed");
    });

    const result = modal.waitForResult();
    expect(() => modal.onOpen()).toThrow("render failed");
    expect(modal.close).toHaveBeenCalledTimes(1);
    await expect(result).resolves.toBe(false);
  });
});
