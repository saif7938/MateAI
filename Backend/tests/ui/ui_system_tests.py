"""UI system tests (TC-15, TC-35, TC-36, TC-37) with Playwright + Chrome against
scripts/ui-demo-server.js (real React build + real Express app + real MiniLM).

  node scripts/ui-demo-server.js 5055            # terminal 1
  node scripts/ui-demo-server.js 5056 --ai-down  # terminal 2
  python3 tests/ui/ui_system_tests.py
"""
import json, os, subprocess, sys, urllib.request
from playwright.sync_api import sync_playwright, expect

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.abspath(os.path.join(BACKEND, '..', 'reports', 'ui'))
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
TOKEN = subprocess.check_output(['node', '-e', "console.log(require('jsonwebtoken').sign({userId:'64b000000000000000000001',email:'demo@mateai.test'},'demo-only-secret',{expiresIn:'2h'}))"], cwd=BACKEND, text=True).strip()
USER = {'id': '64b000000000000000000001', 'name': 'Demo Student', 'email': 'demo@mateai.test'}
results = {}

def login(page, base):
    page.goto(base + '/login')
    page.evaluate("([t,u]) => { localStorage.setItem('accessToken', t); localStorage.setItem('user', JSON.stringify(u)); }", [TOKEN, USER])

def do_search(page, base, q, mode='smart'):
    page.goto(base + '/search')
    page.get_by_placeholder('Search your workspace...').fill(q)
    page.get_by_label('Search mode').select_option(mode)
    page.get_by_role('button', name='Search', exact=True).click()
    page.wait_for_selector('.search-results-section h2')
    page.wait_for_timeout(400)

def record(tc, ok, detail):
    results[tc] = {'status': 'Pass' if ok else 'Fail', 'detail': detail}
    print(tc, results[tc]['status'], detail)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1366, 'height': 900})
    base = 'http://127.0.0.1:5055'
    login(page, base)

    already = len(json.load(urllib.request.urlopen(base + '/__demo/feedback')))  # store may hold earlier runs

    # TC-15 + TC-35: complete operation through the UI; AI vs rule labels
    do_search(page, base, 'why do processes get stuck waiting forever')
    cards = page.locator('.workspace-result-card')
    titles = [cards.nth(i).locator('h3').inner_text() for i in range(cards.count())]
    chips = [cards.nth(i).locator('.match-chip').inner_text() for i in range(cards.count())]
    page.screenshot(path=f'{OUT}/S2-smart-results.png', full_page=True)
    record('TC-15', titles[:1] == ['Deadlocks – Lecture 7'], {'titles': titles})
    record('TC-35', 'Keyword match' in chips and any('meaning' in c for c in chips) and page.locator('.ai-legend').is_visible(),
           {'chips': chips, 'legendVisible': page.locator('.ai-legend').is_visible()})

    # TC-37 part 1: reject an AI result ("Not helpful")
    first = cards.first
    first.get_by_role('button', name='Not helpful').click()
    expect(first.locator('.feedback-saved')).to_have_text('Feedback saved')

    # TC-37 part 2: low-confidence suggestion -> confirm
    do_search(page, base, 'running out of RAM')
    panel = page.locator('.ai-review-panel')
    panel_visible = panel.is_visible()
    page.screenshot(path=f'{OUT}/S2-review-panel.png', full_page=True)
    panel.get_by_role('button', name='Yes, relevant').first.click()
    expect(panel.locator('.feedback-saved').first).to_have_text('Confirmed – thank you')
    page.screenshot(path=f'{OUT}/S2-review-confirmed.png', full_page=True)

    # TC-37 part 3: "regenerate" = run again in Keyword-only mode
    do_search(page, base, 'why do processes get stuck waiting forever', mode='keyword')
    kw_chips = [c for c in page.locator('.workspace-result-card .match-chip').all_inner_texts()]
    page.screenshot(path=f'{OUT}/S2-keyword-only.png', full_page=True)
    saved = json.load(urllib.request.urlopen(base + '/__demo/feedback'))[already:]
    record('TC-37', panel_visible and [f['verdict'] for f in saved] == ['not_related', 'confirmed_low_confidence'] and set(kw_chips) == {'Keyword match'},
           {'savedVerdicts': [f['verdict'] for f in saved], 'keywordModeChips': kw_chips,
            'note': 'Edit is not applicable to a retrieval result; accept/reject/regenerate tested'})

    # TC-36: fallback state shown in the UI (server started with --ai-down)
    base2 = 'http://127.0.0.1:5056'
    login(page, base2)
    do_search(page, base2, 'why do processes get stuck waiting forever')
    banner = page.locator('.ai-fallback-banner')
    ok = banner.is_visible() and page.locator('.workspace-result-card').count() > 0
    page.screenshot(path=f'{OUT}/S2b-fallback.png', full_page=True)
    record('TC-36', ok, {'banner': banner.inner_text() if banner.count() else None, 'cards': page.locator('.workspace-result-card').count()})

    # mobile layout check of S2 (390 px), as in Assignment 2
    mobile = browser.new_page(viewport={'width': 390, 'height': 844})
    login(mobile, base)
    do_search(mobile, base, 'why do processes get stuck waiting forever')
    mobile.screenshot(path=f'{OUT}/S2-mobile.png', full_page=True)
    browser.close()

json.dump(results, open(f'{OUT}/ui-test-results.json', 'w'), indent=2)
sys.exit(0 if all(r['status'] == 'Pass' for r in results.values()) else 1)
