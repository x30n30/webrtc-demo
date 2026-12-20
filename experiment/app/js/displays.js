// The controller is the sole audio source. Each optional window is a visual sink.
const displayPanel = {
  windows: new Map(),
  install() {
    const box=document.createElement('details');
    box.innerHTML='<summary>Optional display setup</summary><p>Open each window separately and drag it to its display. Keep the controller visible.</p>';
    for(const [key,label] of Object.entries({L:'Left',C:'Centre',R:'Right'})){
      const button=document.createElement('button');
      button.type='button';button.className='btn btn-ghost';button.textContent=label;
      button.id='display-'+key;
      button.onclick=()=>{
        const w=window.open('','spatialDisplay'+key,'popup,width=640,height=600');
        if(!w){button.textContent=label+' · pop-up blocked';return;}
        const d=w.document;d.title='Listening study · '+label;
        d.body.style.cssText='background:#101827;margin:0;display:grid;place-items:center;height:100vh';
        const canvas=d.createElement('canvas');canvas.width=canvas.height=240;
        canvas.style.width='min(90vh,90vw)';d.body.replaceChildren(canvas);
        this.windows.set(key,{w,canvas});
        button.textContent=label+' · open';
        const c=canvas.getContext('2d');c.fillStyle='white';c.font='20px sans-serif';c.textAlign='center';c.fillText(label,120,120);
      };
      box.append(button);
    }
    document.getElementById('screen-welcome').firstElementChild.append(box);
    window.addEventListener('pagehide',()=>{for(const {w} of this.windows.values())w.close()});
  },
  paint(stimuli,slot) {
    for(const [key,{w,canvas}] of this.windows){
      if(w.closed){this.windows.delete(key);continue;}
      stimuli._drawSlot(canvas,key,key===slot,false);
    }
    const separate=this.windows.size===3;
    document.getElementById('playback-area').style.display=separate?'none':'';
    if(typeof app!=='undefined' && app.session?._session) {
      app.session._session.display_mode=separate?'three_windows':'panels';
    }
  }
};
