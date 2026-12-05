"""Drive only Chromium's native chooser on the CI test's own temporary Xvfb display."""
import csv
import io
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
if not path.is_dir() or path.name != 'ARCHIVE' or path.parent.name != 'private-locations' or not path.parent.parent.name.startswith('v150-observation-case-'):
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
# Some Chromium versions also require an explicit "Edit files" consent.
# Accept only that local file-access dialog on this synthetic display.
import pyatspi
until = time.monotonic() + 15
labels = set()
allowed = {'edit files', 'allow', 'view files', 'allow this time', 'allow on every visit', 'allow this time only', 'save changes'}

def consent(node, depth=0):
    if depth > 28:
        return False
    try:
        role = node.getRoleName()
        if role in ('push button', 'button', 'dialog', 'alert') and node.getState().contains(pyatspi.STATE_SHOWING):
            name = (node.name or '').strip()
            labels.add((role, name[:96]))
            if role in ('button', 'push button') and name.lower() in allowed:
                return node.queryAction().doAction(0)
        return any(consent(child, depth+1) for child in node if child is not None)
    except (LookupError, RuntimeError, TypeError, NotImplementedError):
        return False

def screen_lines(target=None):
    # Some Chrome builds expose the permission bubble only in the browser
    # chrome. Read the isolated display and click an exactly labeled button.
    # No image or capture file leaves this test runner.
    origin=(0,0)
    if target:
        details=subprocess.check_output(['xwininfo','-id',target],text=True)
        origin=tuple(int(re.search(r'Absolute upper-left '+axis+r':\s*(-?\d+)',details).group(1)) for axis in ('X','Y'))
    pixels = subprocess.check_output(['import','-window',target or 'root','-resize','200%','png:-'],timeout=5)
    tsv = subprocess.run(['tesseract','stdin','stdout','--psm','11','tsv'],input=pixels,capture_output=True,timeout=8,check=True).stdout.decode()
    lines = {}
    # Tesseract emits literal OCR quotes, including lone quote characters.
    # CSV quote handling can absorb all later TSV rows into one word.
    for word in csv.DictReader(io.StringIO(tsv), delimiter='\t', quoting=csv.QUOTE_NONE):
        if word['level']=='5' and word['text'].strip():
            group = tuple(word[k] for k in ('block_num','par_num','line_num'))
            lines.setdefault(group,[]).append(word)
    for words in lines.values():
        for word in words:
            word['x']=origin[0]+(int(word['left'])+int(word['width'])//2)//2
            word['y']=origin[1]+(int(word['top'])+int(word['height'])//2)//2
    return [(' '.join(w['text'] for w in words).strip(),words) for words in lines.values()]

def click_label(word):
    x=word['x']
    y=word['y']
    xdo('mousemove',str(x),str(y),'click','1')
    time.sleep(.45)

def native_label(expected,what):
    for _ in range(8):
        lines=screen_lines(window)
        for _,words in lines:
            for word in words:
                if re.sub(r'[^A-Z]','',word['text'].upper())==expected:
                    click_label(word)
                    print('Native control selected:',what,flush=True)
                    return
        time.sleep(.25)
    raise RuntimeError('Missing '+what+'; synthetic chooser labels: '+' / '.join(s for s,_ in lines)[:1100])

# Select the directory row from its parent. An absolute location entry can
# autocomplete to a hidden checkpoint subdirectory when reopening the picker.
# The standard GTK bookmark changes only the private test profile's sidebar.
native_label('CAPTURE','CAPTURE bookmark')
native_label('ARCHIVE','ARCHIVE directory row')
native_label('OPEN','Open')
until = time.monotonic() + 5
def visible_consent():
    lines=screen_lines()
    if not re.search(r'file|folder|director',' '.join(s for s,_ in lines),re.I):
        return False
    for label,words in lines:
        if label.strip('|[]<> ').lower() in allowed:
            click_label(words[-1])
            print('Native consent selected:',label,flush=True)
            return True
    return False

while time.monotonic() < until:
    if consent(pyatspi.Registry.getDesktop(0)) or visible_consent():
        break
    time.sleep(.6)
print('Synthetic native roles:', sorted(labels)[:32],flush=True)
