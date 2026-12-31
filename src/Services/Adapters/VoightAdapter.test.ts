import { jest } from "@jest/globals";
import { VoightAdapter } from "./VoightAdapter";

describe("VoightAdapter", () => {
  const adapter = new VoightAdapter();

  it.each(["", "/", "/v1", "/v1/"])("fetches and prefixes model IDs with base suffix '%s'", async (suffix) => {
    const makeGetRequest = jest.fn(async () => ({
      data: [
        { id: "qwen/qwen4-35b-a3b", object: "model" },
        { id: "z-ai/glm-5.4", object: "model" },
      ],
    }));

    await expect(
      adapter.fetchModels(`https://gateway.voight.xyz${suffix}`, "test-key", undefined, makeGetRequest)
    ).resolves.toEqual(["voight@qwen/qwen4-35b-a3b", "voight@z-ai/glm-5.4"]);
    expect(makeGetRequest).toHaveBeenCalledWith(
      "https://gateway.voight.xyz/v1/models",
      expect.objectContaining({ Authorization: "Bearer test-key" }),
      "voight"
    );
  });

  it("rejects malformed model-list entries", async () => {
    const makeGetRequest = jest.fn(async () => ({ data: [{ id: 123 }, { id: "" }, { id: "  " }, null, "model", {}] }));

    await expect(
      adapter.fetchModels("https://gateway.voight.xyz/v1", "test-key", undefined, makeGetRequest)
    ).resolves.toEqual([]);
  });

  it("allows other providers to load when the catalog is unavailable", async () => {
    const offline = async () => {
      throw new Error("Offline");
    };
    await expect(adapter.fetchModels("https://gateway.voight.xyz", "test-key", undefined, offline)).resolves.toEqual(
      []
    );
  });

  it("does not request models without a credential", async () => {
    const makeGetRequest = jest.fn();

    await expect(adapter.fetchModels("https://gateway.voight.xyz", "", undefined, makeGetRequest)).resolves.toEqual([]);
    expect(makeGetRequest).not.toHaveBeenCalled();
  });
});
