# Voxora AI — Backend Setup Guide (From Scratch)

This guide walks you through running the Voxora AI Spring Boot backend **from a completely clean machine**, all the way to making live Twilio voice calls through a public **dev tunnel**. Follow the steps **in order** — do not skip ahead.

---

## Table of Contents

1. [What This Backend Does](#1-what-this-backend-does)
2. [Prerequisites (Install These First)](#2-prerequisites-install-these-first)
3. [Clone / Open the Project](#3-clone--open-the-project)
4. [Provision External Services & Get API Keys](#4-provision-external-services--get-api-keys)
5. [Create Your `.env` File](#5-create-your-env-file)
6. [Set Up the MySQL Database](#6-set-up-the-mysql-database)
7. [Set Up Redis](#7-set-up-redis)
8. [Build the Project](#8-build-the-project)
9. [Run the Backend Locally](#9-run-the-backend-locally)
10. [Set Up the Dev Tunnel (Step-by-Step)](#10-set-up-the-dev-tunnel-step-by-step)
11. [Wire the Tunnel into Twilio](#11-wire-the-tunnel-into-twilio)
12. [Seed the Database (Twilio Number → Organization)](#12-seed-the-database-twilio-number--organization)
13. [Test the Full Flow](#13-test-the-full-flow)
14. [API & WebSocket Reference](#14-api--websocket-reference)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. What This Backend Does

Voxora AI is a multi-tenant **Voice OS**. It receives phone calls via Twilio, streams the live audio over a WebSocket, and runs a real-time AI pipeline:

```
Caller ──▶ Twilio ──▶ (dev tunnel) ──▶ Spring Boot Backend
                                          │
            Deepgram (Speech-to-Text) ────┤
            Groq / Gemini (LLM "brain") ──┤
            ElevenLabs (Text-to-Speech) ──┘
                                          │
            Twilio ◀── streamed audio ◀───┘
```

- **Tech stack:** Java 21, Spring Boot 3.2.4, Spring Web / WebSocket / WebFlux, Spring Data JPA (MySQL), Redis, Twilio SDK.
- **External AI APIs:** Deepgram (STT), Groq + Gemini (LLM), ElevenLabs (TTS).
- **Why a dev tunnel?** Twilio must reach your machine over the public internet via `https://` and `wss://`. Your laptop on `localhost` is not reachable, so we expose it through a secure tunnel.

---

## 2. Prerequisites (Install These First)

Install **all** of the following before continuing. Versions matter.

| Tool | Version | Why | Verify command |
|------|---------|-----|----------------|
| **Java JDK** | **21** (exactly) | Project targets Java 21 | `java -version` |
| **Git** | any recent | Clone the repo (optional) | `git --version` |
| **MySQL** | 8.x | Primary database | `mysql --version` |
| **Redis** | 6+ | Short-term memory / cache | — |
| **A dev tunnel tool** | latest | Expose localhost to Twilio | see [Step 10](#10-set-up-the-dev-tunnel-step-by-step) |
| **Maven** | *not required* | Project ships the Maven Wrapper (`mvnw`) | — |

> **Note:** You do **not** need to install Maven globally — the project includes `mvnw.cmd` (Windows) and `mvnw` (macOS/Linux).

### 2.1 Install Java 21

**Windows (recommended — Microsoft Build of OpenJDK):**

```powershell
winget install Microsoft.OpenJDK.21
```

After installing, **open a new terminal** and confirm:

```powershell
java -version
# Should print: openjdk version "21.x.x"
```

If you have multiple JDKs, make sure `JAVA_HOME` points at JDK 21:

```powershell
# Check current value
echo $env:JAVA_HOME

# Set it for the current session (adjust the path to your JDK 21 install)
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21.x.x-hotspot"
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
```

---

## 3. Clone / Open the Project

If you already have the folder, skip the clone and just open it.

```powershell
# (Optional) clone
git clone <your-repo-url> backend-abhijit
cd backend-abhijit
```

Confirm you are in the right place — you should see `pom.xml` and `mvnw.cmd`:

```powershell
Get-ChildItem
```

---

## 4. Provision External Services & Get API Keys

You need accounts and keys from the following. Open each, sign up, and copy the credentials — you'll paste them into `.env` in the next step.

| Service | What you need | Where to get it |
|---------|---------------|-----------------|
| **Twilio** | Account SID, Auth Token, a purchased phone number with voice | <https://console.twilio.com> |
| **Deepgram** | API key | <https://console.deepgram.com> |
| **Groq** | API key | <https://console.groq.com/keys> |
| **Google Gemini** | API key (kept for reference/fallback) | <https://aistudio.google.com/app/apikey> |
| **ElevenLabs** | API key + a Voice ID | <https://elevenlabs.io> |
| **Razorpay** | Key ID + Key Secret (payments — can be test keys) | <https://dashboard.razorpay.com> |
| **MySQL** | host/db/user/password | local install or a cloud DB |
| **Redis** | host/port/password | local install or a cloud Redis (e.g. Redis Cloud) |

> **Tip:** For a hackathon, Razorpay and Gemini can use placeholder/test values; the core voice loop needs **Twilio + Deepgram + Groq + ElevenLabs + MySQL + Redis**.

---

## 5. Create Your `.env` File

The app loads a `.env` file at startup (via `dotenv-java`) and injects every entry as a system property. A template already exists at `.env.example`.

1. Copy the template:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Open `.env` and fill in every value:

   ```dotenv
   # --- Server / Public Host ---
   PORT=8080
   # IMPORTANT: set this to your dev tunnel host (NO scheme, NO trailing slash)
   # Locally before tunneling you can leave it as localhost:8080.
   # After Step 10 you will replace this with your tunnel host, e.g.:
   #   VOXORA_PUBLIC_HOST=abc123-8080.usw2.devtunnels.ms
   VOXORA_PUBLIC_HOST=localhost:8080

   # --- MySQL Database ---
   DB_URL=jdbc:mysql://localhost:3306/voxora
   DB_USERNAME=root
   DB_PASSWORD=your_mysql_password

   # --- Redis Cache ---
   REDIS_HOST=your_redis_host
   REDIS_PORT=6379
   REDIS_PASSWORD=your_redis_password

   # --- Deepgram (Speech-to-Text) ---
   DEEPGRAM_API_KEY=your_deepgram_key

   # --- Google Gemini ---
   GEMINI_API_KEY=your_gemini_key

   # --- Groq (LLM) ---
   GROQ_API_KEY=your_groq_key

   # --- ElevenLabs (Text-to-Speech) ---
   ELEVENLABS_API_KEY=your_elevenlabs_key
   ELEVENLABS_VOICE_ID=your_voice_id

   # --- Razorpay (Payments) ---
   RAZORPAY_KEY_ID=your_razorpay_key_id
   RAZORPAY_KEY_SECRET=your_razorpay_key_secret

   # --- Twilio (WhatsApp & Phone) ---
   TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_AUTH_TOKEN=your_twilio_auth_token
   ```

> ⚠️ **Security:** Never commit `.env`. Make sure it is listed in `.gitignore`. The `.env.example` file (with empty values) is the only one that should be committed.

### Key rules for `VOXORA_PUBLIC_HOST`

- **No** `https://` or `wss://` prefix — just the host.
- **No** trailing slash.
- This value is used to build the `wss://<host>/api/voice/stream` URL that Twilio connects to. If it's wrong, calls will fail silently.

---

## 6. Set Up the MySQL Database

The app uses `spring.jpa.hibernate.ddl-auto=update`, so **tables are created automatically** on first run. You only need to create the empty database.

1. Log into MySQL:

   ```powershell
   mysql -u root -p
   ```

2. Create the database (must match the DB name in `DB_URL`):

   ```sql
   CREATE DATABASE voxora CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   SHOW DATABASES;
   EXIT;
   ```

That's it — Hibernate will generate the `organization`, `twilio_number`, `ai_config`, and `call_log` tables when the app boots.

---

## 7. Set Up Redis

Redis is used for short-term conversational memory. **Note:** `application.properties` has `spring.data.redis.ssl.enabled=true`, so your Redis must support TLS (most cloud Redis providers do; a plain local Redis does not).

**Easiest path — Redis Cloud (free tier, TLS enabled):**

1. Create a free database at <https://redis.com/try-free/>.
2. Copy the **host**, **port**, and **password** into `.env` (`REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`).

**Local Redis (advanced):** if you run Redis locally without TLS, set `spring.data.redis.ssl.enabled=false` in `src/main/resources/application.properties`.

---

## 8. Build the Project

From the project root (where `mvnw.cmd` lives):

```powershell
.\mvnw.cmd -DskipTests clean package
```

- The first run downloads all dependencies — this can take a few minutes.
- A successful build ends with `BUILD SUCCESS` and produces a JAR under `target/`.

To run the tests instead:

```powershell
.\mvnw.cmd test
```

---

## 9. Run the Backend Locally

```powershell
.\mvnw.cmd spring-boot:run
```

You should see Spring Boot start and bind to **port 8080**. Verify it's alive in another terminal:

```powershell
# Should return the TwiML "Number not recognized" response (expected until you seed the DB)
curl.exe -X POST "http://localhost:8080/api/voice/incoming" -d "To=+10000000000"
```

If you get an XML `<Response>` back, the server is running correctly. Leave this terminal running.

---

## 10. Set Up the Dev Tunnel (Step-by-Step)

Twilio cannot reach `localhost`. A dev tunnel publishes your local port 8080 to a public `https://` + `wss://` URL. Pick **one** option below.

### Option A — VS Code / Microsoft Dev Tunnels (recommended)

This is built into VS Code and the `.devtunnels.ms` domain works great with Twilio.

**Using the `devtunnel` CLI:**

1. Install the CLI:

   ```powershell
   winget install Microsoft.DevTunnels
   ```

2. Log in (one-time):

   ```powershell
   devtunnel user login
   ```

3. **Make sure the backend is already running on port 8080** (Step 9), then host the tunnel:

   ```powershell
   devtunnel host -p 8080 --allow-anonymous
   ```

   > `--allow-anonymous` is **required** so Twilio (which sends no auth headers) can reach your endpoint.

4. The CLI prints a public URL, for example:

   ```
   https://abc123-8080.usw2.devtunnels.ms
   ```

   Your **tunnel host** is everything after `https://` → `abc123-8080.usw2.devtunnels.ms`.

**Using the VS Code UI instead of the CLI:**

1. Open the **Ports** panel (Terminal → Ports, or `Ctrl+Shift+P` → "Ports: Focus on Ports View").
2. Click **Forward a Port**, enter **8080**.
3. Right-click the new port → **Port Visibility → Public** (critical — Twilio needs anonymous access).
4. Copy the generated `https://...devtunnels.ms` forwarded address.

### Option B — ngrok

1. Install: `winget install ngrok.ngrok`
2. Add your authtoken (one-time, from the ngrok dashboard):

   ```powershell
   ngrok config add-authtoken <your-token>
   ```

3. Start the tunnel (backend must be running first):

   ```powershell
   ngrok http 8080
   ```

4. Copy the `Forwarding` host, e.g. `https://abc123.ngrok-free.app` → host is `abc123.ngrok-free.app`.

### 10.1 Update `VOXORA_PUBLIC_HOST` (DO NOT SKIP)

Take the host from your tunnel (no scheme, no slash) and update `.env`:

```dotenv
VOXORA_PUBLIC_HOST=abc123-8080.usw2.devtunnels.ms
```

Then **restart the backend** so it picks up the new value:

```powershell
# Stop the running app with Ctrl+C in its terminal, then:
.\mvnw.cmd spring-boot:run
```

> **Order matters:** 1) start backend → 2) start tunnel → 3) put tunnel host in `.env` → 4) restart backend. The tunnel host changes each time you restart it (unless you have a reserved/named tunnel), so repeat steps 3–4 whenever the URL changes.

---

## 11. Wire the Tunnel into Twilio

Now tell Twilio to send incoming calls to your tunnel.

1. Go to **Twilio Console → Phone Numbers → Manage → Active numbers** and click your number.
2. Under **Voice Configuration → A call comes in**, set:
   - **Webhook:** `https://<your-tunnel-host>/api/voice/incoming`
   - **HTTP method:** `POST`
   - Example: `https://abc123-8080.usw2.devtunnels.ms/api/voice/incoming`
3. Click **Save configuration**.

When someone calls your Twilio number, Twilio POSTs to `/api/voice/incoming`, the backend replies with TwiML that opens a media stream to `wss://<your-tunnel-host>/api/voice/stream`, and the AI pipeline kicks in.

---

## 12. Seed the Database (Twilio Number → Organization)

The webhook only streams audio if the **called number exists in the database** and is linked to an Organization. Otherwise it returns *"Number not recognized."*

Insert a matching row. The `To` value Twilio sends is the **E.164** number (e.g. `+14322803065`) — it must match exactly.

```sql
USE voxora;

-- 1. Create an organization
INSERT INTO organization (name) VALUES ('Demo Org');

-- 2. Link your purchased Twilio number to that organization
--    (use the organization id created above)
INSERT INTO twilio_number (phone_number, organization_id)
VALUES ('+14322803065', 1);
```

> Check the actual column names against the generated tables if your entity fields differ:
> `DESCRIBE organization;` and `DESCRIBE twilio_number;`

---

## 13. Test the Full Flow

### 13.1 Inbound call

Call your Twilio number from any phone. You should hear the AI respond. Watch the backend logs — they are tagged with the Twilio Call SID for tracing.

### 13.2 Outbound / "Setu" calls (optional)

The controller exposes helper endpoints to start outbound calls (note the phone numbers and caller ID are currently **hardcoded** in `TwilioWebhookController.java`):

```powershell
# Single outbound test call
curl.exe "https://<your-tunnel-host>/api/voice/start-outbound"

# Dual-speaker "Setu" call via browser-friendly GET
curl.exe "https://<your-tunnel-host>/api/voice/setu/start-browser?speakerA=+91XXXXXXXXXX&speakerB=+91XXXXXXXXXX"
```

```powershell
# Dual-speaker "Setu" call via JSON POST
curl.exe -X POST "https://<your-tunnel-host>/api/voice/setu/start" `
  -H "Content-Type: application/json" `
  -d '{ "speakerA_Phone": "+91XXXXXXXXXX", "speakerB_Phone": "+91XXXXXXXXXX" }'
```

### 13.3 Dashboard WebSocket (HITL)

Connect a WebSocket client to:

```
wss://<your-tunnel-host>/ws/dashboard
```

to receive real-time transcripts and escalation events.

---

## 14. API & WebSocket Reference

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/voice/incoming` | Twilio webhook; returns TwiML that opens the media stream. Body: form param `To`. |
| `GET`  | `/api/voice/start-outbound` | Starts a single hardcoded outbound test call. |
| `POST` | `/api/voice/setu/start` | Starts dual-speaker calls. JSON body: `speakerA_Phone`, `speakerB_Phone`. |
| `GET`  | `/api/voice/setu/start-browser` | Same as above via query params `speakerA`, `speakerB`. |
| `WS`   | `/api/voice/stream` | Twilio media stream (mu-law base64 audio in/out). |
| `WS`   | `/api/voice/stream/{speakerId}` | Per-speaker media stream (A/B) for Setu mode. |
| `WS`   | `/ws/dashboard` | Real-time dashboard / HITL transcripts & alerts. |

---

## 15. Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `java -version` shows 17 or other | Wrong JDK active | Install JDK 21, set `JAVA_HOME` to it ([Step 2.1](#21-install-java-21)). |
| Build fails downloading deps | No internet / proxy | Check connectivity; retry `.\mvnw.cmd clean package`. |
| App fails on startup with DB error | MySQL down / wrong `DB_URL` / DB not created | Start MySQL, create the `voxora` database ([Step 6](#6-set-up-the-mysql-database)). |
| App fails with Redis/SSL error | Redis not TLS-capable or wrong creds | Use a TLS Redis, or set `spring.data.redis.ssl.enabled=false`. |
| Call says *"Number not recognized"* | Called number not seeded in DB | Insert matching `twilio_number` row ([Step 12](#12-seed-the-database-twilio-number--organization)). |
| Call connects then drops / silence | `VOXORA_PUBLIC_HOST` wrong or tunnel not Public | Set host with no scheme/slash; make the tunnel **anonymous/public**; restart backend. |
| Twilio webhook returns 502/404 | Backend not running or tunnel pointing at wrong port | Ensure backend is on 8080 and tunnel forwards 8080. |
| Tunnel URL keeps changing | Ephemeral tunnel | Use a **named/reserved** dev tunnel, or re-update `.env` + Twilio + restart each time. |
| `.env` values ignored | `.env` not in project root or app not restarted | Place `.env` next to `pom.xml`; restart the app. |

---

### Quick Recap — The Correct Order Every Time

1. Start **MySQL** and **Redis**.
2. Ensure `.env` is filled in.
3. **Run the backend** → `.\mvnw.cmd spring-boot:run` (port 8080).
4. **Start the dev tunnel** → `devtunnel host -p 8080 --allow-anonymous`.
5. Put the **tunnel host** into `VOXORA_PUBLIC_HOST` in `.env`.
6. **Restart the backend** so it picks up the new host.
7. Set the Twilio number's voice webhook to `https://<tunnel-host>/api/voice/incoming`.
8. Seed the DB with your Twilio number.
9. **Call the number** and watch the logs. 🎉
