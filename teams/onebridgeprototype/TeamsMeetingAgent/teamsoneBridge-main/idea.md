# Microsoft Onebridge – Teams Quick Prototype Guide

> **Goal:** Get a working Microsoft Teams–integrated Onebridge prototype demo-ready **by tonight**  
> **Audience:** Hackathon / intern demo (POC, not production)  
> **Principle:** Optimize for *speed, clarity, and visible value*, not completeness

---

## 1. Fastest Viable Teams Integration Paths (Ranked)

### 1️⃣ External Companion App (Fastest – 30 min)
- Run Onebridge as a **standalone web app**
- Demo via **screen share** alongside Teams
- ✅ Zero Teams setup
- ❌ Not embedded in Teams UI

**Use if:** Teams integration blocks you

---

### 2️⃣ Teams Personal App (Tab) ✅ *Very Fast*
- Custom Teams app with a **personal tab**
- Hosted web UI rendered **inside Teams**
- Easy to sideload via Developer Portal

**Pros**
- Fastest true “inside Teams” experience
- Minimal permissions
- Easy fallback from meeting apps

**Cons**
- Not shown directly *inside* meeting UI

---

### 3️⃣ Teams Meeting Side Panel (Recommended ✅)
- Custom **meeting app** rendered in the **meeting side panel**
- Added via **Apps → Add to meeting**
- Best realism for Onebridge

**Pros**
- Looks and feels like a real meeting assistant
- Perfect for translation, notes, suggestions

**Cons**
- Slightly more setup than personal tab

---

### 4️⃣ Message Extension / Chat Bot
- Trigger via chat (e.g. `@Onebridge translate`)
- Requires bot setup

❌ Slower, more moving parts

---

### 5️⃣ Real-Time Media Bot (DO NOT ATTEMPT)
- Joins meeting as participant
- Captures live audio via Graph Media APIs

❌ Too complex, risky, not hackathon-safe

---

## 2. ✅ Recommended Approach for Onebridge POC

### ✅ **Teams Meeting Side Panel App**
**Why this works best:**
- Onebridge is a *meeting assistant*
- Side panel = natural home
- Judges instantly understand value
- No bots, no Graph permissions required

### 🔁 Fallback
If meeting scope causes trouble:
- Enable **Personal tab**
- Demo the same UI from Teams left rail
- Explain: “This runs in meetings as well”

---

## 3. Step-by-Step Setup (Meeting Side Panel App)

### A. Prerequisites (10–15 min)

- ✅ Microsoft Teams account
- ✅ Permission to upload custom apps  
  - If blocked → create **Microsoft 365 Developer Sandbox**
- ✅ Hosted HTTPS URL for your UI
  - Options:
    - `ngrok` / Azure Dev Tunnels (local)
    - Azure Static Web App / GitHub Pages

---

### B. Build the Onebridge Web UI (Core POC)

**Minimum UI elements**
- Title: *Microsoft Onebridge*
- Buttons:
  - `Translate`
  - `Suggest Azure Solution`
  - `Generate Meeting Notes`
- Output panel for results

**Keep it simple**
- HTML + JS is enough
- React optional (only if you already have it)

**Backend (optional but recommended)**
- Azure Function / Node / Flask
- Calls:
  - Azure Translator
  - Azure OpenAI (GPT-4 / GPT-4o)

> ⚠️ For demo speed, API keys in backend only (no auth, no SSO)

---

### C. Create Teams App (Developer Portal)

1. Open **Teams → Apps → Developer Portal**
2. **Create New App**
3. Fill basic info:
   - Name: `Onebridge`
   - Short description
   - Developer info (can be minimal)

---

### D. Add App Features (Critical Step)

#### ✅ Add a Tab
- Type: **Configurable Tab**
- Content URL:https:///index.html

- Scopes:
- ✅ Meetings
- ✅ (Optional) Personal (fallback)

#### ✅ Enable Meeting Scope
This makes it a **Meeting Side Panel app**

---

### E. Domains & Permissions

- Add your hosting domain:.ngrok-free.app

- Skip Graph permissions
- Skip SSO
- No bot required

---

### F. Install the App

- Click **Preview in Teams** or **Install**
- OR download app package → **Upload custom app**
- Verify:
- App appears in Teams
- Loads your UI correctly

---

### G. Add to a Meeting (Demo-Ready)

1. Start a Teams meeting
2. Click **Apps**
3. Add **Onebridge**
4. Side panel opens ✅

---

## 4. Simulating Meeting Intelligence (Hackathon Style)

### 🎧 Live Translation (Simulated)
- Text box: “Simulate client speech”
- Paste Spanish / French text
- Click `Translate`
- Show English output

✅ Judges care about *effect*, not mic plumbing

---

### 🧠 Solution Suggestions
- Button: `Analyze Requirement`
- Feed last input to GPT / stubbed response
- Example output:
> “Suggested: Azure Functions + API Management”

---

### 📝 Meeting Notes / Ledger
- Button: `Generate Notes`
- Show:
- Summary bullets
- Action items
- Key numbers / decisions

---

### 🔒 Incognito Mode (Conceptual)
- Toggle switch
- Disables:
- Internet search
- External calls
- Explain verbally:
> “This ensures nothing leaves tenant boundary”

---

## 5. ❌ What NOT to Attempt Tonight

🚫 Real-time audio capture from Teams  
🚫 Graph Communications / Media APIs  
🚫 Full SSO / Entra auth flows  
🚫 Live transcript APIs  
🚫 Multi-user sync (Live Share)  
🚫 Publishing to Teams Store  

---

## 6. 2–3 Hour Execution Plan

### ⏱ Hour 0–0.5
- Finalize demo scope
- Prepare UI skeleton
- Get Azure keys + hosting URL

---

### ⏱ Hour 0.5–1.5
- Build Onebridge UI
- Wire 1–2 core features
- Test in browser

---

### ⏱ Hour 1.5–2.0
- Create Teams app in Developer Portal
- Add meeting tab
- Install app

---

### ⏱ Hour 2.0–2.5
- Test inside Teams meeting
- Fix domain / manifest issues
- Prepare fallback (Personal tab)

---

### ⏱ Hour 2.5–3.0
- Polish demo text
- Prepare scripted inputs
- Rehearse demo flow

---

## 7. Demo Script (What to Say)

1. **Context**
 > “I’m in a Teams meeting with a global client.”

2. **Translation**
 > “Client speaks Spanish – Onebridge translates privately for me.”

3. **Solution Intelligence**
 > “Onebridge suggests an Azure architecture in real time.”

4. **Meeting Notes**
 > “Notes and action items are auto-generated.”

5. **Privacy**
 > “Incognito mode ensures no data leakage.”

6. **Close**
 > “Onebridge turns meetings into intelligent, multilingual workspaces.”

---

## ✅ Key Takeaway for Judges

> **Onebridge is not just AI in Teams.  
> It’s AI that *understands meetings*.**

Good luck — this is a **strong hackathon idea** 🚀