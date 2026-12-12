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
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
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
    def view():
        assert page.locator('iframe').count() == 0
        click('Preview selection')
        assert page.locator('iframe').count() == 0
        click('View in 3D')
        page.frame_locator('iframe').locator('canvas').wait_for()
        assert page.locator('iframe').get_attribute('sandbox') == 'allow-scripts'
        return page.frames[1]
    def axe(context):
        if not os.getenv('AXE'):
            return
        context.evaluate(Path(os.environ['AXE']).read_text())
        issues = context.evaluate("""async () => (await axe.run({preload:false,runOnly:{type:'tag',
          values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(x=>[x.id,x.nodes[0].target])""")
        assert not issues, issues

    for path in ['/visit/', '/google/?digitalMe=1', '/?digitalMe=0']:
        page.goto(origin + path)
        page.locator('#screen button').first.wait_for()
        if button('Fill with sample answers').count():
            click('Fill with sample answers')
        assert not button('Digital Me').count()
    assert not any('/digital-me' in url and '/js/' in url for url in requests)
    page.goto(origin + '/visit/?digitalMe=1')
    click('Fill with sample answers')
    click('Edit Sleep')
    page.locator('[name=sleep_hours]').fill('0')
    page.locator('[name=wake_rested][value=false]').locator('..').click()
    click('Review')
    click('Digital Me')
    page.locator(".dm-selection").wait_for()
    assert page.get_by_role('checkbox').count() == 19
    assert not page.locator(':checked').count() and button('Preview selection').is_disabled()
    check(0)
    assert button('Preview selection').is_disabled()
    check(1)
    check(3)
    axe(page)
    frame = view()
    assert frame.evaluate('self.origin') == 'null'
    assert frame.evaluate("""() => [()=>parent.document,()=>localStorage,()=>sessionStorage,
      ()=>indexedDB.open('test')].every(read=>{try{read();return false}catch(e){return e.name==='SecurityError'}})""")
    data = page.evaluate('window.lastProjection')
    assert data['visits'] == [{'label':'Visit 1','answers':{
        'sleep_hours':{'state':'value','value':0},'wake_rested':{'state':'value','value':False}}}]
    assert [q['id'] for q in data['questions']] == ['sleep_hours','wake_rested']
    assert frame.locator('dd strong').all_text_contents() == ['0 hours','No']
    click('Change selection')
    assert frame.is_detached() and page.locator(':checked').count() == 3
    click('Cancel')
    button('Save encrypted check').first.click()
    click('Digital Me')
    page.locator(".dm-selection").wait_for()
    assert not page.locator(':checked').count()
    click('Cancel')
    click('All checks')
    click('New check')
    click('Fill with sample answers')
    click('Edit Sleep')
    page.locator('[name=sleep_hours]').fill('8.5')
    click('Review')
    button('Save encrypted check').first.click()
    click('History')
    click('Digital Me')
    page.locator(".dm-selection").wait_for()
    for index in [1,0,2,3,4,5,9,14,17]:
        check(index)
    frame = view()
    count = len(requests)
    assert frame.locator('dd strong').first.text_content() == '8.5 hours'
    assert frame.locator('dd span').first.text_content() == 'Visit 1 · 0 hours'
    frame.get_by_text('Visit 1', exact=True).click()
    assert frame.locator('dd strong').first.text_content() == '0 hours'
    frame.get_by_text('Visit 2', exact=True).click()
    frame.get_by_role('button', name='Rotate right').press('Enter')
    frame.get_by_role('button', name='Front view').click()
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
    assert count == len(requests)
    assert all(not urlsplit(url).query or urlsplit(url).query.startswith(('digitalMe=','v=')) for url in requests)
    click('History')
    button('Open check 1').wait_for()
    assert frame.is_detached() and not page.locator('iframe').count()
    click('Open check 1')
    click('Choose answers to share')
    assert not page.locator(':checked').count()
    assert not errors, errors
    print('Passed',browser.version,'Review, History, sandbox, selection, reset, keyboard, sizing, local requests only')
    browser.close()
