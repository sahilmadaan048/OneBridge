# Microsoft Onebridge – Teams Prototype

An AI meeting assistant that renders inside a Microsoft Teams meeting (side panel / chat tab) and turns a conversation into translations, Azure recommendations, notes, emails, cost estimates, and more. See [LLD.md](LLD.md) for the full design and [idea.md](idea.md) for the concept.

## Agents

Pick an action from the dropdown and click **Run**, or type into **Ask Onebridge**:

| Agent | What it does | Backed by |
|-------|--------------|-----------|
| Translate | Client speech → English | Azure Translator |
| Suggest Azure Solution | Concise Azure architecture | Azure OpenAI |
| Generate Notes | Summary + action items | Azure OpenAI |
| Draft Follow-up Email | Ready-to-send recap email | Azure OpenAI |
| Estimate Cost | Ballpark monthly Azure cost | Azure OpenAI |
| Flag Risks | PII / residency / compliance flags | Azure OpenAI |
| Suggest Questions | Smart discovery questions | Azure OpenAI |
| Handle Objection | Confident response + talking point | Azure OpenAI |
| Ask Onebridge | Free-text copilot over the meeting | Azure OpenAI |

- **Shared meeting context** — every agent reasons over the running conversation, not just the last input.
- **Incognito toggle** — forces local stub responses; nothing leaves the tenant boundary.
- **Stub fallback** — if keys are missing or a call fails, a built-in demo response is returned, so the UI never breaks.

## Prerequisites

