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

### Import & Activate the Workflow
1. Open `http://localhost:5678` in your browser and create your n8n owner account.
2. Import `workflow.json`.
3. Open the **Send WhatsApp** node:
   - Set the `apikey` header to your `EVOLUTION_API_KEY` from `.env`.
   - Replace `<YOUR_GROUP_JID>` with the JID printed by `get_groups.py`.
4. Click **Execute Workflow** once to verify Codeforces and LeetCode both return `200 OK` from your GCP VM region.
5. Toggle the workflow **Active**! You can now close the SSH tunnel — everything runs 24/7 in the background.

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
