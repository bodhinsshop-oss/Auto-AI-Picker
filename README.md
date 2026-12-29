# Auto AI Picker · Windows beta

Preview which model fits a prompt, or let a compatible app route text requests to the models you enable. Auto AI Picker runs on its own. [AI Hub](https://github.com/bodhinsshop-oss/AI-Hub) has its own built-in Auto mode.

[Download for Windows x64](https://github.com/bodhinsshop-oss/Auto-AI-Picker/releases/download/v0.4.0-beta.1/Auto-AI-Picker-Setup.exe) · [Get both apps](https://github.com/bodhinsshop-oss/AI-Hub/releases/download/v0.4.0-beta.1/AI-Bundle-Setup.exe) · [Try the browser demo](https://ai.bodhin.org/#demo)

![Recommendation in example mode](docs/preview.webp)

## First run

1. Run the Windows x64 installer. This beta is unsigned. Compare the SHA-256 hash with the release's `SHA256SUMS.txt` before opening the file. Mac and Linux are coming later.
2. Start Ollama or LM Studio with a local chat model, then choose **Connections → Refresh**. You can also try the **Examples** catalog without connecting anything.
3. Type a prompt under **Recommend**. The preview runs on this computer. Use the model menu to override the choice. Nothing in this view submits a chat request.
4. For subscription access, install the official Codex CLI or Claude Code CLI and sign in before enabling that connection. For API access, enter a provider key and enable **Allow metered APIs**. Turn off **Local only** to use cloud models.

Choose models individually under each connection. The app supports Ollama, LM Studio, ChatGPT through Codex, Claude Code, and APIs from OpenAI, Anthropic, Google Gemini, xAI and DeepSeek. Catalog access can differ from your plan. Recommendations are estimates based on task type, effort, model characteristics and availability.

## Connect a desktop client

Choose **Auto route → Start routing**. Use the displayed base URL, session key and model `auto` in a client that supports OpenAI-compatible chat completions. A client can also choose a specific enabled model using the exact ID returned by `GET /v1/models`.

The listener binds to `127.0.0.1:47824`. The session key is a bearer token. Give it only to trusted applications on your PC. Restarting routing creates a new key. Stopping, closing the picker or changing permissions ends the session. Requests from web pages are rejected.

The following example uses a key already stored in the current PowerShell session as `$env:PICKER_KEY`. It sends a real request. Use **Local only** for a local model.

```powershell
$headers = @{ Authorization = "Bearer $env:PICKER_KEY" }
$body = @{
  model = 'auto'
  messages = @(@{ role = 'user'; content = 'Give me a name for a hiking club.' })
} | ConvertTo-Json -Depth 4
Invoke-RestMethod -Uri 'http://127.0.0.1:47824/v1/chat/completions' -Method Post -Headers $headers -ContentType 'application/json' -Body $body
```

Text-only requests support streaming or a single response. The last message must be a user message. Limit requests to 128 messages and 128 KB. The picker handles one request at a time, with a three-minute timeout. It does not offer tool execution, images, embeddings or an OpenAI Responses endpoint. Provider-specific generation settings may be ignored.

## Privacy and costs

Automatic routing starts off. Local-only selection starts on. Turning it off lets enabled cloud providers receive the full messages from a connected client. Enabling API use allows metered calls without a spending cap in this app. Configure limits with your provider. Subscriptions have their own usage limits.

Windows protects saved API keys with Electron safeStorage. Connections and preferences live in `%APPDATA%\Auto AI Picker\connections.json`. The picker does not save prompt history. Connected clients and providers have their own data policies. A copied key stays on your clipboard until replaced.

## Development

Use Node.js 24 and npm. Run `npm ci`, then `npm start`. If Electron is missing, run `node node_modules/electron/install.js`. The runtime contains a snapshot of AI Hub’s routing modules and offline model data. It does not require a running copy of AI Hub.

- `npm test` checks selection, permission boundaries and the local HTTP interface.
- `npm run test:ui` uses an isolated profile and a local fixture server. Close any active routing session first.
- `node scripts/smoke.mjs --local` after building also checks a real local Ollama request using llama3.2:1b.
- `npm run dist:win` creates the Windows x64 installer.

[MIT license](LICENSE). See the [routing encoder notice](core/encoder/NOTICE.md) and the notices in the installed resources folder. Third-party software and model services retain their own terms.