- [Node.js 20+](https://nodejs.org)
- A Microsoft Teams account with permission to **upload custom apps** (or a [Microsoft 365 Developer sandbox](https://developer.microsoft.com/microsoft-365/dev-program))
- For cloud hosting / live AI: [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) and an Azure subscription
- The repo cloned locally, then `npm install` in the project root

```pwsh
git clone <your-repo-url> onebridgeprototype
cd onebridgeprototype
npm install
```

---

## Project layout

```text
public/    Frontend UI (index.html, config.html, app.js, styles.css, staticwebapp.config.json)
api/       Azure Static Web Apps managed functions (deployed backend)
server/    Local Express server (dev only — same agents/stubs as api/)
manifest/  Teams app manifest + icons
scripts/   package.ps1 (builds onebridge.zip)
```

There are two backends from one codebase. **`api/`** is what runs in the cloud (Azure Static Web Apps). **`server/`** is a convenience for running everything locally.

---

## Option A — Run locally (fastest to try the UI)

Runs the Express server, which serves the UI **and** the `/api` agents on one origin.

```pwsh
# optional: add live AI keys (works in stub mode without them)
Copy-Item server/.env.example server/.env   # then edit server/.env

npm start
```

Open <http://localhost:3978> in a browser. With no keys it runs in stub mode; the UI is fully clickable.

To test it inside Teams, expose it over HTTPS and use the Teams steps below with the tunnel host:

```pwsh
# Microsoft Dev Tunnels
devtunnel login
devtunnel host -p 3978 --allow-anonymous
# or: ngrok http 3978
```

> Dev Tunnels shows a one-time anti-phishing page on first load. Open the tunnel URL in a browser once and click **Continue**, then it renders in Teams.

---

## Option B — Deploy to Azure (recommended, no interstitial)

This is how the prototype is actually hosted: **Azure Static Web Apps** (free tier) serving `public/` with `api/` as managed functions. You get a clean `https://<name>.azurestaticapps.net` URL.

### B1. Create the Static Web App

```pwsh
az login
az group create --name onebridge-rg --location eastus2
az staticwebapp create --name onebridge-swa --resource-group onebridge-rg --location eastus2 --sku Free
```

### B2. Deploy the app

```pwsh
cd api; npm install; cd ..
$token = az staticwebapp secrets list --name onebridge-swa --resource-group onebridge-rg --query "properties.apiKey" -o tsv
$env:SWA_CLI_DEPLOYMENT_TOKEN = $token
npx -y @azure/static-web-apps-cli deploy ./public --api-location ./api --api-language node --api-version 20 --env production
```

Note the deployed host printed at the end, e.g. `calm-forest-0be32b00f.7.azurestaticapps.net`.

### B3. (Optional) Wire up live AI

Without keys the agents return stubs. To enable real translation and reasoning:

```pwsh
# Translator (free F0) and Azure OpenAI + a model
az cognitiveservices account create --name onebridge-translator --resource-group onebridge-rg --kind TextTranslation --sku F0 --location eastus2 --yes
az cognitiveservices account create --name onebridge-aoai --resource-group onebridge-rg --kind OpenAI --sku S0 --location eastus2 --custom-domain onebridge-aoai --yes
az cognitiveservices account deployment create --name onebridge-aoai --resource-group onebridge-rg --deployment-name gpt-4o-mini --model-name gpt-4o-mini --model-version "2024-07-18" --model-format OpenAI --sku-name GlobalStandard --sku-capacity 10

# push the keys into the Static Web App settings (read directly, not printed)
$tk = az cognitiveservices account keys list --name onebridge-translator --resource-group onebridge-rg --query key1 -o tsv
$ok = az cognitiveservices account keys list --name onebridge-aoai --resource-group onebridge-rg --query key1 -o tsv
az staticwebapp appsettings set --name onebridge-swa --setting-names `
  "TRANSLATOR_KEY=$tk" "TRANSLATOR_REGION=eastus2" `
  "AZURE_OPENAI_ENDPOINT=https://onebridge-aoai.openai.azure.com" `
  "AZURE_OPENAI_KEY=$ok" "AZURE_OPENAI_DEPLOYMENT=gpt-4o-mini"
```

Settings apply to the functions automatically — no redeploy needed.

---

## Run it in Teams

These steps work for either hosting option; just use your host (tunnel host for Option A, `*.azurestaticapps.net` for Option B).

### 1. Point the manifest at your host

In [manifest/manifest.json](manifest/manifest.json), replace every `YOUR_HOST` with your host (no `https://`). Ensure the `manifest/` folder has the two icons `color.png` (192×192) and `outline.png` (32×32).

### 2. Build the app package

```pwsh
npm run package   # creates onebridge.zip from manifest/
```

### 3. Sideload into Teams

**Apps → Manage your apps → Upload a custom app** → select `onebridge.zip`.

### 4. Use it in a meeting or chat

- **Chat/meeting tab (most reliable):** open a chat or meeting → the **+** / **Apps** → add **Onebridge** → the tab opens with the full UI.
- **Meeting side panel:** during a call, **Apps** → add **Onebridge**. If it appears blank, fully uninstall the app (Manage your apps → delete), re-upload, and start a fresh meeting — the side panel caches aggressively.

> Re-uploading the package does **not** reconfigure a tab already added to a meeting. Remove and re-add the tab after any manifest/host change.

---

## Redeploying after code changes

```pwsh
$env:SWA_CLI_DEPLOYMENT_TOKEN = (az staticwebapp secrets list --name onebridge-swa --resource-group onebridge-rg --query "properties.apiKey" -o tsv)
npx -y @azure/static-web-apps-cli deploy ./public --api-location ./api --api-language node --api-version 20 --env production
```

## Verification checklist

- [ ] `GET <host>/api/health` returns `{ "status": "ok" }`
- [ ] UI loads over HTTPS
- [ ] Dropdown actions and **Ask** return results (live or stub)
- [ ] Incognito toggle forces stub responses
- [ ] App renders in a Teams chat/meeting tab

## Cleanup

To remove everything and avoid charges:

```pwsh
az group delete --name onebridge-rg --yes --no-wait
```

## Notes

Hackathon proof of concept: no SSO, no Microsoft Graph, no live audio capture. Secrets live only in `server/.env` (local, gitignored) or Static Web App settings (cloud). If you keep the Azure resources, rotate the keys afterward.

