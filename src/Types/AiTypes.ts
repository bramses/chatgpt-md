import type { TFile } from "obsidian";
import type { ChatTarget } from "src/Services/ChatTarget";
import { ChatGPT_MDSettings } from "src/Models/Config";
import { Message } from "src/Models/Message";
import { ToolExecutionResult } from "src/Models/Tool";

export interface TitleWriter {
  writeInferredTitle(file: TFile, title: string): Promise<void>;
}

export interface ToolRequestService {
  getToolsForRequest(settings: ChatGPT_MDSettings): Record<string, unknown> | undefined;
  handleToolCalls(toolCalls: unknown[], modelName?: string): Promise<ToolExecutionResult[]>;
  processToolResults(
    toolCalls: unknown[],
    toolResults: ToolExecutionResult[],
    modelName?: string
  ): Promise<{
    filteredResults: ToolExecutionResult[];
    contextMessages: Array<{ role: "user"; content: string }>;
  }>;
}

export interface IAiApiService {
  callAiAPI(
    messages: Message[],
    options: Record<string, unknown>,
    headingPrefix: string,
    url: string,
    target?: ChatTarget,
    setAtCursor?: boolean,
    apiKey?: string,
    settings?: ChatGPT_MDSettings,
    toolService?: ToolRequestService
  ): Promise<AiResponse>;

  inferTitle(
    target: ChatTarget,
    settings: ChatGPT_MDSettings,
    messages: string[],
    editorService: TitleWriter
  ): Promise<string>;

  fetchAvailableModels(
    url: string,
    apiKey?: string,
    settings?: ChatGPT_MDSettings,
    providerType?: string
  ): Promise<string[]>;
}

export interface AiResponse {
  fullString: string;
  mode: string;
  model?: string;
  wasAborted?: boolean;
  failed?: boolean;
}

export type StreamingResponse = AiResponse & { mode: "streaming" };
