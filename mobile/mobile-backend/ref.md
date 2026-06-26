You’re hitting **two separate issues**:

1. You set `JAVA_HOME` to `jdk-21.0.8...`, but your machine has `jdk-21.0.11...`.
2. In **Git Bash**, you should run `./mvnw` (not `./mvnw.cmd`), because `.cmd` expects Windows-style paths.

Use this exactly in Git Bash:

```bash
# pick the installed JDK
export JAVA_HOME="/c/Program Files/Microsoft/jdk-21.0.11.10-hotspot"
export PATH="$JAVA_HOME/bin:$PATH"
hash -r

# verify
java -version
echo "$JAVA_HOME"

# build (Git Bash wrapper)
./mvnw -DskipTests clean package
```

If you want to use `mvnw.cmd`, run it from **PowerShell/CMD** with Windows path style (`C:\Program Files\...`) for `JAVA_HOME`.


Updated todo list

Got it — I’ll quickly check this repo’s startup instructions so I can give you the exact run command and URL.

Searched for files matching `**/{README.md,readme.md,pom.xml,mvnw,mvnw.cmd,docker-compose.yml}`, 4 results

Searched for files matching `**/application*.{yml,yaml,properties}`, 2 results

Read [](file:///c%3A/hackathon/one-bridge-backend-new/src/main/resources/application.properties)

Read [](file:///c%3A/hackathon/one-bridge-backend-new/pom.xml#1-261), lines 1 to 260

Read [](file:///c%3A/hackathon/one-bridge-backend-new/README.md)

Searched for files matching `DB_URL|REDIS_HOST|VOXORA_PUBLIC_HOST|@Value\("\$\{`, 33 results

Searched for files matching `dotenv|Dotenv|System\.getenv|Environment`, 9 results

Searched for files matching `src/main/java/**/*.java`, 36 results

Read [](file:///c%3A/hackathon/one-bridge-backend-new/.env.example)

Read [](file:///c%3A/hackathon/one-bridge-backend-new/src/main/java/com/example/Voxora/Ai/VoxoraAiApplication.java)

Read [](file:///c%3A/hackathon/one-bridge-backend-new/SETUP_GUIDE.md#300-421), lines 300 to 420

Read [](file:///c%3A/hackathon/one-bridge-backend-new/SETUP_GUIDE.md#120-261), lines 120 to 260



Run it with Maven wrapper in **Git Bash**:

```bash
# from repo root
./mvnw spring-boot:run
```

Before that, make sure `.env` exists and is filled (this app reads env vars at startup), especially:
`DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`.

Quick setup if needed:

```bash
cp .env.example .env
# then edit .env and fill values
```

Then verify the app is up from another terminal:

```bash
curl -X POST "http://localhost:8080/api/voice/incoming" -d "To=+10000000000"
```

If you get XML `<Response>...`, backend is running correctly.