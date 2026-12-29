import { jest } from "@jest/globals";
import { DEFAULT_SETTINGS } from "src/Models/Config";
import { OpenAICompatibleAdapter, getCompatibleBaseUrl, getCompatibleModel } from "./OpenAICompatibleAdapter";

const adapter = new OpenAICompatibleAdapter();

describe("OpenAI-compatible endpoints", () => {
  it.each([
    ["https://gateway.example", "https://gateway.example/v1"],
    [" http://localhost:8080/ ", "http://localhost:8080/v1"],
    ["https://gateway.example/v1///", "https://gateway.example/v1"],
    ["https://gateway.example/proxy/v1", "https://gateway.example/proxy/v1"],
    ["https://gateway.example/custom/api/", "https://gateway.example/custom/api"],
    ["https://gateway.example/custom/chat/completions/", "https://gateway.example/custom"],
    ["https://gateway.example/chat/completions", "https://gateway.example"],
  ])("normalizes %s for the catalog and chat", async (input, expected) => {
    expect(getCompatibleBaseUrl(input)).toBe(expected);
    expect(adapter.getApiBaseUrl(input)).toBe(expected);
    const get = jest.fn(async () => ({ data: [{ id: "org/model" }] }));
    const settings = { ...DEFAULT_SETTINGS, compatibleUrl: input };
    await expect(adapter.fetchModels(input, "synthetic", settings, get)).resolves.toEqual(["compatible@org/model"]);
    expect(get).toHaveBeenCalledWith(expected + "/models", { Authorization: "Bearer synthetic" }, "compatible");
  });

  it.each([
    "",
    "  ",
    "user:pass",
    "file:///test",
    "https://user:pass@host.test",
    "https://host.test/v1?key=value",
    "https://host.test/v1#token",
    "https://",
    "http://host.test:99999/v1",
    "https:///v1",
    "https://example.test/a b",
    "https://a.test\\@b.test",
  ])("rejects unsafe or incomplete input %s", async (url) => {
    expect(getCompatibleBaseUrl(url)).toBeUndefined();
    const get = jest.fn();
    await expect(
      adapter.fetchModels(url, "synthetic", { ...DEFAULT_SETTINGS, compatibleUrl: url }, get)
    ).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
    expect(() => adapter.getApiBaseUrl(url)).toThrow("base URL");
  });
});

describe("OpenAI-compatible model selection", () => {
  const url = "https://gateway.example/api/v1";
  const settings = { ...DEFAULT_SETTINGS, compatibleUrl: url };

  it("uses only the settings URL and omits authorization for a keyless server", async () => {
    const get = jest.fn(async () => ({
      data: [
        { id: "z/model" },
        { id: " a/model " },
        { id: "a/model" },
        { id: "b@rev" },
        { id: "" },
        { id: "  " },
        { id: "bad\nid" },
        { id: 2 },
        {},
        null,
        "model",
      ],
    }));
    await expect(adapter.fetchModels("https://note.example", "", settings, get)).resolves.toEqual([
      "compatible@a/model",
      "compatible@b@rev",
      "compatible@z/model",
    ]);
    expect(get).toHaveBeenCalledWith(url + "/models", {}, "compatible");
    expect(adapter.extractModelName("compatible@owner/foo@rev")).toBe("owner/foo@rev");
  });

  it("lists only models that can write text, and keeps entries that don't state their output", async () => {
    const get = jest.fn(async () => ({
      data: [
        { id: "text", architecture: { output_modalities: ["text"] } },
        { id: "mixed", architecture: { output_modalities: ["image", "text"] } },
        { id: "image", architecture: { output_modalities: ["image"] } },
        { id: "embedding", architecture: { output_modalities: ["embeddings"] } },
        { id: "id-only" },
        { id: "null-architecture", architecture: null },
        { id: "no-outputs", architecture: { input_modalities: ["text"] } },
        { id: "empty-outputs", architecture: { output_modalities: [] } },
        { id: "malformed-outputs", architecture: { output_modalities: "image" } },
      ],
    }));
    await expect(adapter.fetchModels(url, "synthetic", settings, get)).resolves.toEqual([
      "compatible@empty-outputs",
      "compatible@id-only",
      "compatible@malformed-outputs",
      "compatible@mixed",
      "compatible@no-outputs",
      "compatible@null-architecture",
      "compatible@text",
    ]);
  });

  it("accepts a pasted model with or without the prefix and avoids catalog calls in manual mode", async () => {
    const get = jest.fn();
    for (const value of ["org/model", " compatible@org/model "]) {
      const manual = { ...settings, compatibleDefaultModel: value };
      expect(getCompatibleModel(manual)).toBe("compatible@org/model");
      await expect(adapter.fetchModels(url, undefined, manual, get)).resolves.toEqual(["compatible@org/model"]);
    }
    expect(get).not.toHaveBeenCalled();
    const incomplete = { ...settings, compatibleDefaultModel: "compatible@" };
    expect(getCompatibleModel(incomplete)).toBeUndefined();
    await expect(adapter.fetchModels(url, "synthetic", incomplete, get)).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it("avoids network requests when a saved manual ID is malformed", async () => {
    const get = jest.fn();
    const corrupted = { ...settings, compatibleDefaultModel: 42 as unknown as string };
    await expect(adapter.fetchModels(url, "synthetic", corrupted, get)).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it("does not discover anything for an unconfigured gateway", async () => {
    const get = jest.fn();
    await expect(adapter.fetchModels(url, "synthetic", DEFAULT_SETTINGS, get)).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it("isolates catalog failures from the other providers", async () => {
    await expect(
      adapter.fetchModels(url, undefined, settings, async () => {
        throw new Error("Offline");
      })
    ).resolves.toEqual([]);
    await expect(adapter.fetchModels(url, undefined, settings, async () => ({ data: "unexpected" }))).resolves.toEqual(
      []
    );
  });
});
