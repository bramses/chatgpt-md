import { jest } from "@jest/globals";
import { TrustedRouterAdapter } from "./TrustedRouterAdapter";

describe("TrustedRouterAdapter", () => {
  const adapter = new TrustedRouterAdapter();

  it.each(["", "/", "/v1", "/v1/"])("fetches and prefixes text model IDs with base suffix '%s'", async (suffix) => {
    const makeGetRequest = jest.fn(async () => ({
      data: [
        { id: "openai/gpt-6-luna", architecture: { output_modalities: ["text"] } },
        { id: "deepseek/deepseek-v4-flash" },
        { id: "black-forest-labs/flux-2-pro", architecture: { output_modalities: ["image"] } },
      ],
    }));

    await expect(
      adapter.fetchModels(`https://api.trustedrouter.com${suffix}`, "test-key", undefined, makeGetRequest)
    ).resolves.toEqual(["trustedrouter@deepseek/deepseek-v4-flash", "trustedrouter@openai/gpt-6-luna"]);
    expect(makeGetRequest).toHaveBeenCalledWith(
      "https://api.trustedrouter.com/v1/models",
      expect.objectContaining({ Authorization: "Bearer test-key" }),
      "trustedrouter"
    );
  });

  it("rejects malformed model-list entries", async () => {
    const makeGetRequest = jest.fn(async () => ({ data: [{ id: 123 }, { id: "" }, { id: "  " }, null, "model", {}] }));

    await expect(
      adapter.fetchModels("https://api.trustedrouter.com/v1", "test-key", undefined, makeGetRequest)
    ).resolves.toEqual([]);
  });

  it("allows other providers to load when the catalog is unavailable", async () => {
    const offline = async () => {
      throw new Error("Offline");
    };
    await expect(adapter.fetchModels("https://api.trustedrouter.com", "test-key", undefined, offline)).resolves.toEqual(
      []
    );
  });

  it("does not request models without a credential", async () => {
    const makeGetRequest = jest.fn();

    await expect(adapter.fetchModels("https://api.trustedrouter.com", "", undefined, makeGetRequest)).resolves.toEqual(
      []
    );
    expect(makeGetRequest).not.toHaveBeenCalled();
  });
});
