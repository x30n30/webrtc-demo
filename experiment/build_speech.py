"""Generate development-only mono speech. Install espeakng-loader==0.2.4 and numpy."""
import ctypes as c
import json, wave, hashlib
from pathlib import Path
import numpy as np
import espeakng_loader as loader

root=Path(__file__).resolve().parent
manifest=json.loads((root/'data/manifest.json').read_text())
if not manifest.get('fixture'): raise SystemExit('Refusing to overwrite study recordings')
out=root/'app/assets/speech'
out.mkdir(exist_ok=True)
lib=loader.load_library()
rate=lib.espeak_Initialize(2,0,str(Path(loader.get_data_path()).parent).encode(),0)
if rate<=0: raise RuntimeError('Speech initialisation failed')
chunks=[]
@c.CFUNCTYPE(c.c_int,c.c_void_p,c.c_int,c.c_void_p)
def receive(p,n,_):
    if p and n: chunks.append(c.string_at(p,n*2))
    return 0
lib.espeak_SetSynthCallback(receive)
records={}
def speak(name,slot,text):
    voice={'L':'en-us+m3','C':'en+f3','R':'en+m1'}[slot]
    chunks.clear()
    if lib.espeak_SetVoiceByName(voice.encode()): raise RuntimeError(voice)
    lib.espeak_SetParameter(1,151,0)
    data=text.encode()
    if lib.espeak_Synth(data,len(data)+1,0,1,0,1,None,None):raise RuntimeError(text)
    samples=np.frombuffer(b''.join(chunks),dtype='<i2').astype(float)
    if not len(samples) or np.max(abs(samples))==0:raise ValueError(name)
    samples*=min(1800/np.sqrt(np.mean(samples**2)),28500/np.max(abs(samples)))
    path=out/(name+'.wav')
    with wave.open(str(path),'wb') as f:
        f.setparams((1,2,rate,0,'NONE','not compressed'))
        f.writeframes(samples.astype('<i2').tobytes())
    records[name]=dict(text=text,voice=voice,seconds=len(samples)/rate,sha256=hashlib.sha256(path.read_bytes()).hexdigest())
for clip in json.loads((root/'data/scripts.json').read_text()):
    for i,u in enumerate(clip['utterances']):
        speak(f"clip_{clip['clip']}_utt_{i}",u['speaker'],u['text'])
for i,line in enumerate(['This is a practice round. Listen to the speakers and check that the volume is comfortable.', 'You can take a break whenever you need one. Your answers during practice will not be recorded.']):
    speak('practice_scene_utt_'+str(i),'LC'[i],line)
for i,line in enumerate(['On Saturday morning the first train leaves the station at eight. The next one departs about thirty minutes later.', 'Please turn your head gently to one side while I keep talking. The train stops at three stations before it reaches the coast.']):
    speak('scene_rating_utt_'+str(i),'C',line)
(out/'speech.json').write_text(json.dumps(records,indent=2))
print(rate,len(records),sum(r['seconds'] for r in records.values()))
