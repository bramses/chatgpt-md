# Implementation plan

Use the existing provider registry, adapter interface, API key service, settings schema, picker and installed OpenAI-compatible SDK. The feature adds one provider ID and one optional configuration. Store the gateway separately from the OpenAI Responses configuration. Users can paste the model ID their server gave them.

## Constitution check

**Before design** — Keep chat, title, model listing and agent configuration on their existing service paths. Verify that only settings can choose a catalog destination. Preserve all vault and tool approval checks. Keep the minimum app version, dependency pins and bundle targets.

**After design** — Keep endpoint parsing and model IDs testable without networking. Use the credential registry for secure references and existing migration safeguards. Avoid saving keys in URLs or note metadata. Preserve the legacy selection rules for every existing provider. No new dependency or configuration migration is necessary.

## Validation

Test model listing, dedicated credentials, an anonymous local gateway, routing, title inference, stream and non-stream wire formats, malformed configuration and declined host consent. Verify the setup flow in disposable Obsidian profiles. Run the repository's npm checks and record platform limitations.

## Repeatable desktop check

Use an empty throwaway vault with the production bundle. Point the gateway at a test server with synthetic responses and a dedicated test secret. Check that startup makes no gateway requests. Open **Select Model**, type during discovery, choose a row and inspect the resulting YAML. Repeat with a server that returns 404 for the catalog and supply the ID manually. Chat, infer a title, then reload the plugin. Verify the raw model ID and endpoint on each request. Clear the gateway and confirm that the same note can no longer send.

On a separate test note, decline an untrusted host. With tools explicitly enabled for a test model, reject a two-file read, then approve only one synthetic file. Confirm that the unselected content never reaches the server. Desktop checks cover Obsidian 1.11.4 and 1.15.1. Jest exercises the mobile fetch path. Physical iOS and Android validation remains a release check.
