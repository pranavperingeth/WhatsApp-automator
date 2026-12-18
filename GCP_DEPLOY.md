# Deploying CP HUB Contest Automator on Google Cloud (GCP)

This guide deploys the full Docker Compose stack (`n8n` + `Evolution API` + `PostgreSQL 15` + `Redis 7`) onto a single **Google Compute Engine VM** running 24/7.

- **During your 90-day \$300 Free Trial:** Use `e2-small` (~\$14/mo) or `e2-medium` (~\$26/mo) in `asia-south1-a` (Mumbai).
- **After Day 90 (Optional \$0/mo Always Free):** Resize/recreate as `e2-micro` (1 GB RAM) in `us-central1-a` with the 2 GB swap file below.
- **No laptop wake listeners needed:** Since the VM runs 24/7, skip `wake_listener.py` and the `.ps1` scripts.

---

## 1. Create the Compute Engine VM (from your laptop)

Make sure you have the [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) installed and authenticated (`gcloud auth login && gcloud config set project YOUR_PROJECT_ID`).

```bash
gcloud compute instances create whatsapp-automator \
  --zone=asia-south1-a \
  --machine-type=e2-small \
  --image-family=ubuntu-2404-lts-amd64 \
  --image-project=ubuntu-os-cloud \
  --boot-disk-size=20GB \
  --boot-disk-type=pd-standard
```

> **Note:** We intentionally do **not** open firewall ports `5678` or `8080`. Both services bind to `127.0.0.1` and are accessed securely over an SSH tunnel.

---

## 2. SSH into the VM & Install Docker + Swap

```bash
gcloud compute ssh whatsapp-automator --zone=asia-south1-a
```

Inside the VM, run:

```bash
# 1. Add 2 GB swap (keeps containers rock-solid on 1-2 GB RAM VMs)
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 2. Install Docker & Docker Compose plugin
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
```

---

## 3. Clone the Repo, Generate Secrets & Start the Stack

```bash
git clone https://github.com/pranavperingeth/WhatsApp-automator.git
cd WhatsApp-automator

# Generate strong, URL-safe secrets automatically
cat > .env <<EOF
EVOLUTION_API_KEY=$(openssl rand -hex 24)
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$(openssl rand -hex 20)
N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)
# Fill this in right after pairing WhatsApp & running get_groups.py (start with a TEST group!)
WHATSAPP_GROUP_JID=
EOF
chmod 600 .env

# Verify config and start all 4 containers
docker compose up -d
docker compose ps
```

Wait ~20 seconds and verify both Postgres and Redis show `(healthy)` and `n8n` + `evolution-api` are `Up`.

---

## 4. Access n8n & Evolution API Securely via SSH Tunnel

From your **laptop** (not inside the VM), open an SSH tunnel forwarding both ports:

```bash
gcloud compute ssh whatsapp-automator --zone=asia-south1-a -- \
  -L 5678:localhost:5678 \
  -L 8080:localhost:8080
```

While that terminal is open:
- **n8n UI:** `http://localhost:5678`
- **Evolution API:** `http://localhost:8080`

### Pair WhatsApp (inside the VM or over the tunnel)
```bash
# Load your generated API key
source .env

# Create the WhatsApp instance and get the QR code
curl -s -X POST 'http://localhost:8080/instance/create' \
  -H "apikey: $EVOLUTION_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"instanceName":"myinstance","qrcode":true,"integration":"WHATSAPP-BAILEYS"}'
```
Scan the returned QR code in **WhatsApp → Linked Devices → Link a Device**, then fetch your target group JID:

```bash
EVOLUTION_API_KEY="$EVOLUTION_API_KEY" python3 get_groups.py "CP HUB"
```

### Import, Configure `.env` & Activate the Workflow
Both `EVOLUTION_API_KEY` and `WHATSAPP_GROUP_JID` are read from `.env` automatically — no node edits are needed in n8n.

1. Set `WHATSAPP_GROUP_JID` in `.env` (use your **test group** JID first) and reload n8n:
   ```bash
   docker compose up -d n8n
   ```
2. Import and publish `workflow.json` via CLI (or via the UI at `http://localhost:5678`):
   ```bash
   docker compose cp workflow.json n8n:/tmp/workflow.json
   docker compose exec -T n8n n8n import:workflow --input=/tmp/workflow.json
   docker compose exec -T n8n n8n publish:workflow --id=cpHubContestBot1
   docker compose restart n8n
   ```
3. Run a self-test and follow the full 2-day test & group-switch checklist in [`TESTING.md`](./TESTING.md):
   ```bash
   curl -s -X POST http://127.0.0.1:5678/webhook/contest-check \
     -H 'Content-Type: application/json' \
     -d '{"selftest":true}'
   ```
4. Once verified, close the SSH tunnel — everything runs 24/7 in the background. When your 2-day test passes, swap `WHATSAPP_GROUP_JID` in `.env` to the real group and run `docker compose up -d n8n` (see [`TESTING.md`](./TESTING.md)).

---

## 5. Useful Day-2 Maintenance Commands (on the VM)

```bash
# View container status & resource usage
docker compose ps
docker stats --no-stream

# Tail logs
docker compose logs -f --tail=50 n8n evolution-api

# Update to latest code
git pull && docker compose up -d
```
