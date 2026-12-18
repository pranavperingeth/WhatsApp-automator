# 2-Day Test & Group Switch Guide

Use this runbook to verify the bot in a private **test WhatsApp group** for 48 hours before pointing it at your real **CP HUB** group.

Because the target group and Evolution API key live in `.env` (and anti-spam state is namespaced per group JID), switching from the test group to the real group takes one `.env` edit and zero workflow code changes.

---

## Phase A — Day 0 Setup on GCP

1. **Pair WhatsApp (Evolution API)**
   Create the `myinstance` WhatsApp-Baileys session and scan the QR code in **WhatsApp → Linked Devices → Link a Device**:
   ```bash
   source .env
   curl -s -X POST 'http://127.0.0.1:8080/instance/create' \
     -H "apikey: $EVOLUTION_API_KEY" \
     -H 'Content-Type: application/json' \
     -d '{"instanceName":"myinstance","qrcode":true,"integration":"WHATSAPP-BAILEYS"}'
   ```

2. **Create a Test Group**
   On WhatsApp, create a group called **`CP HUB Bot Test`** (just you + one friend or a second number) and send one message in it so Evolution API syncs it.

3. **Find the Test Group JID**
   ```bash
   source .env
   EVOLUTION_API_KEY="$EVOLUTION_API_KEY" python3 get_groups.py "Bot Test"
   ```
   Copy the full JID (e.g. `120363012345678901@g.us`).

4. **Set `WHATSAPP_GROUP_JID` in `.env` & Restart n8n**
   Add or update this line in `.env`:
   ```env
   WHATSAPP_GROUP_JID=120363012345678901@g.us
   ```
   Recreate the n8n container so it picks up the new env var:
   ```bash
   docker compose up -d n8n
   ```

5. **Import & Publish the Workflow**
   You can either import `workflow.json` in the n8n UI (`http://localhost:5678` via SSH tunnel) and toggle it **Active**, or run via CLI:
   ```bash
   docker compose cp workflow.json n8n:/tmp/workflow.json
   docker compose exec -T n8n n8n import:workflow --input=/tmp/workflow.json
   docker compose exec -T n8n n8n publish:workflow --id=cpHubContestBot1
   docker compose restart n8n
   ```

6. **Run an End-to-End Self-Test**
   Wait ~15 seconds for n8n to finish restarting, then trigger the self-test webhook:
   ```bash
   curl -s -X POST http://127.0.0.1:5678/webhook/contest-check \
     -H 'Content-Type: application/json' \
     -d '{"selftest":true}'
   ```
   Within a few seconds, **`CP HUB Bot Test`** should receive a message starting with `🧪 *Contest Bot self-test* — delivery OK`, showing the current IST time and live Codeforces + LeetCode API status. Self-tests do **not** touch anti-spam state or count toward the daily cap.

---

## Phase B — The 2-Day Watch

Let the bot run untouched for **48 hours** (ideally spanning a **Monday or Thursday evening** plus at least one contest day).

### What to Expect in `CP HUB Bot Test`
- **Morning "Today" Alert (~08:00 IST):** Fires at the first 15-minute tick at or after `08:00 IST` on any day with a contest, bundling same-day contests into one message. (Contests starting at `08:00 IST` like LeetCode Weekly get a ~07:00 IST siren instead and no duplicate Today alert.)
- **Pre-Contest Siren (50–65 min before start):** Fires once per contest when `start - now <= 65 min`.
- **Weekly Overview (Mon & Thu after 18:00 IST):** Summarizes upcoming contests in the next 7 days. If one API is down, it waits until `21:00 IST` and sends a degraded overview with a `⚠️` notice; if both are down, it skips without locking the day.

### Inspecting Postgres Executions & Anti-Spam State
Run these queries on the VM anytime during the 2-day test:

