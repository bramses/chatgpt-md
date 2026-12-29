# ChatGPT MD

**Your AI writing companion, living inside Obsidian.**

Chat with AI directly in your notes. Reference your other notes with `[[wiki links]]`. Keep everything in your vault—where it belongs.

![Chatting with links about vacation plans](images/chat-with-link.gif)

---

## ✨ What's New

**Official Obsidian Guidelines (v3.3)** — Cleaner theming, sentence-case UI, honest compatibility requirements, and a bundle that plays by Obsidian's official rules.

**Provider Reliability (v3.2)** — Updated provider integrations, safer tool calling, and more reliable model selection and streaming across cloud and local providers.

**Agents (v3.1)** — Create AI personas like a writing coach, code reviewer, or brainstorming partner. Apply them to any note instantly.

**Tool Calling (v3.0)** — Let AI search your vault, read your notes, and browse the web. You approve everything. Your data, your control.

---

## 🚀 Get Started in 30 Seconds

> **Requirements:** Obsidian **1.11.4 or newer** (needed for secure key storage) and an API key from any supported provider — or a free, private local setup via Ollama/LM Studio.

1. **Install** — Settings → Community Plugins → Browse → Search "ChatGPT MD"
2. **Add API key** — Settings → ChatGPT MD → Paste your key (OpenAI, Anthropic, or OpenRouter)
3. **Chat** — Press `Cmd+P` → Type "ChatGPT MD: Chat"

**That's it.** You're now chatting with AI in your notes.

💡 *Set a hotkey and thank me later:* Settings → Hotkeys → Search "ChatGPT MD: Chat" → Press `Cmd+J`

---

## 💰 Free & Private AI

Don't want API costs? Don't want your notes leaving your computer?

**Ollama** and **LM Studio** run AI locally on your machine. Completely free. Completely private.

### Ollama (Recommended)

```bash
# Install from ollama.ai, then:
ollama pull llama3.2    # Download a model
ollama list               # See what you have
```

In your note:
```yaml
---
model: ollama@llama3.2
---
```

### LM Studio

