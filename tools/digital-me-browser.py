"""Rehearse the actual visit with Python Playwright. Serve only local files in memory."""
from pathlib import Path
from urllib.parse import urlsplit
import os
from playwright.sync_api import sync_playwright

site = (Path(__file__).resolve().parents[1] / os.getenv('SITE_DIR', 'site')).resolve()
origin = 'http://127.0.0.1:8080'
requests, errors = [], []

def local(route):
    url = urlsplit(route.request.url)
    requests.append(route.request.url)
    path = (site / url.path.lstrip('/')).resolve()
    if path.is_dir():
        path /= 'index.html'
    if (url.netloc != '127.0.0.1:8080' or url.scheme != 'http' or
            not path.is_relative_to(site) or not path.is_file() or route.request.method != 'GET'):
        errors.append('Unexpected request')
        return route.abort()
    route.fulfill(path=path, content_type='text/javascript' if path.suffix in ['.mjs','.js'] else None)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':1366,'height':1050}, reduced_motion='reduce')
    page.set_default_timeout(5000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.route('**/*', local)
    page.add_init_script("""if (window === top) {
      const send = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (message, ...rest) {
        if (message?.version) window.lastProjection = message;
        return send.call(this, message, ...rest);
      };
    }""")
    def button(name):
        return page.get_by_role('button', name=name, exact=True)
    def click(name):
        button(name).click()
    def check(index):
        page.get_by_role('checkbox').nth(index).check()
    def frame_ready():
        page.frame_locator('iframe').locator('#world canvas').wait_for()
        assert page.locator('iframe').get_attribute('sandbox') == 'allow-scripts'
        # The frame of the iframe on the page now, not page.frames[1]: a frame removed a moment ago (the adaptive
        # check-in's viewer) can still be listed.
        return page.locator('iframe').element_handle().content_frame()
    def open_dm():
        # Digital Me opens straight into the viewer with every visit and question (Dinis, 13 Dec 2026).
        assert page.locator('iframe').count() == 0
        click('Digital Me')
        assert not page.locator('.dm-selection').count()
        return frame_ready()
    def view():
        assert page.locator('iframe').count() == 0
        click('Show in Digital Me')
        return frame_ready()
    def only(indexes):
        boxes = page.get_by_role('checkbox')
        for i in range(boxes.count()):
            boxes.nth(i).set_checked(i in indexes)
    def mode(frame, name):
        frame.locator('.toolbar [data-mode="' + name + '"]').click()
        frame.locator('.shell[data-mode="' + name + '"]').wait_for()
        assert not frame.locator('[data-action="edit"], [data-action="add"], [data-action="notes"], [data-sample]').count()
    def reading(frame, value, unit=None):
        assert frame.locator('.reading strong').text_content() == value
        assert frame.locator('.reading span').all_text_contents() == ([unit] if unit else [])
    def text_table(frame, projection):
        mode(frame, 'text')
        visits = projection['visits'][::-1]
        assert frame.locator('.textview thead th').all_text_contents() == ['Question'] + [v['label'] for v in visits]
        rows = frame.locator('.textview tbody tr')
        assert rows.count() == len(projection['questions'])
        def formatted(q, a):
            if a['state'] != 'value':
                return a['state'].capitalize()
            value = a['value']
            if q['type'] == 'boolean':
                return 'Yes' if value else 'No'
            if q['type'] == 'choice':
                return next(o['label'] for o in q['options'] if o['value'] == value)
            if q['type'] == 'scale':
                return f"{value} / {q['max']}"
            return f"{value:,} {q['unit']}".strip()
        for index, question in enumerate(projection['questions']):
            row = rows.nth(index)
            assert row.locator('th').text_content() == question['text']
            assert row.locator('td').all_text_contents() == [
                formatted(question, v['answers'][question['id']]) for v in visits]
    def gone(frame):
        # A heavier renderer can take a moment to tear down after the host removes the frame.
        for _ in range(50):
            if frame.is_detached():
                return True
            page.wait_for_timeout(100)
        return False
    def targets(frame, width):
        # Every visible control is at least 44 by 44 CSS pixels. Visit stops and history bars may be narrower in a
        # long series (Previous, Next, Compare and the arrow keys are their 44px equivalents); figure labels get a
        # 44px hit area from ::after.
        small = frame.evaluate("""() => {
          const root = document.querySelector('.dm-mount').shadowRoot, out = [];
          for (const el of root.querySelectorAll('button,select,input')) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
            if (el.classList.contains('annotation')) {
              if (getComputedStyle(el, '::after').height !== '44px') out.push('annotation');
              continue;
            }
            const narrowOk = el.closest('.stops,.sparks,.dh-track');
            if (r.height < 43.5 || (!narrowOk && r.width < 43.5))
              out.push((el.dataset.action || el.dataset.mode || el.id || el.className || el.localName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
          }
          return out;
        }""")
        assert not small, (width, small)
    def axe(context):
        if not os.getenv('AXE'):
            return
        context.evaluate(Path(os.environ['AXE']).read_text())
        issues = context.evaluate("""async () => (await axe.run({preload:false,runOnly:{type:'tag',
          values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(x=>[x.id,x.nodes[0].target])""")
        assert not issues, issues

    for path in ['/visit/?digitalMe=0', '/google/?digitalMe=1']:
        page.goto(origin + path)
        page.locator('#screen button').first.wait_for()
        if button('Fill with sample answers').count():
            click('Fill with sample answers')
        assert not button('Digital Me').count()
    assert not any('/digital-me' in url and '/js/' in url for url in requests)
    page.goto(origin + '/visit/')
    click('Fill with sample answers')
    click('Edit Sleep')
    page.locator('[name=sleep_hours]').fill('0')
    page.locator('[name=wake_rested][value=false]').locator('..').click()
    click('Review')
    frame = open_dm()
    data = page.evaluate('window.lastProjection')
    assert len(data['visits']) == 1 and len(data['questions']) == 18
    assert data['visits'][0]['answers']['sleep_hours'] == {'state':'value','value':0}
    reading(frame, '0', 'hours')
    if os.getenv('SHOT_DIRECT'):
        page.wait_for_timeout(600)
        page.screenshot(path=os.environ['SHOT_DIRECT'])
    click('Change selection')
    assert gone(frame)
    page.locator('.dm-selection').wait_for()
    assert page.get_by_role('checkbox').count() == 19 and page.locator(':checked').count() == 19
    only({0})
    assert button('Show in Digital Me').is_disabled()
    only({0, 1, 3})
    axe(page)
    frame = view()
    assert frame.evaluate('self.origin') == 'null'
    assert frame.evaluate("""() => [()=>parent.document,()=>localStorage,()=>sessionStorage,
      ()=>indexedDB.open('test')].every(read=>{try{read();return false}catch(e){return e.name==='SecurityError'}})""")
    data = page.evaluate('window.lastProjection')
    assert data['visits'] == [{'label':'Visit 1','answers':{
        'sleep_hours':{'state':'value','value':0},'wake_rested':{'state':'value','value':False}}}]
    assert [q['id'] for q in data['questions']] == ['sleep_hours','wake_rested']
    reading(frame, '0', 'hours')
    frame.locator('#question').select_option('1')
    reading(frame, 'No')
    text_table(frame, data)
    axe(frame)
    click('Change selection')
    assert gone(frame) and page.locator(':checked').count() == 3
    frame = view()
    assert len(page.evaluate('window.lastProjection')['questions']) == 2
    click('Close Digital Me')
    assert gone(frame)
    button('Save encrypted check').first.click()
    frame = open_dm()
    assert len(page.evaluate('window.lastProjection')['questions']) == 18
    click('Close Digital Me')
    assert gone(frame)
    click('All checks')
    click('New check')
    click('Fill with sample answers')
    click('Edit Sleep')
    page.locator('[name=sleep_hours]').fill('8.5')
    click('Review')
    button('Save encrypted check').first.click()
    click('History')
    frame = open_dm()
    assert len(page.evaluate('window.lastProjection')['visits']) == 2
    click('Change selection')
    assert gone(frame)
    only({1,0,2,3,4,5,9,14,17})
    frame = view()
    count = len(requests)
    data = page.evaluate('window.lastProjection')
    assert len(data['visits']) == 2 and len(data['questions']) == 7
    reading(frame, '8.5', 'hours')
    assert frame.locator('.versus span').text_content() == 'Visit 1 · 0 hours'
    assert frame.locator('.versus b').text_content() == '+8.5'
    frame.locator('[data-stop="0"]').click()
    reading(frame, '0', 'hours')
    assert not frame.locator('.versus').count()
    frame.locator('[data-stop="0"]').press('ArrowRight')
    reading(frame, '8.5', 'hours')
    text_table(frame, data)
    mode(frame, 'timeline')
    frame.locator('.dm-history .dh-entry').first.click()
    reading(frame, '0', 'hours')
    frame.locator('.dm-history .dh-entry').last.click()
    reading(frame, '8.5', 'hours')
    for presentation in ['graph', 'observatory', 'hologram', 'human']:
        mode(frame, presentation)
        assert frame.locator('#world canvas').is_visible()
        reading(frame, '8.5', 'hours')
        assert frame.locator('.versus span').text_content() == 'Visit 1 · 0 hours'
    frame.get_by_role('button', name='Turn to the opposite side').press('Enter')
    frame.get_by_role('button', name='Reset camera').click()
    axe(frame)
    axe(page)
    for width in [320,390,820,1180,1366]:
        page.set_viewport_size({'width':width, 'height':1050})
        page.wait_for_timeout(160)
        for context in [page,frame]:
            assert context.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
        assert frame.evaluate('document.body.scrollHeight <= innerHeight + 1'), width
        if os.getenv('CAPTURE') and width in [390,1366]:
            page.screenshot(path=os.environ['CAPTURE']+str(width)+'.png',full_page=True)
    # The selected question, visit, mode and comparison survive every resize.
    page.wait_for_timeout(200)
    reading(frame, '8.5', 'hours')
    assert frame.locator('.shell').get_attribute('data-mode') == 'human'
    assert frame.locator('.versus span').text_content() == 'Visit 1 · 0 hours'
    # The large view lists the topic's questions apart from their observations; a row selects its question.
    rows = frame.locator('.topic-list [data-topicq]')
    if rows.count():
        assert frame.locator('.topic-list .tl-head span').all_text_contents() == ['Question', 'Observation']
        assert frame.locator('.topic-list [aria-pressed=true]').count() == 1
        last = rows.last
        last.click()
        assert frame.locator('#question').input_value() == last.get_attribute('data-topicq')
        rows.first.click()
    for width in [390, 1366]:
        page.set_viewport_size({'width':width, 'height':1050})
        page.wait_for_timeout(160)
        targets(frame, width)
    # Compact: 44px controls, no second scroll region, the same answer.
    frame.locator('.actions [data-action=studio]').click()
    frame.locator('.choice [data-size=Compact]').click()
    for width in [390, 768, 820, 1366]:
        page.set_viewport_size({'width':width, 'height':1050})
        page.wait_for_timeout(160)
        assert frame.locator('.shell').get_attribute('data-size') == 'Compact'
        reading(frame, '8.5', 'hours')
        targets(frame, width)
        assert frame.evaluate("""() => [...document.querySelector('.dm-mount').shadowRoot.querySelectorAll('.details,.panel')]
          .every(el => el.scrollHeight <= el.clientHeight + 1 || getComputedStyle(el).overflowY === 'visible')"""), width
        assert not frame.locator('.topic-list').count()
        assert frame.evaluate('document.body.scrollHeight <= innerHeight + 1'), width
    axe(frame)
    # Focus from Timeline: say why the figure appears, then bring Timeline back with the same visit and question.
    frame.locator('.actions [data-action=studio]').click()
    frame.locator('.choice [data-size=Full]').click()
    mode(frame, 'timeline')
    frame.locator('.dm-history .dh-entry').first.click()
    question = frame.locator('#question').input_value()
    frame.locator('.actions [data-action=studio]').click()
    frame.locator('.choice [data-size=Focus]').click()
    frame.locator('.shell[data-mode=human][data-size=Focus]').wait_for()
    assert 'Timeline returns' in frame.locator('#status').text_content()
    frame.locator('[data-action=wide]').click()
    frame.locator('.shell[data-mode=timeline][data-size=Full]').wait_for()
    reading(frame, '0', 'hours')
    assert frame.locator('#question').input_value() == question
    frame.locator('.dm-history .dh-entry').last.click()
    mode(frame, 'human')
    assert count == len(requests)
    assert all(not urlsplit(url).query or urlsplit(url).query.startswith(('digitalMe=','v=')) for url in requests)
    click('History')
    button('Open check 1').wait_for()
    assert gone(frame) and not page.locator('iframe').count()
    click('Open check 1')
    click('Choose answers to share')
    assert not page.locator(':checked').count()
    assert not errors, errors
    print('Passed',browser.version,'Review, History, sandbox, selection, reset, keyboard, sizing, local requests only')
    browser.close()
