"""Headless browser checks for page design work: screenshots, with optional JS run first.

Firefox: drives the installed Firefox through geckodriver (W3C WebDriver), so it can run JS
(click, scroll, focus, read values) before the shot and take a full-page shot. Each run gets a
fresh temporary profile that geckodriver deletes afterwards; the user's own profile is never used.

Chrome: the installed Chrome's own headless screenshot mode (one page load, visible area only).
For interactive Chrome checks use the Claude browser pane.

Runs with Windows Python on the dev PC (the browsers are Windows installs). geckodriver is not in
the repo: set GECKODRIVER to geckodriver.exe, put it on PATH, or keep it at the default below
(https://github.com/mozilla/geckodriver/releases).

Standard library only. Examples:
  python browsercheck.py firefox http://127.0.0.1:8080/jobs --size 1440x900 --out jobs.png
  python browsercheck.py firefox URL --js "document.querySelector('.x').scrollIntoView()" --full
  python browsercheck.py firefox URL --eval "return document.title"
  python browsercheck.py chrome URL --size 375x812 --out phone.png
"""

import argparse
import base64
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

DEFAULT_GECKODRIVER = r'C:\Applications\Claude\tools\geckodriver\geckodriver.exe'
GECKODRIVER = pathlib.Path(
    os.environ.get('GECKODRIVER') or shutil.which('geckodriver') or DEFAULT_GECKODRIVER
)
FIREFOX = pathlib.Path(r'C:\Program Files\Mozilla Firefox\firefox.exe')
CHROME = pathlib.Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def call(base, method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=method,
                                 headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return json.loads(resp.read() or b'{}').get('value')
    except urllib.error.HTTPError as err:
        detail = json.loads(err.read() or b'{}').get('value', {})
        raise SystemExit(f'WebDriver error: {detail.get("error")}: {detail.get("message")}')


def run_firefox(args, width, height):
    if not GECKODRIVER.exists():
        raise SystemExit(f'geckodriver not found at {GECKODRIVER}; set GECKODRIVER')
    port = free_port()
    driver = subprocess.Popen([str(GECKODRIVER), '--port', str(port)],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f'http://127.0.0.1:{port}'
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(base + '/status', timeout=1)
                break
            except OSError:
                time.sleep(0.1)
        caps = {'capabilities': {'alwaysMatch': {
            'browserName': 'firefox',
            'moz:firefoxOptions': {'binary': str(FIREFOX), 'args': ['-headless']},
        }}}
        session = call(base, 'POST', '/session', caps)['sessionId']
        s = f'/session/{session}'
        try:
            call(base, 'POST', s + '/window/rect', {'width': width, 'height': height})
            if args.theme:
                call(base, 'POST', s + '/url', {'url': args.url})
                call(base, 'POST', s + '/execute/sync', {
                    'script': 'localStorage.setItem("shop-app-theme", arguments[0])',
                    'args': [args.theme]})
            call(base, 'POST', s + '/url', {'url': args.url})
            time.sleep(args.wait)
            for js in args.js:
                call(base, 'POST', s + '/execute/async', {
                    'script': 'const done = arguments[arguments.length - 1];'
                              f'Promise.resolve((async () => {{ {js} }})()).then(done, e => done(String(e)));',
                    'args': []})
                time.sleep(0.4)
            for expr in args.eval:
                value = call(base, 'POST', s + '/execute/sync', {'script': expr, 'args': []})
                print(json.dumps(value))
            if args.out:
                path = s + ('/moz/screenshot/full' if args.full else '/screenshot')
                png = base64.b64decode(call(base, 'GET', path))
                pathlib.Path(args.out).write_bytes(png)
                print(args.out)
        finally:
            call(base, 'DELETE', s)
    finally:
        driver.terminate()
        driver.wait(10)


def run_chrome(args, width, height):
    if args.js or args.eval or args.full or args.theme:
        raise SystemExit('chrome mode takes screenshots only; use the browser pane for more')
    out = pathlib.Path(args.out or 'chrome.png').resolve()
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run([str(CHROME), '--headless=new', f'--user-data-dir={profile}',
                        '--hide-scrollbars', f'--window-size={width},{height}',
                        f'--virtual-time-budget={int(args.wait * 1000)}',
                        f'--screenshot={out}', args.url],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('browser', choices=['firefox', 'chrome'])
    p.add_argument('url')
    p.add_argument('--size', default='1440x900', help='WIDTHxHEIGHT (default 1440x900)')
    p.add_argument('--out', help='screenshot path (.png)')
    p.add_argument('--wait', type=float, default=3, help='seconds to let the page load data')
    p.add_argument('--js', action='append', default=[], help='async JS to run before the shot')
    p.add_argument('--eval', action='append', default=[], help='JS whose return value is printed')
    p.add_argument('--full', action='store_true', help='full-page screenshot (firefox)')
    p.add_argument('--theme', choices=['light', 'dark'], help='shop-app theme (firefox)')
    args = p.parse_args()
    width, height = (int(n) for n in args.size.lower().split('x'))
    (run_firefox if args.browser == 'firefox' else run_chrome)(args, width, height)


if __name__ == '__main__':
    sys.exit(main())
