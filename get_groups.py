#!/usr/bin/env python3
"""
get_groups.py — Fetch all WhatsApp group names and JIDs from Evolution API.

Usage:
    EVOLUTION_API_KEY=your_key python get_groups.py [search_term]
Example:
    EVOLUTION_API_KEY=your_key python get_groups.py "CP HUB"

The printed IDs already include @g.us — paste them as-is into the
<YOUR_GROUP_JID> placeholder in the Send WhatsApp node.
"""

import sys
import os
import urllib.request
import urllib.error
import json

API_KEY = os.environ.get("EVOLUTION_API_KEY", "")
if not API_KEY:
    print("❌ EVOLUTION_API_KEY environment variable not set.")
    print("   Export it first: export EVOLUTION_API_KEY=your_key")
    sys.exit(1)

INSTANCE = "myinstance"
BASE_URL = f"http://localhost:8080/group/fetchAllGroups/{INSTANCE}?getParticipants=false"


def fetch_groups():
    req = urllib.request.Request(BASE_URL, headers={"apikey": API_KEY})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            data = json.loads(res.read().decode())
            if not isinstance(data, list):
                print(f"❌ Unexpected response from Evolution API (expected list): {data}")
                sys.exit(1)
            return data
    except urllib.error.HTTPError as e:
        print(f"❌ HTTP {e.code} {e.reason} from Evolution API")
        print("   Check your EVOLUTION_API_KEY and instance name.")
        sys.exit(1)
    except urllib.error.URLError as e:
        print(f"❌ Could not connect to Evolution API: {e}")
        print("   Make sure Docker is running: docker compose up -d")
        sys.exit(1)


def main():
    search = sys.argv[1].lower() if len(sys.argv) > 1 else ""
    print("Fetching groups...\n")
    groups = fetch_groups()

    if search:
        groups = [g for g in groups if search in g.get("subject", "").lower()]
        print(f"Results for '{sys.argv[1]}':\n")

    if not groups:
        print("No groups found.")
        return

    for g in sorted(groups, key=lambda x: x.get("subject", "")):
        print(f"  Name : {g.get('subject', '(no name)')}")
        print(f"  JID  : {g.get('id', '')}  ← use this full value as YOUR_GROUP_JID")
        print()


if __name__ == "__main__":
    main()
