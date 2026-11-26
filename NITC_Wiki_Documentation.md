# WhatsApp Contest Automator

**Author:** Pranav Peringeth | **Club:** CP HUB

The WhatsApp Contest Automator is an intelligent, state-aware WhatsApp automation system designed to ensure CP HUB members never miss an upcoming competitive programming contest. It automatically fetches contests from Codeforces and LeetCode, computes IST-aware time conversions, and sends beautifully formatted alerts directly to the WhatsApp group.

---

## 🗏️ Architecture & Tech Stack

The automator is built as a containerised, production-grade DevOps stack:

* **Automation Engine:** [n8n](https://n8n.io/) (Node-based workflow engine, Postgres-backed)
* **WhatsApp Gateway:** [Evolution API](https://evolution-api.com/) (Baileys WebSocket client — not a headless browser)
* **Containerisation:** **Docker** & `docker-compose`
* **Storage:** **PostgreSQL 15** (n8n state + Evolution API data) + **Redis 7** (Evolution session cache)
* **Security:** Full `.env` variable injection — no secrets in code.

---

## 🧠 The "Smart" Notification Logic

The bot is not a simple cron job. It uses **n8n workflow static data** (persisted in Postgres) to track sent alerts per-contest-ID, ensuring the WhatsApp group is never spammed.

State is committed to Postgres **only after a successful message delivery**. If Evolution API is down, the alert is retried on the next run automatically.

### The Weekly Contest Overview (Mondays & Thursdays, 6:00 PM IST)
Checks if today is Mon/Thu and the time is at or past 18:00 IST. Compares today's date against `lastWeeklyDay` in static data. If not yet sent today, sends a summary showing the **next upcoming contest per platform** (not all contests). The day is only locked after **both** Codeforces and LeetCode return valid data — if either API fails, the overview is skipped and retried next run.

### The Morning "Contest Today" Alert (first run after 08:00 IST)
Fires for each contest whose IST date matches today, that has not been announced yet. Tracks per contest ID in `todaySent`. Only `BEFORE` and `CODING` phase Codeforces contests are shown (finished contests are excluded). Shows relative time **and** absolute IST time for each contest.

### The 1-Hour Emergency Siren 🚨
Fires when a contest is within 75 minutes of starting, per contest ID not already in `sent1h`. Shows the actual time remaining (e.g. "in 42 minutes") — not just "1 hour". Entries in `sent1h` are pruned automatically after 24 hours.

---

## 🚀 Setup & Deployment Guide

### 1. Configure Secrets

Create a `.env` file in the project root:

```
# Evolution API Security
EVOLUTION_API_KEY=your_secure_api_key_here

# PostgreSQL — use URL-safe characters only (avoid @ / # ?)
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your_db_password_here

# n8n encryption key — generate with: openssl rand -hex 32
N8N_ENCRYPTION_KEY=your_32_byte_hex_key
```

### 2. Spin up the Stack

```
docker compose up -d
```

### 3. Connect WhatsApp

1. Navigate to `http://localhost:8080` (Evolution API).
2. Create an instance and scan the QR code with WhatsApp.

### 4. Import the Workflow

1. Open n8n at `http://localhost:5678`.
2. Click **Import from File** and upload `workflow.json`.
3. In the **Send WhatsApp** node, replace `<YOUR_GROUP_JID>` with the full group JID from `get_groups.py` (already includes `@g.us`).
4. Add the Evolution API key as an **n8n Header Auth credential** (do not hardcode it in the node).
5. Toggle the workflow to **Active**.

---

## 📮 Future Improvements / Roadmap
* **Platform Expansion:** Add AtCoder, CodeChef, HackerRank.
* **Cloud Hosting:** Migrate to Oracle Cloud Always Free VM for 24/7 uptime.
* **Interactive Commands:** Let users query `@bot next contest` on demand.
