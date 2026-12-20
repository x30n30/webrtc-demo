"""Run from repository root with Python Playwright. Isolated synthetic session only."""
import os,subprocess,sys,json,time,tempfile,shutil,pathlib
from playwright.sync_api import sync_playwright
tmp=tempfile.TemporaryDirectory()
root=pathlib.Path(tmp.name)
for f in ['app','data','server.py']:
 src=pathlib.Path('experiment')/f
 if src.is_dir():shutil.copytree(src,root/f)
 else:shutil.copy(src,root/f)
s=subprocess.Popen([sys.executable,str(root/'server.py'),'7392'],stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROME'),args=['--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
  p=b.new_page();p.set_default_timeout(8000)
  errors=[];external=[]
  p.on('pageerror',lambda e: errors.append(str(e)))
  p.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
  def route(r):
   if r.request.url.startswith('http://127.0.0.1:7392/'): r.continue_()
   else:external.append(r.request.url);r.abort()
  p.route('**/*',route);p.goto('http://127.0.0.1:7392/')
  def fixtures():p.evaluate("""()=>{if(typeof FaceMesh!=='function')throw Error('Missing local bundle');
   window.FaceMesh=class{setOptions(){} onResults(f){this.cb=f} async initialize(){} async send(){const a=Array.from({length:468},()=>({x:.5}));a[33].x=a[234].x=.3;a[263].x=a[454].x=.7;this.cb({multiFaceLandmarks:[a]})}}
   window.obs=[]; const create=AudioEngine.prototype.createSource;
   AudioEngine.prototype.createSource=function(...args){let src=create.apply(this,args);src.playbackRate.value=16;
   obs.push([this._mode,this._convolver?.buffer?.duration||0]);return src};
   StimuliManager.prototype._pause=()=>new Promise(r=>setTimeout(r,10))}""")
  fixtures()
  def click(x):p.locator(x).first.click()
  p.fill('#p-code','P05');click('#btn-start')
  for phase,btn in [('consent','consent'),('equipment','eq-ok')]:
   p.wait_for_selector('#screen-'+phase+':visible')
   p.eval_on_selector_all('#screen-'+phase+' input[type=checkbox]','xs=>xs.forEach(x=>x.click())')
   click('#btn-'+btn)
  click('#btn-webcam-ok');p.wait_for_function('!!app._tracker._lastLandmarks');click('button[onclick="app.calibrate()"]');click('#btn-cal-ok')
  click('button[onclick="app.startPractice()"]');click('#practice-done button')
  for i in range(3):
   click('#screen-pre-round button');p.wait_for_selector('#screen-scene-q:visible')
   assert p.locator('#screen-scene-q input:checked').count()==0
   p.evaluate("""()=>{const seen=new Set();for(const x of document.querySelectorAll('#screen-scene-q input[type=radio]'))if(!seen.has(x.name)){x.click();seen.add(x.name)}}""")
   click('#btn-scene-q-ok');p.wait_for_selector('#screen-attribution-q:not(.hidden) #q5_L',state='attached')
   p.evaluate("()=>{for(let i=0;i<6;i++)document.getElementById('q'+i+'_L').click()}")
   click('#btn-attr-q-ok')
   if i==0 and os.getenv('CHECK_RECOVERY'):
    p.wait_for_selector('#screen-break:visible')
    original=p.evaluate('app.session._session.session_id')
    first=p.evaluate('obs')
    p.on('dialog',lambda dialog:dialog.accept())
    p.reload();fixtures();click('#recovery-notice button')
    p.wait_for_selector('#screen-equipment:visible')
    p.eval_on_selector_all('#screen-equipment input[type=checkbox]','xs=>xs.forEach(x=>x.click())')
    click('#btn-eq-ok');click('#btn-webcam-ok');p.wait_for_function('!!app._tracker._lastLandmarks')
    click('button[onclick="app.calibrate()"]');click('#btn-cal-ok')
    assert original==p.evaluate('app.session._session.session_id')
    print('Recovered original ID after first round')
    continue
   if i<2:click('#screen-break button')
  p.evaluate("""()=>['pref-round','pref-webcam'].forEach(n=>document.getElementsByName(n)[0].click())""")
  click('#btn-pref-ok');click('#screen-debrief button');p.wait_for_selector('#screen-complete:visible');p.wait_for_timeout(450)
  obs=(first if os.getenv('CHECK_RECOVERY') else [])+p.evaluate('obs');print('mode and IR seconds:',obs)
  assert len(obs)==26 and sum(m=='C' for m,t in obs)==8 and all(abs(t-(.04 if m=='C' else 0))<.001 for m,t in obs)
  completed=[d for f in (root/'exports').glob('*.json') if (d:=json.loads(f.read_text())).get('completion_state')=='complete']
  assert len(completed)==1 and len(list((root/"exports").glob("P05*.json")))==1
  d=completed[0];assert d['is_fixture'] and d['tracking']['calibrated'] and len(d['rounds'])==3 and sum(len(r['attribution']['questions']) for r in d['rounds'])==18
  with p.expect_download() as dl:p.evaluate('app.exportData()')
  assert len(dl.value.path().read_text().splitlines())==4
  print('PASS synthetic P05, 3 rounds, 18 responses, JSON and CSV, no external requests')
  assert not errors and not external
  b.close()
finally:
 print('errors',errors,'external',external)
 s.terminate();s.wait()
