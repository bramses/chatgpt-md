# UI Components

All user interface components and modals. Uses Obsidian's Modal and SuggestModal APIs.

## Tool Calling Modals (v3.0)

### BaseApprovalModal.ts

**Abstract base class for approval modals**

Common functionality for all tool approval flows:

- Two-button layout (Approve/Reject)
- Editable parameters
- Result display and selection
- `getResultSelection()` - Returns selected items from results

### ToolApprovalModal.ts

**Interactive modal for approving tool execution requests**

Shown when AI requests to use a tool. User can:

- Approve execution
- Modify parameters (e.g., search query) before approval
- Reject the request

Extends `BaseApprovalModal`.

### SearchResultsApprovalModal.ts

**Review and filter vault search results**

After vault search executes, user selects which files to share with AI:

- Multi-select checkboxes
- File path display
- Choose what to share back to AI

Extends `BaseApprovalModal<string>`.

### WebSearchApprovalModal.ts

**Review and filter web search results**

After web search executes, user selects which results to share with AI:

- Multi-select checkboxes
- Result preview (title, snippet, URL)
- Choose what to share back to AI

Extends `BaseApprovalModal<WebSearchResult>`.

## Agent Modals

### AgentSuggestModal.ts

**Agent selection modal**

Extends `SuggestModal<AgentItem>`

- Lists agents from configured agent folder (alphabetically sorted)
- Fuzzy search filtering by agent name
- On selection: sets `agent` frontmatter field in the active note via `SettingsService.updateFrontmatterField()`
- Uses `AgentService.getAgentFiles()` to list available agents

### CreateAgentModal.ts

**Agent creation modal with multi-step wizard**

Extends `Modal`

Four wizard steps (`WizardStep` type):

1. **`mode-select`**: Choose between "Manual" (configure everything) or "AI Wizard" (describe idea, AI creates)
2. **`wizard-input`**: Select AI model + describe agent idea in textarea
3. **`wizard-loading`**: Loading spinner while AI generates configuration
4. **`manual-form`**: Form with name, model (with autocomplete), temperature slider, and system prompt textarea

**AI Wizard flow**: Calls `AiProviderService.callAiAPI()` with `AGENT_WIZARD_SYSTEM_PROMPT` as a system message (converted to AI SDK `instructions` by the service) → parses JSON response (`{name, temperature, prompt}`) → pre-fills manual form for review

- Model selection uses inline suggestions (filterable dropdown from available models list)
- `parseWizardResponse()` handles both clean JSON and JSON embedded in markdown code fences
- Falls back to manual form if AI unavailable or no models loaded
- Uses `AgentService.createAgentFile()` to save the new agent

## Model Selection

### AiModelSuggestModel.ts

**Model selection modal** (note: file name is `AiModelSuggestModel.ts`)

Extends Obsidian's `SuggestModal<string>`

Features:

- Shows all available models from configured services
- Supports fuzzy search
- Shows provider-prefixed models returned by adapters (e.g., `openai@gpt-4.1-mini`, `ollama@llama3.2`, `openrouter@openai/gpt-4.1-mini`)
- Updates note frontmatter when model selected

Behavior:

- Opens immediately with cached models
- Fetches fresh models in background
- Refreshes modal if models changed

## Templates

### ChatTemplatesSuggestModal.ts

**Template selection modal**

Extends `SuggestModal<TFile>`

- Lists templates from configured folder
- Creates new note from selected template
- Merges template frontmatter with defaults
- Uses `TemplateService` to load templates

## Settings

### ChatGPT_MDSettingsTab.ts + settingsSchema.ts

**Plugin settings UI**

`ChatGPT_MDSettingsTab.ts` extends `PluginSettingTab` and renders imperatively via `display()` from definitions in `settingsSchema.ts`. Prefer adding/changing settings in the schema rather than hardcoding UI rows in the tab.

- API keys render as `SecretComponent` rows (Obsidian 1.11.4 SecretStorage) with plaintext text-field fallback on older builds; migration retried on each open
- The declarative `getSettingDefinitions()` API (Obsidian 1.13+, native settings search) is a deliberate backlog item until `minAppVersion` reaches 1.13
- Destructive actions confirm via `ConfirmationModal` and refresh with `display()`

Settings organized in sections:

**API Keys**: OpenAI, OpenRouter, Anthropic, Gemini, Z.AI

**Service URLs**: Per-provider base URLs with defaults

**Default Models**: Per-provider default model selection (OpenAI defaults use `openai@...` prefixes; unprefixed IDs still fall back to OpenAI at request time)

**Default Parameters**: Temperature, max_tokens, top_p per provider

**Chat Behavior**: Stream toggle, cursor position, auto title inference

**Tool Calling**: Enable/disable, web search provider, API key, custom provider URL

**Folders**: Chat folder, template folder, agent folder paths

**Formatting**: Date format, heading level, title inference language

**Templates**: Default frontmatter for new chats

## Utility Modals

### FolderCreationModal.ts

**Folder creation prompt**

Asks user to create missing folders when chat/template/agent folder doesn't exist.

- Simple Yes/No modal
- Called by `FileService.ensureFolderExists()`

### ConfirmationModal.ts

**Generic confirmation dialog**

Replaces `window.confirm` (discouraged by Obsidian guidelines). Takes title/body/confirmText and an async `onConfirm`.

### CustomHostApprovalModal.ts

**One-time approval for a host chosen by note frontmatter**

Shown by `HostTrustService` when a note's `url` points somewhere other than the configured provider address. Names the host and providers and states what will be sent. "Don't send" is the primary (CTA) button and "Trust this host" is the warning button; closing the modal declines, and a render failure closes and declines so callers never wait on a broken dialog.

## Styling conventions

- All styling lives in `styles.css` as `chatgpt-md-`-prefixed classes; never assign `element.style.*` in views (`obsidianmd/no-static-styles-assignment` enforces it)
- Hover/disabled states are `:hover`/`:disabled` rules, not imperative toggles
- The wizard spinner is the `chatgpt-md-spinner` class; its `@keyframes chatgpt-md-spin` live in `styles.css` (never inject `<style>` elements — `obsidianmd/no-forbidden-elements`)
- UI strings use sentence case; `ChatGPT MD` and `React` are protected brands in the lint config

## Modal Patterns

### SuggestModal Pattern

```typescript
class MyModal extends SuggestModal<T> {
  getSuggestions(query: string): T[];
  renderSuggestion(item: T, el: HTMLElement): void;
  onChooseSuggestion(item: T, evt: MouseEvent | KeyboardEvent): void;
}
```

### Standard Modal Pattern

```typescript
class MyModal extends Modal {
  onOpen(): void; // Build UI
  onClose(): void; // Cleanup
}
```

## Obsidian API Quick Reference

**Editor**:

- `editor.getCursor()` / `setCursor(pos)`
- `editor.replaceRange(text, from, to)`
- `editor.getValue()` / `getLine(n)`

**Vault**:

- `app.vault.read(file)` / `modify(file, content)`
- `app.vault.create(path, content)`

**Metadata**:

- `app.metadataCache.getFileCache(file)`

**Workspace**:

- `app.workspace.getActiveViewOfType(MarkdownView)`
