import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { createChatWorkspace } from "src/__mocks__/chatWorkspace";
import { ServiceContainer } from "src/core/ServiceContainer";
import { ApiService } from "src/Services/ApiService";
import { fetchAvailableModels, getDefaultApiUrls } from "./CommandUtilities";

const refreshed = jest.fn<(models: string[]) => void>();
jest.unstable_mockModule("src/Views/AiModelSuggestModel", () => ({
  AiModelSuggestModal: class {
    open = jest.fn();
    updateModels = refreshed;
  },
}));
const { ModelSelectHandler } = await import("./ModelSelectHandler");

beforeEach(() => {
  refreshed.mockClear();
  Object.assign(globalThis, { window: { setTimeout, clearTimeout } });
});

afterEach(() => {
  jest.restoreAllMocks();
});

function setup() {
  const notes = createChatWorkspace();
  const services = ServiceContainer.create(notes.app, { addStatusBarItem: () => ({ setText: jest.fn() }) } as never);
  const get = jest
    .spyOn(ApiService.prototype, "makeGetRequest")
    .mockImplementation(async (_url, _headers, provider) =>
      provider === "compatible" ? { data: [{ id: "owner/model" }] } : { data: [], models: [] }
    );
  const handler = new ModelSelectHandler(services);
  const { settingsService, apiAuthService } = services;
  const settings = settingsService.getSettings();
  const fetchPicker = () =>
    fetchAvailableModels(services.aiProviderService(), getDefaultApiUrls(settings), apiAuthService, settingsService);
  const gatewayCalls = () => get.mock.calls.filter(([, , id]) => id === "compatible");
  const open = async () => {
    await handler.execute(notes.editor, notes.view);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { handler, settingsService, fetchPicker, gatewayCalls, get, open };
}

it("does not contact an unconfigured gateway or discover gateway models at startup", async () => {
  const t = setup();
  t.settingsService.updateSettings({ compatibleApiKey: "synthetic-gateway" });
  await t.fetchPicker();
  t.settingsService.updateSettings({ compatibleUrl: "https://gateway.example/v1/" });
  await t.handler.initializeAvailableModels();
  expect(t.gatewayCalls()).toEqual([]);
  expect(await t.fetchPicker()).toContain("compatible@owner/model");
  expect(t.gatewayCalls()).toEqual([
    ["https://gateway.example/v1/models", { Authorization: "Bearer synthetic-gateway" }, "compatible"],
  ]);
});

it("immediately lists a manual ID, even after changing it, without a gateway request", async () => {
  const t = setup();
  t.settingsService.updateSettings({
    compatibleDefaultModel: "vendor/manual",
    compatibleUrl: "https://gateway.example",
  });
  await t.handler.initializeAvailableModels();
  expect(t.handler.getAvailableModels()).toContain("compatible@vendor/manual");
  expect(await t.fetchPicker()).toContain("compatible@vendor/manual");
  t.settingsService.updateSettings({ compatibleDefaultModel: "compatible@vendor/new" });
  expect(t.handler.getAvailableModels()).toContain("compatible@vendor/new");
  expect(t.handler.getAvailableModels()).not.toContain("compatible@vendor/manual");
  t.settingsService.updateSettings({ compatibleUrl: "" });
  expect(t.handler.getAvailableModels()).not.toContain("compatible@vendor/new");
  expect(t.gatewayCalls()).toEqual([]);
});

it("discards a late catalog after a server change and clears old results", async () => {
  const t = setup();
  t.settingsService.updateSettings({ compatibleUrl: "https://first.example" });
  await t.open();
  expect(refreshed).toHaveBeenLastCalledWith(expect.arrayContaining(["compatible@owner/model"]));
  expect(t.handler.getAvailableModels()).toContain("compatible@owner/model");

  const pending = t.open();
  t.settingsService.updateSettings({ compatibleUrl: "https://second.example" });
  await pending;
  expect(refreshed).toHaveBeenCalledTimes(1);
  expect(t.handler.getAvailableModels()).not.toContain("compatible@owner/model");
});

it("keeps a user-requested gateway catalog when a slow startup request finishes", async () => {
  const t = setup();
  t.settingsService.updateSettings({ compatibleUrl: "https://gateway.example" });
  let finish: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  t.get.mockImplementationOnce(async () => {
    await wait;
    return { data: [], models: [] };
  });
  const startup = t.handler.initializeAvailableModels();
  await t.open();
  expect(t.handler.getAvailableModels()).toContain("compatible@owner/model");
  finish();
  await startup;
  expect(t.handler.getAvailableModels()).toContain("compatible@owner/model");
});

it("completes a failed discovery and immediately accepts a typed ID", async () => {
  const t = setup();
  t.settingsService.updateSettings({ compatibleUrl: "https://gateway.example" });
  t.get.mockResolvedValue({ data: [], models: [] });
  await t.open();
  expect(refreshed).toHaveBeenLastCalledWith([]);
  t.settingsService.updateSettings({ compatibleDefaultModel: "manual" });
  await t.open();
  expect(refreshed).toHaveBeenLastCalledWith(["compatible@manual"]);
  expect(t.gatewayCalls()).toHaveLength(1);
});
