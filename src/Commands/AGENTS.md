# Commands

Obsidian command handlers extracted from the old `CommandRegistry.ts`. All commands receive dependencies via `ServiceContainer` in their constructors.

## Architecture

Commands follow a handler pattern with interfaces defined in `CommandHandler.ts`:

```typescript
interface CommandHandler {
  getCommand(): CommandMetadata; // { id, name, icon }
}

interface EditorCommandHandler extends CommandHandler {
  execute(editor: Editor): void | Promise<void>;
}

interface EditorViewCommandHandler extends CommandHandler {
  execute(editor: Editor, view: MarkdownView): void | Promise<void>;
}

interface CallbackCommandHandler extends CommandHandler {
  execute(): void | Promise<void>;
}
```

## CommandRegistrar.ts

**Utility for simplifying command registration**

Reduces boilerplate in `main.ts`:

```typescript
const registrar = new CommandRegistrar(plugin);
registrar.registerEditorCommand(chatHandler);
registrar.registerEditorViewCommand(inferTitleHandler);
registrar.registerCallbackCommand(stopStreamingHandler);
```

## Main Handlers

### ChatHandler.ts

**Main chat command** - The primary command users invoke.

Flow:

1. Get messages from editor via EditorService (splits by `<hr class="__chatgpt_plugin">`)
2. Parse frontmatter for model/settings (merge with global settings, including agent resolution)
3. Build system messages from agent body (`_agentSystemMessage`) and `system_commands` frontmatter
4. Get appropriate AI adapter from AiProviderService (based on model prefix)
5. Call AI API with messages + config via Vercel AI SDK (`AiProviderService` converts system/developer messages into the AI SDK `instructions` option)
6. Stream response to editor via StreamingHandler
7. Optional auto title inference after 4+ messages

Before anything is sent, the request URL is checked through `hostTrustService.authorizeRequestUrl(providerIds, url)`, covering both the resolved service and the provider implied by the model prefix. Title inference re-checks without prompting and is skipped when the host is not trusted.

Uses `ServiceContainer` for dependency injection.

`buildSystemMessages()` prepends system messages in order: agent body first, then `system_commands` array entries. API errors are passed to `ErrorService.handleApiError()` with model and URL context so user-facing errors show the exact failing endpoint/model.

### ModelSelectHandler.ts

**Model selection modal**

- Opens AiModelSuggestModal (shows cached models immediately, fetches fresh in background)
- Model fetches use only the addresses configured in settings; a note's frontmatter URLs are never used, because those requests carry every stored API key
- `initializeAvailableModels()` - Fetches models from all configured providers at startup
- `getAvailableModels()` - Returns cached model list for agent creation modal
- Updates note frontmatter when selected

### InferTitleHandler.ts

**Generate title from conversation**

- Calls AI to suggest title based on messages
- Renames note file with inferred title
- Validates title (no special characters)
- Can auto-run after 4+ messages if enabled in settings

### StopStreamingHandler.ts

**Abort in-progress streaming**

- Calls abort controller to stop streaming
- Desktop only (mobile doesn't support Node.js streams)
- Receives AiProviderService reference via `setCurrentAiService()`

## Utility Handlers

### SimpleHandlers.ts

Simple one-liner commands:

- **AddDividerHandler** - Inserts `<hr class="__chatgpt_plugin">` (message separator)
- **AddCommentBlockHandler** - Inserts comment block markers (`%%` ... `%%`)

### RemainingHandlers.ts

Additional commands:

- **ClearChatHandler** - Removes messages, keeps frontmatter
- **NewChatWithHighlightedTextHandler** - Create chat from selection (not currently registered)
- **ChooseChatTemplateHandler** - Create chat from template
- **MoveToNewChatHandler** - Move conversation to new file

### AgentHandlers.ts

**Agent commands** - Two handlers for the agent system:

- **ChooseAgentHandler** (`CallbackCommandHandler`): Opens `AgentSuggestModal` to pick an agent from the agent folder. Sets `agent` field in the current note's frontmatter.
- **CreateAgentHandler** (`CallbackCommandHandler`): Opens `CreateAgentModal` for creating new agents (manual form or AI Wizard). Receives `ModelSelectHandler` to pass available models to the wizard.

Both validate that `agentFolder` is configured and the folder exists before proceeding.

## CommandUtilities.ts

**Shared utilities for command handlers**

- `getAiApiUrls(frontmatter)` - Get service URLs from merged frontmatter
- `getDefaultApiUrls(settings)` - Get default API URLs from settings (used by AI Wizard)
- Status bar helpers

## StatusBarManager

Reusable status bar management:

```typescript
class StatusBarManager {
  setText(text: string): void;
  clear(): void;
}
```

## Adding a New Command

1. Create handler class implementing appropriate interface (EditorCommandHandler, CallbackCommandHandler, etc.)
2. Add `getCommand()` returning `{ id, name, icon }`
3. Add `execute()` method with command logic
4. Inject dependencies via constructor (from ServiceContainer)
5. Register in `main.ts` using CommandRegistrar