1. Download from [lmstudio.ai](https://lmstudio.ai)
2. Load a model in the app
3. Start the Local Server
4. Use `model: lmstudio@your-model`

---

## 🎯 What You Can Do

### Chat About Anything

Write a question, get an answer. Simple.

```markdown
user:: What makes a good daily note?

assistant:: Great daily notes are:
- **Specific** — "Had coffee with Sarah" not "Met a friend"
- **Actionable** — Include next steps or open questions
- **Connected** — Link to related ideas and people
```

### Reference Your Other Notes

This is where it gets magical. Use `[[wiki links]]` and AI reads those notes too:

```markdown
user:: Based on my [[Meeting Notes]] and [[Project Ideas]],
what should I focus on this week?
```

AI reads your linked notes and gives you a contextual answer. No more copy-pasting context.

### Create AI Agents

Make AI personas for different tasks:

```markdown
# agents/WritingCoach.md
---
model: openai@gpt-4.1-mini
temperature: 0.8
---
You are a supportive writing coach. Help the user:
- Clarify their ideas with questions
- Suggest improvements without being harsh
- Celebrate their progress
```

Apply with "Choose Agent" command. Switch between agents instantly.

### Let AI Search Your Vault

Enable in Settings → Tool Calling. Then:

```markdown
user:: What have I written about machine learning?
```

AI: "I'd like to search your vault."
You: Approve ✓
AI: "Found 5 notes. Here's what you've written..."
You: Select what to share ✓

**You're always in control.** AI only sees what you approve.

### Search public web sources with Parallel

In Settings → ChatGPT MD → Tool Calling, enable tools and choose **Parallel (keyless)**
under **Alternative search provider**. No search API key is required; rate limits apply.
Brave remains the default. Parallel uses the Unified MCP server at `https://mcp.parallel.ai/mcp`;
see [Parallel MCP setup](https://docs.parallel.ai/integrations/mcp/quickstart).

Ask in a chat note: “Search the public Obsidian documentation for community plugin
installation instructions and cite the sources.” Use a chat provider that supports tools.
Review or edit the public search query before approving execution. Parallel receives only
that approved query and a fixed search objective. Existing Brave/custom credentials are not
sent to Parallel. Select the returned sources to share their titles, original URLs, and
excerpts with your chat provider; ask it to cite those URLs in its answer. Declining execution
sends no search request, and unselected results stay out of the continuation context.
An unavailable search shows a warning and supplies no results.

### Search the web with Keenable

In Settings → ChatGPT MD → Tool Calling, enable tools and choose **Keenable** under
**Alternative search provider**. Brave remains the default. Keenable works without a key, subject to
[rate limits](https://docs.keenable.ai/guides/keyless-access). For keyed access, select a separate
credential under **Keenable API key (optional)**.

Review or edit the query before approving it. Keenable receives the approved query, result count,
plugin identifier and optional Keenable key. Your Brave or custom search key stays separate.
Choose which titles, URLs and reviewed excerpts to share with your chat provider.

---

## 🔌 AI Providers

| Provider | Why Use It | Cost |
|----------|-----------|------|
| **OpenAI** | Reliable, GPT-4 | Pay per use |
| **[OpenAI-compatible](#connect-an-openai-compatible-server)** | One custom server or gateway using Chat Completions | Depends on your server |
| **Atlas Cloud** | OpenAI-compatible access to multiple text models | Pay per use |
| **Anthropic** | Claude, great for long docs | Pay per use |
| **Gemini** | Google's models | Pay per use |
| **OpenRouter** | Access to ALL models | Pay per use |
| **Z.AI** | GLM models | Pay per use |
| **Ollama** | Local, private | **Free** |
| **LM Studio** | Local, private | **Free** |

**Model prefix examples:**
- OpenAI: `openai@gpt-4.1-mini` (unprefixed OpenAI model IDs also work)
- OpenAI-compatible gateway: `compatible@vendor/model`
- Atlas Cloud: `atlascloud@deepseek-ai/deepseek-v4-pro`
- Anthropic: `anthropic@claude-sonnet-4-20250514`
- Gemini: `gemini@gemini-2.5-flash-lite`
- OpenRouter: `openrouter@openai/gpt-4.1-mini`
- Local: `ollama@llama3.2` or `lmstudio@model-name`

OpenAI search-preview models such as `openai@gpt-4o-mini-search-preview` are supported through OpenAI's chat-completions endpoint.

For Atlas Cloud, add a key from the [Atlas Cloud console](https://www.atlascloud.ai/) under Settings → ChatGPT MD → API Keys. Choose a model with **Select Model** or use `atlascloud@model-id` in the note. Adding the key or setting a URL alone does not select Atlas Cloud.

### Connect an OpenAI-compatible server

Open **Settings → ChatGPT MD → Provider Settings → OpenAI-compatible**. You can keep your existing OpenAI settings.

1. Paste the **Base URL** from your server, such as `https://gateway.example/v1`. The settings show the exact chat endpoint after you leave the field.
2. Select the server's **API key** if it needs one. Leave this empty for a keyless server. Use HTTPS for remote servers and keep credentials out of the URL and note.
3. Leave **Model ID** blank to list models when you run **Select Model**. If your server has no model list, enter its exact ID, such as `vendor/model`. This skips discovery.
4. In a note, run **ChatGPT MD: Select Model**, search for `compatible@` and choose a model. Write a message and run **ChatGPT MD: Chat**. The picker saves the model in the note. You can also set it yourself.

```yaml
---
model: compatible@vendor/model
---
```

A host alone uses `/v1`. Custom paths such as `/proxy/v1` are preserved. You can also paste the full `/chat/completions` URL. The server must support Chat Completions and, for discovery, `GET /models` under the same base. For a server without streaming, add `stream: false` to the note.

**One gateway is saved at a time.** Changing it affects existing `compatible@` notes and their titles. Review the selected key and any explicit `url` in the note or agent before sending. Clear **Base URL** to disable the gateway. This provider makes no startup requests and never borrows your OpenAI key.

#### Example: MartLLM

[MartLLM](https://martllm.com) serves chat models from many makers behind one key, over Chat Completions.

1. Create an account at https://martllm.com/signup and a key under **Dashboard → Keys**. Keys start with `mart_`.
2. Save the key as an Obsidian credential and select it as the **API key** under **Provider Settings → OpenAI-compatible**.
3. Set **Base URL** to `https://api.martllm.com/v1`.
4. Leave **Model ID** blank to pick from MartLLM's model list in **Select Model**, or enter `compatible@deepseek/deepseek-v4-pro` to skip discovery. The list is also public at `https://api.martllm.com/v1/models`.

```yaml
---
model: compatible@deepseek/deepseek-v4-pro
---
```

**Which service receives your prompt.** MartLLM is a marketplace: a request for one model goes to one of the third-party providers that serve it. If that provider fails before it starts answering, MartLLM sends the request to another provider of the same model. New keys have **Verified providers only** turned on, which keeps text requests on verified providers. The provider that serves a request receives what you sent under its own terms. The providers, and which are verified, are listed at https://martllm.com/providers. Replies carry an extra `usage.cost_usd` field with what the request cost; ChatGPT MD ignores it.

---

## ⚙️ Commands

| Command | What It Does |
|---------|--------------|
| **Chat** | The main event. Send message, get AI response |
| **Select Model** | Switch between models/providers |
| **Choose Agent** | Apply an AI persona to current note |
| **Create Agent** | Make a new agent (manual or AI-generated) |
| **Infer Title** | Auto-generate title from conversation |
| **Clear Chat** | Start fresh, keep settings |
| **Stop Streaming** | Cancel a long response |

If you change notes in the same tab before Chat or Infer Title sends a request, the command stops. Once Chat has sent the request, the reply stays with the original note. If you close that tab or open another note in it, the rest of the reply goes to the end of the original note, even with **Generate at cursor** enabled. You can work in a separate pane to keep the original insertion point.

---

## ⚙️ Settings

### In Your Notes (Frontmatter)

```yaml
---
model: openai@gpt-4.1-mini # Which AI to use
temperature: 0.7         # Creativity (0-2)
max_tokens: 4096         # Response length
system_commands:        # Give AI a role
  - You are a helpful assistant
agent: WritingCoach      # Apply an agent by name
---
```

### Global Defaults (Settings → ChatGPT MD)

- **API Keys** — One secure Obsidian credential per cloud provider (with legacy text fields on older Obsidian versions)
- **Default Model** — Which AI to use by default
- **Folders** — Where to save chats, templates, agents
- **Stream Mode** — See responses appear word by word

**Priority:** Note settings beat Agent settings beat Global settings beat default chat frontmatter/provider defaults

---

## ❓ Common Questions

**Q: How do I actually use this?**

A: Open any note. Write something. Press `Cmd+P`, type "chat", hit Enter. Watch AI respond in your note.

**Q: Can I use my existing notes?**

A: Yes! Just add a frontmatter block at the top with your settings, then use `[[wiki links]]` to reference other notes.

**Q: Which local model should I use?**

A: `llama3.2` is great for general use. `deepseek-r1:7b` for reasoning. Try a few and see what works for you.

**Q: Is my data private?**

A: With cloud providers such as OpenAI, Atlas Cloud, or Anthropic, your messages go to that provider. With Ollama/LM Studio, everything stays on your computer. Your choice.

**Q: What's an "agent"?**

A: A reusable AI persona. Like having different experts on call—writing coach for drafts, code reviewer for programming, researcher for learning.

---

## 🔒 Privacy

**With cloud providers (OpenAI, Anthropic, etc.):**
- Your messages are sent to their servers
- They may use messages to improve services (check their policies)

**With local AI (Ollama, LM Studio):**
- Everything stays on your computer
- No internet required
- Completely private

**Credentials:**
- When both Obsidian SecretStorage and its native secret control are available, provider and web-search keys are stored as vault-local Obsidian credentials; plugin data contains only opaque references.
- Existing plaintext keys migrate automatically on plugin load. Failed migrations retain a usable plaintext key and retry on the next load or settings-tab opening.
- If a valid secure credential and plaintext copy coexist, settings explains the risk and offers an explicit **Delete insecure copy** action. The copy is retained if saving fails.
- Replacing or clearing a selection removes only this plugin's reference. Old credentials remain available for management in Obsidian.
- Older or partially capable Obsidian versions keep the legacy plaintext controls and behavior. After migrating and then downgrading, re-enter keys because secure references are never sent as credentials.

**Always:**
- Chat and title requests use credentials from plugin settings. A note or agent cannot override a key or secret reference. Automatic titles are skipped if their provider does not have approval for the destination.
- Your configured gateway can forward requests to another service. Check the gateway’s routing and data policy before sharing notes.
- Chat messages and automatically expanded `[[linked notes]]` are sent to the selected provider
- AI tools require approval before execution, and vault/web search results must be selected before sharing
- Custom web-search endpoints receive your query and any configured bearer credential
- Selecting Keenable sends the approved search query to Keenable, plus your optional Keenable API key when configured
- A note's frontmatter `url` can point requests elsewhere, but a host other than your configured provider address asks for a one-time approval before anything (API key, note text, linked notes) is sent. Review or revoke approvals under **Settings → ChatGPT MD → Trusted Custom Hosts**
- Selecting Parallel sends the approved public search query to Parallel; selected source URLs and excerpts go to your chat provider
- No tracking from this plugin

See [`SECURITY.md`](SECURITY.md) for vulnerability reporting and the full data model.

---

## 🛠️ For Developers

```bash
git clone https://github.com/bramses/chatgpt-md.git
cd chatgpt-md
npm install
npm run dev
```

**Project structure:**
```
src/
├── Commands/     # User actions
├── Services/     # AI providers, adapters, tools
├── Views/        # UI, modals
├── Utilities/    # Pure functions (tested)
└── core/         # Dependency injection
```

Contributions welcome! Fork → Branch → PR.

---

## 🧪 Beta Testing

Want the latest features? Use [BRAT](https://github.com/TfTHacker/obsidian42-brat):

1. Install BRAT plugin
2. Add `bramses/chatgpt-md` as beta plugin
3. Select "latest version"

*Test beta versions in a separate vault.*

---

## 👋 About

**Bram Adams** made this. He writes at [bramadams.dev](https://bramadams.dev) and builds [Your Commonbase](https://bramses.notion.site/Your-Commonbase-ALPHA-10b034182ddd8038b9ffe11cc2833713).

**Deniz Okcu** keeps it running. Say hi on [Bluesky](https://bsky.app/profile/denizokcu.bsky.social).

---

**Happy note-taking! 📝**
