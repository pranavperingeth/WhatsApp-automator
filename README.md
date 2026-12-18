<div align="center">
  <img src="logo.png" alt="CP HUB Logo" width="250" style="border-radius: 10px; margin-bottom: 20px;"/>
  <h1>🏆 CP HUB Contest Automator 🤖</h1>
  <p>The official automated WhatsApp notification system for <b>CP HUB</b>. An intelligent, state-aware bot that fetches upcoming programming contests from <b>Codeforces</b> and <b>LeetCode</b> and delivers timely alerts to the WhatsApp group.</p>

  ![Google Cloud](https://img.shields.io/badge/Google%20Cloud-%234285F4.svg?style=for-the-badge&logo=google-cloud&logoColor=white)
  ![Docker](https://img.shields.io/badge/docker-%230db7ed.svg?style=for-the-badge&logo=docker&logoColor=white)
  ![n8n](https://img.shields.io/badge/n8n-%23FF6C37.svg?style=for-the-badge&logo=n8n&logoColor=white)
  ![WhatsApp](https://img.shields.io/badge/WhatsApp-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)
  ![JavaScript](https://img.shields.io/badge/javascript-%23323330.svg?style=for-the-badge&logo=javascript&logoColor=%23F7DF1E)
  ![Codeforces](https://img.shields.io/badge/Codeforces-445f9d?style=for-the-badge&logo=Codeforces&logoColor=white)
  ![LeetCode](https://img.shields.io/badge/LeetCode-000000?style=for-the-badge&logo=LeetCode&logoColor=#d16c06)
</div>

---

## 📁 Repository Structure

```
WhatsApp-automator/
├── docker-compose.yml              # n8n + Evolution API + Postgres 15 + Redis 7
├── .env.example                    # Template for secrets — copy to .env and fill in values
├── .gitattributes                  # Forces LF line endings for *.sh and *.yml in git
├── init-db.sh                      # Creates the n8n Postgres database on first startup
├── package.json                    # Scripts: npm run build / npm test
├── src/
│   ├── format_message.js           # Source of truth for n8n Format Message node
│   └── commit_state.js             # Source of truth for n8n Commit State node
├── scripts/
│   └── build-workflow.js           # Syncs src/*.js into workflow.json (--check verifies)
├── tests/
│   ├── harness.js                  # n8n Code-node simulator with mocked Date/APIs
│   └── antispam.test.js            # 14-case anti-spam & scheduling simulation suite
├── workflow.json                   # Built n8n workflow (JavaScript) — import this
├── get_groups.py                   # Helper: lists WhatsApp group JIDs from Evolution API
├── wake_listener.py                # macOS wake daemon (PyObjC / launchd, local only)
├── wake_listener_windows.ps1       # Windows wake listener setup (Task Scheduler, local only)
├── wake_trigger.ps1                # Called by Task Scheduler on each wake event (local only)
├── start_docker_and_containers.ps1 # Waits for Docker Desktop, then starts containers (local only)
├── GCP_DEPLOY.md                   # 24/7 Google Cloud Compute Engine deployment guide
├── TESTING.md                      # 2-day test group runbook & group-switch guide
└── README.md
```

---

## 🏗️ Architecture & Framework

This project is a containerized microservices stack designed to run **24/7 on a Google Cloud Compute Engine VM** (see [`GCP_DEPLOY.md`](./GCP_DEPLOY.md)), and can also run locally via Docker Desktop.

### Services (docker-compose)

| Service | Image | Purpose |
|---|---|---|
| **n8n** | `docker.n8n.io/n8nio/n8n` | Automation engine — scheduling, API calls, JavaScript logic |
| **Evolution API** | `evoapicloud/evolution-api:latest` (v2) | WhatsApp gateway via Baileys (WebSocket, not a headless browser) |
| **Postgres 15** | `postgres:15-alpine` | Persistent storage for both n8n and Evolution API |
| **Redis 7** | `redis:7-alpine` | Session cache for Evolution API |

### Flow

```
Schedule Trigger (every 15 min)  ┐
Wake Listener Webhook (POST)     ┘→ Fetch Codeforces → Fetch LeetCode → Format Message → Send WhatsApp → Commit State
```

Both fetch nodes use `continueRegularOutput` + 3 retries, so a single failed source does **not** kill the run.

---

## 🧠 How The Brain Works (State-Aware Logic)

The bot uses **n8n workflow static data** (backed by Postgres) to persist state between executions. State is written **only after a successful `Send WhatsApp`** call (the `Commit State` node), so a delivery failure is never silently swallowed — the alert retries on the next run.

State is tracked **per contest ID** and **namespaced by `WHATSAPP_GROUP_JID`**, so switching from a test group to the real group in `.env` starts the real group cleanly without editing any workflow code.

### Anti-Spam Safeguards
- **15-minute polling + 60s debounce:** Prevents back-to-back duplicate triggers while keeping siren timing tight (`50–65` min before start).
- **Rolling 24h cap (`8` messages):** Hard cap per target group so contest bursts never flood the chat.
- **Self-test webhook (`{"selftest": true}`):** Sends a live diagnostic message without touching anti-spam state or the daily cap.

### Alert types (priority order — at most ONE per run)

#### 1. 🚨 Pre-Contest Siren
- **When:** A contest starts within `65` minutes (effectively `50–65` min on the 15-min schedule) AND that contest's ID has not already been sirened.
- **What:** Per-contest block with the platform, name, **exact time remaining** (e.g. "in 55 minutes"), IST start time, and duration.
- **Dedup:** `targets[jid].sent1h` keyed by contest ID (`cf:<id>` / `lc:<slug>`); entries pruned after 48 h.
- **Also sets:** Marks sirened contests on today's IST date in `todaySent` (prevents a duplicate "Today" alert for 08:00 IST contests).

#### 2. 🌅 Contests Today Alert
- **When:** First run at/after `08:00` IST on a day with a contest, for each contest not yet announced or sirened.
- **What:** Platform, name, relative time **and** absolute IST time (e.g. "in 7 hours (8:05 PM IST)"), duration.
- **Dedup:** `targets[jid].todaySent` keyed by contest ID; entries pruned after 72 h.
- **Phase filter:** Only `BEFORE` and `CODING` Codeforces phases (skips `FINISHED`, `SYSTEM_TEST`, etc.).

#### 3. 📅 Weekly Contest Overview
- **When:** Mon & Thu at/after `18:00` IST; `lastWeeklyDay` ≠ today.
- **What:** Upcoming contests in the next 7 days (up to 8 contests) with IST day/time, relative start, and duration.
- **Degraded fallback:** Normally requires **both** sources valid (`cfOk && lcOk`). If one source stays down past `21:00` IST, sends a partial overview with a `⚠️` notice; if both are down, the day is **not locked** and retries.
- **Empty-body guard:** If no contests exist in the 7-day window, nothing is sent.

---

## 🚀 Setup & Deployment Guide

> **☁️ Deploying to Google Cloud (Recommended):** Follow [`GCP_DEPLOY.md`](./GCP_DEPLOY.md) for the step-by-step Compute Engine VM setup, and [`TESTING.md`](./TESTING.md) for the 2-day test group runbook and zero-code group switch.

### 0. Prerequisites (Local Setup)
- Docker Desktop (Windows with WSL2, or macOS/Linux)
- Git
- Node.js 20+ *(optional — only needed to run `npm test` / `npm run build` when modifying `src/*.js`)*

### 1. Configure Secrets

```bash
cp .env.example .env
```

Edit `.env`:

```env
# Evolution API — ROTATE if this repo was ever shared publicly!
EVOLUTION_API_KEY=your_super_secret_api_key_here

# PostgreSQL — use URL-safe characters only (avoid @ / # ?)
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your_secure_db_password_here

# n8n encryption key — protects saved credentials in Postgres
# Generate: openssl rand -hex 32
# ⚠️  If the n8n_data volume is lost, saved credentials become unreadable without this key
N8N_ENCRYPTION_KEY=generate_with_openssl_rand_hex_32

# Target WhatsApp group JID (get it after pairing via get_groups.py)
# Use your TEST group first; switch to the real group later via .env + `docker compose up -d n8n`
WHATSAPP_GROUP_JID=120363000000000000@g.us
```

> **⚠️ Security:** Both n8n (`127.0.0.1:5678`) and Evolution API (`127.0.0.1:8080`) are bound to localhost only — they are not accessible from the local network or campus Wi-Fi.

### 2. Start the Stack

```bash
docker compose up -d
```

The first run creates the Postgres volumes and runs `init-db.sh` to create the `n8n` database. If the `postgres_data` volume already exists (e.g. after `docker compose down` without `-v`), the init script won't re-run. Create the DB manually if needed:

```bash
docker compose exec postgres psql -U $POSTGRES_USER -c "CREATE DATABASE n8n;"
```

Verify everything is healthy:

```bash
docker compose ps
```

### 3. Connect WhatsApp

1. Open `http://localhost:8080/manager` (Evolution Manager UI) and log in with your `EVOLUTION_API_KEY`.
2. Click **+ Instance**, create an instance named `myinstance` (Channel: `Baileys`), and scan the QR code with **WhatsApp → Linked Devices → Link a Device**.
   *(Alternatively, use `POST /instance/create` via `curl` as shown in [`GCP_DEPLOY.md`](./GCP_DEPLOY.md).)*

### 4. Find Your Group JID

```bash
EVOLUTION_API_KEY=your_key python get_groups.py "CP HUB"
```

The printed `JID` already includes `@g.us` — copy the full value.

### 5. Set `WHATSAPP_GROUP_JID` and Import the Workflow

1. Add `WHATSAPP_GROUP_JID=<the JID you copied>` to `.env`, then run `docker compose up -d n8n`.
   *(Both `WHATSAPP_GROUP_JID` and `EVOLUTION_API_KEY` are read directly from `.env` via `$env` — you do not need to edit any node in n8n. See [`TESTING.md`](./TESTING.md) for the 2-day test group workflow.)*
2. Open n8n at `http://localhost:5678`, go to **Workflows → Import from File**, and select `workflow.json`.
3. Toggle the workflow to **Active** (or import & publish via CLI as shown in [`TESTING.md`](./TESTING.md)).

> **⚠️ Re-import caveat:** Importing `workflow.json` resets workflow static data. Expect one possible duplicate alert immediately after re-import. This is normal.

### 6. Development & Simulation Tests

The two n8n Code nodes live in `src/format_message.js` and `src/commit_state.js` and are synced into `workflow.json` via `scripts/build-workflow.js`. After editing either file:

```bash
npm run build   # Syncs src/*.js into workflow.json
npm test        # Verifies workflow.json is in sync + runs 14-case anti-spam simulation suite
```

---

## ⏰ Wake Listener Setup (Laptop Users Only)

> **Note:** Not needed if you deploy on a 24/7 Google Cloud VM ([`GCP_DEPLOY.md`](./GCP_DEPLOY.md)).

n8n's Schedule Trigger does not catch up on missed runs while a laptop is asleep. The wake listeners ping a webhook the moment the laptop wakes, so no contest window is missed.

### For macOS

The macOS setup uses a native Python Cocoa daemon (`NSWorkspaceDidWakeNotification`) that fires the webhook **after a 45-second delay** (to give Wi-Fi time to reconnect), with 3 automatic retries.

> **⚠️ Important:** `launchd` strips all shell environment variables, so point it at the exact Python binary that has pyobjc installed (use a bash wrapper).

1. **Install Dependencies:**
   ```bash
   pip3 install pyobjc-framework-Cocoa
   which python3   # Note this full path
   ```
2. **Copy the script:**
   ```bash
   mkdir -p ~/.local/bin
   cp wake_listener.py ~/.local/bin/wake_listener.py
   ```
3. **Create a bash wrapper** at `~/.local/bin/run_wake_listener.sh`:
   ```bash
   #!/bin/bash
   exec /path/to/your/python3 ~/.local/bin/wake_listener.py
   ```
   Replace `/path/to/your/python3` with the output of `which python3`. Then:
   ```bash
   chmod +x ~/.local/bin/run_wake_listener.sh
   ```
4. **Create the LaunchAgent** at `~/Library/LaunchAgents/com.pranav.wakelistener.plist`:
   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
   <plist version="1.0">
   <dict>
       <key>Label</key>
       <string>com.pranav.wakelistener</string>
       <key>ProgramArguments</key>
       <array>
           <string>/bin/bash</string>
           <string>/Users/YOUR_USERNAME/.local/bin/run_wake_listener.sh</string>
       </array>
       <key>RunAtLoad</key>
       <true/>
       <key>KeepAlive</key>
       <true/>
       <key>StandardErrorPath</key>
       <string>/tmp/wakelistener.err</string>
       <key>StandardOutPath</key>
       <string>/tmp/wakelistener.out</string>
   </dict>
   </plist>
   ```
5. **Load and verify:**
   ```bash
   launchctl load ~/Library/LaunchAgents/com.pranav.wakelistener.plist
   launchctl list | grep wakelistener   # Should show a PID
   cat /tmp/wakelistener.err            # Should be empty
   ```

### For Windows

A ready-to-run setup script is included: [`wake_listener_windows.ps1`](./wake_listener_windows.ps1).

Open **PowerShell as Administrator** in the repo folder and run:

```powershell
.\wake_listener_windows.ps1
```

This registers a Task Scheduler task **`n8n Wake Listener`** with:

| Setting | Value | Why |
|---|---|---|
| Trigger | System wake event (Power-Troubleshooter, EventID 1) | Fires on lid open / resume from sleep |
| Delay | 45 seconds | Gives Wi-Fi time to reconnect |
| RunOnlyIfNetworkAvailable | true | Skips silently if Wi-Fi is still down |
| Cooldown | 10 minutes (`wake_trigger.ps1`) | Collapses the burst of duplicate wake events |
| MultipleInstancesPolicy | IgnoreNew | Prevents stacking |
| Hidden | true | No terminal flash |

The cooldown lock is written **only after** a successful webhook call — if Docker isn't running, no lock is written and the next wake retries.

---

## 🌐 `.env` Variables Reference

| Variable | Required | Description |
|---|---|---|
| `EVOLUTION_API_KEY` | ✅ | Evolution API authentication key |
| `POSTGRES_USER` | ✅ | Postgres username (URL-safe chars only) |
| `POSTGRES_PASSWORD` | ✅ | Postgres password (URL-safe chars only) |
| `N8N_ENCRYPTION_KEY` | ✅ | Protects n8n saved credentials — generate with `openssl rand -hex 32` |
| `WHATSAPP_GROUP_JID` | Required to send | Target WhatsApp group JID (`...@g.us`) — read by `Format Message` via `$env` |

---

## 🛠️ Troubleshooting

### ❌ "The service refused the connection" on Fetch Codeforces / LeetCode

Almost always caused by **Cloudflare WARP** routing Docker WSL2 traffic through its tunnel.

**Quick fix:** Disable WARP while n8n is running.

**Permanent fix (Split Tunnels):**
1. WARP → Settings → Advanced → **Split Tunnels**
2. Mode: **Exclude IPs and domains**
3. Add: `172.16.0.0/12` and `10.0.0.0/8`

### ❌ "localhost refused to connect" after restart

Docker Desktop doesn't auto-start by default. Open Docker Desktop and wait for the whale icon to turn green. Containers with `restart: always` will come back automatically.

If Docker Desktop is stuck on "Starting...":
```powershell
wsl --shutdown
```

### ❌ n8n can't connect to Postgres

If you ran `docker compose down -v` (which deletes volumes) or the `postgres_data` volume pre-existed from a previous installation, the `n8n` database may not exist. Create it manually:
```bash
docker compose exec postgres psql -U $POSTGRES_USER -c "CREATE DATABASE n8n;"
```

### ❌ Error Workflow

Consider adding an **n8n Error Trigger** workflow that sends you a WhatsApp DM (via the same Evolution API) when the main workflow fails — otherwise failures are silent. See the [n8n error workflow docs](https://docs.n8n.io/flow-logic/error-handling/).

---

## 📮 Roadmap
* ✅ **24/7 Cloud Hosting:** Deployed on Google Cloud Compute Engine ([`GCP_DEPLOY.md`](./GCP_DEPLOY.md)).
* ✅ **Anti-Spam & Simulation Suite:** Per-group state, 15-min polling, rolling 24h cap, degraded weekly fallback, and automated 14-case simulation tests ([`TESTING.md`](./TESTING.md)).
* **Platform Expansion:** Add AtCoder, CodeChef, HackerRank.
* **Interactive Commands:** Let users query `@bot next contest` on demand.
