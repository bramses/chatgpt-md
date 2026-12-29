# One OpenAI-compatible gateway

The plugin can connect to a server that implements the OpenAI Chat Completions format. Keep one saved gateway. This covers authenticated LiteLLM deployments in [#217](https://github.com/bramses/chatgpt-md/issues/217) and servers that expect a system role in [#189](https://github.com/bramses/chatgpt-md/issues/189).

## User journeys

1. **Configure a gateway.** In one settings section, enter an API base URL, optionally select an Obsidian secret, and optionally enter a model ID. Never ask for a new vendor-specific plugin or a change to the user's OpenAI settings.
2. **Choose a model.** Select Model lists models from the configured gateway on demand. A typed ID works even if the gateway has no catalog. The note records `compatible@vendor/model`. Switching to another configured provider remains possible in the same picker.
3. **Chat and infer titles.** Stream or buffer replies and infer automatic and standalone titles with the selected model, gateway and credential. Send the original model ID, including any path, and use the system role for instructions.

## Acceptance criteria

- Empty settings make zero requests to the new provider. Configuring a key or URL never selects it implicitly. It has no factory host, sample credential, or automatic fallback to another service.
- A bare host uses `/v1`. A supplied base path is preserved. Pasting a full chat endpoint or a trailing slash never duplicates path segments.
- A missing or malformed gateway, conflicting provider or invalid model stops dispatch. Notes cannot supply a secret reference. A changed destination must pass host approval before prompt access. An unapproved automatic title is skipped.
- Existing credentials, provider IDs, model priorities, keyless local services, note precedence and approval flows remain intact. No new persisted data is required for old settings.
- Verify with deterministic, network-isolated tests and a temporary desktop vault. Use the same browser-safe transport on mobile.
