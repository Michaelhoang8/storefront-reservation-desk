"""Actual browser tests and recorded local demonstration; no real transactions."""
import argparse
from datetime import datetime,timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--browser',default='msedge');parser.add_argument('--no-record',action='store_true');args=parser.parse_args()
    shots=ROOT/'runtime/pictures';shots.mkdir(parents=True,exist_ok=True)
    recordings=ROOT/'runtime';recordings.mkdir(parents=True,exist_ok=True)
    checks=[];errors=[];captures=[]
    with tempfile.TemporaryDirectory() as temporary:
        temp=Path(temporary);db=temp/'test.sqlite'
        env={**os.environ,'PORT':'8774','DB_PATH':str(db),'HOLD_MS':'180000'}
        service=subprocess.Popen(['node','server/server.mjs'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            for _ in range(80):
                try:
                    with urlopen('http://127.0.0.1:8774/api/catalog',timeout=1) as result:
                        if result.status==200:break
                except OSError:time.sleep(.1)
            else:raise RuntimeError('Local service failed to start')
            with sync_playwright() as pw:
                browser=pw.chromium.launch(**({'channel':args.browser} if args.browser!='chromium' else {}),headless=True)
                context=browser.new_context(viewport={'width':1440,'height':1120},**({} if args.no_record else {'record_video_dir':str(temp/'video'),'record_video_size':{'width':1440,'height':1120}}))
                page=context.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
                page.goto('http://127.0.0.1:8774',wait_until='networkidle')
                def capture(name):
                    if args.no_record:return
                    page.screenshot(path=str(shots/name),full_page=page.locator('dialog[open]').count()==0,animations='disabled');captures.append(name)
                def pause(ms=1000):
                    if not args.no_record:page.wait_for_timeout(ms)
                expect(page.locator('.book-card')).to_have_count(8);checks.append('Eight source-backed book titles render');capture('catalog.png');pause(1400)
                page.get_by_label('Search titles or authors').fill('Mary Shelley');expect(page.locator('.book-card')).to_have_count(1);checks.append('Search matches the source author');pause(700)
                page.get_by_label('Search titles or authors').fill('');page.get_by_role('button',name='Gothic',exact=True).click();expect(page.locator('.book-card')).to_have_count(2);checks.append('Category filter selects two configured titles');page.get_by_role('button',name='All books',exact=True).click()
                page.get_by_role('button',name='View Pride and Prejudice',exact=True).click();expect(page.locator('.detail-dialog')).to_be_visible();expect(page.locator('.also li')).to_have_count(4);checks.append('The details name four books loved by the same readers');capture('book-details.png');pause(1000)
                page.keyboard.press('Escape');expect(page.locator('.detail-dialog')).not_to_be_visible();checks.append('Escape closes native dialog and restores browsing')
                page.get_by_role('button',name='View Pride and Prejudice',exact=True).click();page.locator('.quantity select').select_option('2');page.get_by_role('button',name='Hold for three minutes',exact=True).click()
                expect(page.locator('.subtotal strong')).to_have_text('$36.00');expect(page.locator('.hold-time')).to_have_text(__import__('re').compile(r'^[0-3]:[0-5]\d$'));checks.append('Two held copies produce an authoritative CAD36 subtotal');capture('reserved-bag.png');pause(1400)
                page.get_by_role('button',name='Close bag',exact=True).click()
                # A second customer sees the last copy before the first customer reserves it.
                other_context=browser.new_context();other=other_context.new_page();other.goto('http://127.0.0.1:8774',wait_until='networkidle')
                page.locator('.book-card').filter(has_text='Frankenstein').get_by_role('button',name='Hold one').click()
                expect(page.locator('.subtotal strong')).to_have_text('$58.00')
                other.locator('.book-card').filter(has_text='Frankenstein').get_by_role('button',name='Hold one').click()
                expect(other.get_by_role('alert')).to_contain_text('Somebody else has the last');expect(other.locator('.book-card').filter(has_text='Frankenstein').get_by_role('button',name='Hold one')).to_be_disabled();checks.append('A stale second customer receives a stock conflict and refreshed unavailability');other_context.close()
                capture('two-title-bag.png');pause(1000)
                # Process checkout at the server, then deliberately lose only its response.
                requests=[];created=[]
                def drop_once(route):
                    requests.append(route.request.post_data_json)
                    response=route.fetch();created.append(response.json());route.abort('failed')
                page.route('**/api/checkout',drop_once)
                page.get_by_role('button',name='Buy them, for pretend',exact=True).click()
                expect(page.get_by_role('button',name='Ask again',exact=True)).to_be_enabled();expect(page.get_by_role('alert')).to_contain_text('got lost on the way back');checks.append('Lost checkout response leaves a recoverable pending confirmation');capture('confirmation-recovery.png');pause(1600)
                page.unroute('**/api/checkout',drop_once)
                page.reload(wait_until='networkidle');page.get_by_role('button',name='Bag 0',exact=True).click();expect(page.get_by_role('button',name='Ask again',exact=True)).to_be_enabled();checks.append('Pending reviewed request survives a page reload')
                replay=[]
                page.on('request',lambda req:replay.append(req.post_data_json) if req.url.endswith('/api/checkout') and req.method=='POST' else None)
                page.get_by_role('button',name='Ask again',exact=True).click();expect(page.locator('.confirmation h3')).to_have_text('All done')
                assert replay[0]==requests[0],'Retry changed the original reviewed payload or key'
                expect(page.locator('.order-id')).to_have_text(created[0]['id']);checks.append('Retry sends the identical key and reviewed payload and recovers the original order');capture('order-confirmation.png');pause(1700)
                with sqlite3.connect(db) as connection:
                    assert connection.execute('SELECT COUNT(*) FROM orders').fetchone()[0]==1
                    stock=dict(connection.execute("SELECT id,stock FROM products WHERE id IN ('pride-prejudice','frankenstein')"))
                    assert stock=={'pride-prejudice':2,'frankenstein':0}
                    assert connection.execute('SELECT SUM(reserved) FROM products').fetchone()[0]==0
                connection.close()
                checks.append('Response-loss recovery created one order and deducted stock only once')
                page.get_by_role('button',name='Back to the books',exact=True).click();expect(page.locator('.bag-button span')).to_have_text('0');checks.append('Confirmed order clears the held bag')
                video=page.video;context.close()
                if not args.no_record:video_path=video.path()
                mobile_context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,reduced_motion='reduce');mobile=mobile_context.new_page();mobile.on('pageerror',lambda error:errors.append(str(error)));mobile.goto('http://127.0.0.1:8774',wait_until='networkidle')
                assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth'),'Mobile catalog overflows'
                if not args.no_record:mobile.screenshot(path=str(shots/'mobile-catalog.png'),full_page=True,animations='disabled');captures.append('mobile-catalog.png')
                mobile.get_by_role('button',name='View Little Women',exact=True).click();expect(mobile.locator('.detail-dialog')).to_be_visible();mobile.get_by_role('button',name='Hold for three minutes',exact=True).click();expect(mobile.locator('.subtotal strong')).to_have_text('$21.00');checks.append('390px mobile layout supports product detail and reservation without horizontal page overflow')
                mobile.get_by_role('button',name='Put back',exact=True).click();expect(mobile.locator('.bag-empty h3')).to_have_text('Nothing in here yet');checks.append('Removal releases a reservation and updates the mobile bag')
                mobile_context.close()
                # The reading page: closed to the outside, works by keyboard, and fits a phone.
                problems=[];reader=browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce')
                reader.on('pageerror',lambda error:problems.append(str(error)));reader.on('console',lambda line:problems.append(line.text) if line.type=='error' else None)
                reader.goto('http://127.0.0.1:8774/next');expect(reader.locator('#count')).to_have_text('You loved 3')
                while reader.locator('#pile button').count():reader.locator('#pile button').first.click()
                reader.get_by_label('Find a book').fill('jane eyre');reader.keyboard.press('Enter')
                expect(reader.locator('#count')).to_have_text('You loved one');expect(reader.locator('#next .cover')).to_have_count(5);expect(reader.locator('#next')).to_contain_text('Because you loved Jane Eyre')
                assert reader.evaluate('document.documentElement.scrollWidth<=innerWidth'),'The reading page overflows'
                assert not problems,problems
                reader.close();checks.append('The reading page finds a book by keyboard, suggests five and loads nothing from outside')
                browser.close()
                if not args.no_record:subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(video_path),'-c:v','libx264','-preset','fast','-crf','24','-pix_fmt','yuv420p','-movflags','+faststart',str(recordings/'walkthrough.mp4')],check=True)
        finally:
            service.terminate();service.wait(timeout=10)
    assert not errors,errors
    evidence={'verified_at_utc':datetime.now(timezone.utc).isoformat(),'browser':args.browser,'checks_passed':len(checks),'checks':checks,'page_errors':errors,'expected_network_failure':'One checkout response deliberately dropped after the server committed; retry recovered the same order.',
              'recording_disclosure':'Actual automated browser walkthrough of a local demo. Book metadata is real; prices, inventory and transactions are test fixtures. No payment was collected.',
              'screenshots':[{'file':name,'sha256':hashlib.sha256((shots/name).read_bytes()).hexdigest()} for name in captures]}
    if not args.no_record:(ROOT/'runtime/browser-checks.json').write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'checks_passed':len(checks),'screenshots':len(captures),'page_errors':errors}))

if __name__=='__main__':main()
