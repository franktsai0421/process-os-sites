"""Drive only Chromium's native chooser on the CI test's own temporary Xvfb display."""
import os
import re
import subprocess
import sys
import time
from pathlib import Path

def xdo(*args, missing=False):
    run = subprocess.run(['xdotool', *args], text=True, capture_output=True, timeout=5)
    if run.returncode and not missing:
        raise RuntimeError('X11 input failed')
    return run.stdout.strip()

def dialog():
    ids = xdo('search', '--onlyvisible', '--name', '^(Open|Select|Choose|Save).*(Folder|Directory)?$', missing=True)
    return ids.splitlines()[-1] if ids else None

if not os.environ.get('OBSERVATION_PRIVATE_XVFB') or not os.environ.get('DISPLAY'):
    raise RuntimeError('dedicated test display required')
mode, directory = sys.argv[1:]
path = Path(directory)
if not path.is_dir() or path.name != 'picked-directory' or not path.parent.name.startswith('v150-observation-case-'):
    raise RuntimeError('private synthetic destination required')

until = time.monotonic() + 20
window = None
while time.monotonic() < until and not window:
    window = dialog()
    time.sleep(.1)
if not window:
    raise RuntimeError('native folder chooser missing: '+subprocess.run(['xwininfo','-root','-tree'],capture_output=True,text=True).stdout[:1400])

xdo('windowfocus', window)
if mode == 'cancel':
    xdo('key', '--clearmodifiers', 'Escape')
    sys.exit(0)
if mode != 'choose':
    raise RuntimeError('unknown picker action')
xdo('key', '--clearmodifiers', 'ctrl+l')
time.sleep(.2)
xdo('type', '--clearmodifiers', '--delay', '2', str(path))
xdo('key', '--clearmodifiers', 'Return')
for _ in range(12):
    time.sleep(.35)
    if dialog() != window:
        break
    # GTK may first navigate into the typed folder. Its Select button
    # performs the final directory selection.
    xdo('key', '--clearmodifiers', 'Return')

# Some Chromium versions also require an explicit "Edit files" consent.
# Accept only that local file-access dialog on this synthetic display.
import pyatspi
until = time.monotonic() + 5
def consent(node, depth=0):
    if depth > 16:
        return False
    try:
        if node.getRoleName() in ('push button','button') and re.fullmatch(r'(Edit files|Allow|View files|Allow this time|Allow on every visit|Allow this time only|Save changes)', node.name or '', re.I) and node.getState().contains(pyatspi.STATE_SHOWING):
            return node.queryAction().doAction(0)
        return any(consent(child, depth+1) for child in node if child is not None)
    except (LookupError, RuntimeError, TypeError, NotImplementedError):
        return False
while time.monotonic() < until:
    if consent(pyatspi.Registry.getDesktop(0)):
        break
    time.sleep(.15)
print('Native folder selection finished',flush=True)
