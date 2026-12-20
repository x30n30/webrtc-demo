"""Run from repository root with Python Playwright. Isolated synthetic session only."""
import os,subprocess,sys,json,time,tempfile,shutil,pathlib
from playwright.sync_api import sync_playwright
tmp=tempfile.TemporaryDirectory()
root=pathlib.Path(tmp.name)
for f in ['app','data','server.py']:
 src=pathlib.Path('experiment')/f
 if src.is_dir():shutil.copytree(src,root/f)
 else:shutil.copy(src,root/f)
s=subprocess.Popen([sys.executable,str(root/'server.py'),'7395'],stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROME'),args=['--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
  p=b.new_page();p.set_default_timeout(8000)
  errors=[];external=[]
  p.on('pageerror',lambda e: errors.append(str(e)))
  p.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
  def route(r):
   if r.request.url.startswith('http://127.0.0.1:7395/'): r.continue_()
   else:external.append(r.request.url);r.abort()
  p.route('**/*',route);p.goto('http://127.0.0.1:7395/')
  def fixtures():p.evaluate("""()=>{if(typeof FaceMesh!=='function')throw Error('Missing local bundle');
   window.FaceMesh=class{setOptions(){} onResults(f){this.cb=f} async initialize(){} async send(){const a=Array.from({length:468},()=>({x:.5}));a[33].x=a[234].x=.3;a[263].x=a[454].x=.7;this.cb({multiFaceLandmarks:[a]})}}
   window.obs=[]; const create=AudioEngine.prototype.createSource;
   AudioEngine.prototype.createSource=function(...args){let src=create.apply(this,args);src.playbackRate.value=16;
   obs.push([this._mode,this._convolver?.buffer?.duration||0]);return src};
   StimuliManager.prototype._pause=()=>new Promise(r=>setTimeout(r,10))}""")
  fixtures()
  def click(x):p.locator(x).first.click()
  p.on('dialog',lambda dialog:dialog.accept())
  def capture(name):
   if os.getenv('CAPTURE_DIR'):p.screenshot(path=str(pathlib.Path(os.environ['CAPTURE_DIR'])/(name+'.png')),full_page=True)
  def reopen():
   p.reload(); fixtures(); click('#recovery-notice button')
   p.wait_for_selector('#screen-equipment:visible')
   p.eval_on_selector_all('#screen-equipment input[type=checkbox]','xs=>xs.forEach(x=>x.click())')
   click('#btn-eq-ok');click('#btn-webcam-ok');p.wait_for_function('!!app._tracker._lastLandmarks')
   click('button[onclick="app.calibrate()"]');click('#btn-cal-ok')
  capture('welcome')
  click('details summary')
  windows=[]
  for key in 'LCR':
   with p.expect_popup() as popup: click('#display-'+key)
   windows.append(popup.value)
  assert len(windows)==3
  p.fill('#p-code','P05');click('#btn-start')
  for phase,btn in [('consent','consent'),('equipment','eq-ok')]:
   p.wait_for_selector('#screen-'+phase+':visible')
   p.eval_on_selector_all('#screen-'+phase+' input[type=checkbox]','xs=>xs.forEach(x=>x.click())')
   click('#btn-'+btn)
  click('#btn-webcam-ok');p.wait_for_function('!!app._tracker._lastLandmarks');click('button[onclick="app.calibrate()"]');click('#btn-cal-ok')
  click('button[onclick="app.startPractice()"]');click('#practice-done button')
  full=[]
  for i in range(3):
   click('#screen-pre-round button')
   if i==0:
    p.wait_for_function("obs.length>=3")
    assert p.evaluate("app.session._session.display_mode")== 'three_windows'
    assert all(w.locator('canvas').count()==1 for w in windows)
    print('Three child windows present')
   if i==1:
    p.wait_for_function("obs.length>=1")
    capture('listening')
   p.wait_for_selector('#screen-scene-q:visible')
   assert p.locator('#screen-scene-q input:checked').count()==0
   if i==0:
    p.evaluate("document.getElementById('ext_5').click()")
    assert p.evaluate("loadPartialSession().rounds[0]._draft.choices.ext")=='5'
    full+=p.evaluate('obs')
    reopen()
    p.wait_for_selector('#screen-scene-q:visible')
    assert p.is_checked('#ext_5')
    capture('rating')
    print('Recovered rating 5 before submission')
   p.evaluate("""()=>{const seen=new Set();for(const x of document.querySelectorAll('#screen-scene-q input[type=radio]'))if(!seen.has(x.name)){x.click();seen.add(x.name)}}""")
   click('#btn-scene-q-ok');p.wait_for_selector('#screen-attribution-q:not(.hidden) #q5_L',state='attached')
   p.evaluate("()=>{for(let i=0;i<6;i++)document.getElementById('q'+i+'_L').click()}")
   if i==0:
    p.evaluate("document.getElementById('q0_MISSED').click();document.getElementById('q1_U').click()")
    full+=p.evaluate('obs')
    reopen()
    p.wait_for_selector('#screen-attribution-q:visible')
    assert p.is_checked('#q0_MISSED') and p.is_checked('#q1_U')
    capture('questions')
    print('Recovered skip and unsure separately')
   click('#btn-attr-q-ok')
   if i<2:click('#screen-break button')
  p.evaluate("""()=>['pref-round','pref-webcam'].forEach(n=>document.getElementsByName(n)[0].click())""")
  click('#btn-pref-ok');click('#screen-debrief button');p.wait_for_selector('#screen-complete:visible');p.wait_for_timeout(450)
  obs=full+p.evaluate('obs');print('mode and IR seconds:',obs)
  assert len(obs)==26 and sum(m=='C' for m,t in obs)==8 and all(abs(t-(.04 if m=='C' else 0))<.001 for m,t in obs)
  completed=[d for f in (root/'exports').glob('*.json') if (d:=json.loads(f.read_text())).get('completion_state')=='complete']
  assert len(completed)==1 and len(list((root/"exports").glob("P05*.json")))==1
  d=completed[0];assert d['is_fixture'] and d['tracking']['calibrated'] and len(d['rounds'])==3 and sum(len(r['attribution']['questions']) for r in d['rounds'])==18
  assert sorted(r['rating_scene']['target_direction'] for r in d['rounds'])==['Centre','Left','Right']
  assert [q['response'] for q in d['rounds'][0]['attribution']['questions']][:2]==['MISSED','U']
  capture('complete')
  with p.expect_download() as dl:p.evaluate('app.exportData()')
  assert len(dl.value.path().read_text().splitlines())==4
  print('PASS synthetic P05, 3 rounds, 18 responses, JSON and CSV, no external requests')
  assert not errors and not external
  b.close()
finally:
 print('errors',errors,'external',external)
 s.terminate();s.wait()
