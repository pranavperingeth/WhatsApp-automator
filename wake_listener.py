"""
wake_listener.py — macOS wake daemon for CP HUB Contest Automator.

Listens for NSWorkspaceDidWakeNotification and fires the n8n webhook
after a 45-second delay (to give Wi-Fi time to reconnect), with 3 retries.

Setup: see README.md → macOS Wake Listener section.
Requires: pip install pyobjc-framework-Cocoa
"""

import threading
import subprocess
import time

from Foundation import NSObject
from AppKit import NSWorkspace, NSWorkspaceDidWakeNotification
from PyObjCTools import AppHelper


WEBHOOK_URL = "http://localhost:5678/webhook/contest-check"
WAKE_DELAY_SECONDS = 45
MAX_RETRIES = 3
RETRY_WAIT_SECONDS = 10


class WakeHandler(NSObject):
    def wakeUp_(self, notification):
        # Run in a background thread so we don't block the Cocoa run loop
        threading.Thread(target=self._trigger, daemon=True).start()

    def _trigger(self):
        time.sleep(WAKE_DELAY_SECONDS)
        for attempt in range(1, MAX_RETRIES + 1):
            try:
                result = subprocess.run(
                    ["curl", "-s", "-m", "10", "--fail", "-X", "POST", WEBHOOK_URL],
                    capture_output=True,
                    timeout=15,
                )
                if result.returncode == 0:
                    return  # success
            except Exception:
                pass
            if attempt < MAX_RETRIES:
                time.sleep(RETRY_WAIT_SECONDS)


handler = WakeHandler.alloc().init()
NSWorkspace.sharedWorkspace().notificationCenter().addObserver_selector_name_object_(
    handler, "wakeUp:", NSWorkspaceDidWakeNotification, None
)
AppHelper.runConsoleEventLoop()