```bash
# 1. Execution summary over the last 48 hours
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d n8n -c "
  SELECT id, mode, status, \"startedAt\", \"stoppedAt\"
  FROM execution_entity
  WHERE \"workflowId\" = 'cpHubContestBot1'
    AND \"startedAt\" > NOW() - INTERVAL '48 hours'
  ORDER BY id DESC
  LIMIT 30;
"

# 2. Error count in the last 48 hours
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d n8n -c "
  SELECT status, COUNT(*)
  FROM execution_entity
  WHERE \"workflowId\" = 'cpHubContestBot1'
    AND \"startedAt\" > NOW() - INTERVAL '48 hours'
  GROUP BY status;
"

# 3. Inspect persisted anti-spam state (JSON)
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d n8n -c "
  SELECT \"staticData\"->'global' AS global_state
  FROM workflow_entity
  WHERE id = 'cpHubContestBot1';
"
```

#### How to Read `targets[<jid>]` inside `global_state`
- `sent1h`: Map of contest IDs (`cf:<id>` or `lc:<slug>`) to start epoch timestamps for sirens already sent (auto-pruned after 48h).
- `todaySent`: Map of contest IDs already announced today (auto-pruned after 72h).
- `lastWeeklyDay`: `YYYY-MM-DD` (IST) of the last sent Weekly Overview.
- `sentLog`: Array of Unix timestamps for messages sent in the rolling 24h window (capped at `8`).

### 48-Hour Pass Checklist
- [ ] Zero duplicate sirens or duplicate Today alerts for the same contest.
- [ ] Sirens arrived 50–65 minutes before contest start, in IST.
- [ ] Weekly Overview arrived once on Mon/Thu after 18:00 IST (if your window covered Mon/Thu).
- [ ] `0` unexplained execution errors in `execution_entity`.
- [ ] Rolling 24h message count stayed `<= 8`.

---

## Phase C — Switch to the Real Group

Once the 2-day watch passes:

1. **Find the real group's JID:**
   ```bash
   source .env
   EVOLUTION_API_KEY="$EVOLUTION_API_KEY" python3 get_groups.py "CP HUB"
   ```
2. **Update `.env`:**
   Replace `WHATSAPP_GROUP_JID` with the real group JID:
   ```env
   WHATSAPP_GROUP_JID=120363098765432109@g.us
   ```
3. **Apply to n8n (zero code changes):**
   ```bash
   docker compose up -d n8n
   ```
   Because `staticData.global.targets` is keyed by `WHATSAPP_GROUP_JID`, the real group starts completely fresh — alerts previously sent to the test group will **not** suppress alerts for the real group, while the test group's state remains preserved as history.
4. *(Optional)* Run the self-test webhook again if you want to verify delivery in the real group, or wait for the next scheduled alert.

---

## Tuning Constants

All timing and anti-spam thresholds live at the top of [`src/format_message.js`](./src/format_message.js):

| Constant | Default | Purpose |
|---|---|---|
| `SIREN_WINDOW_MIN` | `65` | Minutes before start when the siren fires (matches 15-min cron -> 50–65m window) |
| `TODAY_ALERT_HOUR` | `8` | Earliest IST hour to send the Morning "Today" alert |
| `WEEKLY_DAYS` | `[1, 4]` | Days of week (`0=Sun..6=Sat`) for Weekly Overview (Mon & Thu) |
| `WEEKLY_HOUR` | `18` | Earliest IST hour for normal Weekly Overview |
| `WEEKLY_DEGRADED_HOUR` | `21` | Earliest IST hour for partial Weekly Overview if one API is down |
| `WEEKLY_LOOKAHEAD_DAYS` | `7` | Lookahead window (days) for Weekly Overview (max 8 contests) |
| `MAX_MESSAGES_PER_24H` | `8` | Rolling 24h anti-spam message cap per target group |
| `DEBOUNCE_SEC` | `60` | Minimum seconds between consecutive non-selftest runs |
| `TWO_HOURS` | `7200` | Grace window (seconds) for Today alert if a contest started recently |

If you edit `src/format_message.js` or `src/commit_state.js`, rebuild `workflow.json`, run the tests, and re-import into n8n:

```bash
npm run build && npm test
docker compose cp workflow.json n8n:/tmp/workflow.json
docker compose exec -T n8n n8n import:workflow --input=/tmp/workflow.json
docker compose exec -T n8n n8n publish:workflow --id=cpHubContestBot1
docker compose restart n8n
```
