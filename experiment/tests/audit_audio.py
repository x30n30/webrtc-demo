"""Install Python Playwright and run after setup_assets.py, from repo root."""
import os,subprocess,sys
from playwright.sync_api import sync_playwright
s=subprocess.Popen([sys.executable,'experiment/server.py','7393'],stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('CHROME'))
  p=b.new_page()
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith('http://127.0.0.1:7393/') else r.abort())
  p.goto('http://127.0.0.1:7393')
  print(p.evaluate("""async()=>{
    window.AudioContext=class extends OfflineAudioContext{constructor(){super(2,22050,44100)}};
    async function render(mode,slot,ms){
      const e=new AudioEngine({mode});await e.init();
      if(mode==='C')await e.loadIR('/assets/ir_'+ms+'ms.wav');
      e.setSlot(slot);
      const c=e._ctx,buf=c.createBuffer(1,44100/4,44100),x=buf.getChannelData(0);
      for(let i=2205;i<8820;i++)x[i]=.2*Math.sin(i*.27);
      e.createSource(buf).start();const a=await c.startRendering();
      return [0,1].map(k=>{const y=a.getChannelData(k);
        return {rms:Math.sqrt(y.reduce((s,v)=>s+v*v,0)/y.length),tail:Math.max(...y.slice(9610).map(Math.abs)),peak:Math.max(...y.map(Math.abs))}});
    }
    const a=await render('A','L'),l=await render('B','L'),r=await render('B','R'),c=await render('C','L',40),d=await render('C','L',80);
    return {a,l,r,c,d};
  }"""))
  b.close()
finally:s.terminate();s.wait()
