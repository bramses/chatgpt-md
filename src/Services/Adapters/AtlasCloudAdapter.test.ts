import { jest } from "@jest/globals";
import { AtlasCloudAdapter } from "./AtlasCloudAdapter";

describe("AtlasCloudAdapter", () => {
  const adapter = new AtlasCloudAdapter();

  it.each(["", "/", "/v1", "/v1/"])("fetches and prefixes model IDs with base suffix '%s'", async (suffix) => {
    const makeGetRequest = jest.fn(async () => ({
      data: [
        { id: "deepseek-ai/deepseek-v4-pro", object: "model" },
        { id: "qwen/qwen3.8-max", object: "model" },
      ],
    }));

    await expect(
      adapter.fetchModels(`https://api.atlascloud.ai${suffix}`, "test-key", undefined, makeGetRequest)
    ).resolves.toEqual(["atlascloud@deepseek-ai/deepseek-v4-pro", "atlascloud@qwen/qwen3.8-max"]);
    expect(makeGetRequest).toHaveBeenCalledWith(
      "https://api.atlascloud.ai/v1/models",
      expect.objectContaining({ Authorization: "Bearer test-key" }),
      "atlascloud"
    );
  });

  it("rejects malformed model-list entries", async () => {
    const makeGetRequest = jest.fn(async () => ({ data: [{ id: 123 }, { id: "" }, { id: "  " }, null, "model", {}] }));

    await expect(
      adapter.fetchModels("https://api.atlascloud.ai/v1", "test-key", undefined, makeGetRequest)
    ).resolves.toEqual([]);
  });

  it("allows other providers to load when the catalog is unavailable", async () => {
    const offline = async () => {
      throw new Error("Offline");
    };
    await expect(adapter.fetchModels("https://api.atlascloud.ai", "test-key", undefined, offline)).resolves.toEqual([]);
  });

  it("does not request models without a credential", async () => {
    const makeGetRequest = jest.fn();

    await expect(adapter.fetchModels("https://api.atlascloud.ai", "", undefined, makeGetRequest)).resolves.toEqual([]);
    expect(makeGetRequest).not.toHaveBeenCalled();
  });
});
