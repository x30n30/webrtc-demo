from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit,ImageReader
for f,s in [('D',''),('B','-Bold')]:fm.registerFont(TTFont(f,'/usr/share/fonts/truetype/dejavu/DejaVuSans'+s+'.ttf'))
navy='#15314B';teal='#007369';grey='#425D72'
def start(file,label):
 global c,n,l
 c=Canvas(file,pagesize=(595,842));l=label;n=0;c.setTitle(label+' | Semester 3')
def t(x,y,s,z=10,f='D',col=navy):
 c.setFillColor(col);c.setFont(f,z);c.drawString(x,y,s);assert x+fm.stringWidth(s,f,z)<581,s
def page(a,b):
 global n,y
 if n: end()
 n+=1;t(44,794,'AAU    /    SEMESTER 3      •      '+l.upper(),9,'B',teal);t(455,794,'DEC 2026   /   '+str(n).zfill(2),9,'B',grey)
 t(44,746,a,21,'B');y=718;p(b,11,grey)
def end():
 print(n,y);assert y>38
 c.setStrokeColor('#B1C9CC');c.line(44,45,551,45);t(44,27,'Ģirts Rutkovskis     /     Spatial audio for online meetings     •     '+('Research draft' if l=='Technical report' else 'Synthetic verification • December 2026'),8,'D',grey);c.showPage()
def p(s,z=10.6,col=navy):
 global y
 for line in simpleSplit(s,'D',z,505):t(44,y,line,z,'D',col);y-=z*1.48
 y-=9
def h(s):
 global y
 y-=9;t(44,y,s,13,'B',teal);y-=22
def pic(a,cap):
 global y
 im=ImageReader(a+'.png');w,r=im.getSize();v=505*r/w;c.drawImage(im,44,y-v,505,v);y-=v+15;p(cap,9,grey)
def line(s):
 global y
 t(44,y,s,10);c.setStrokeColor(grey);c.line(53+fm.stringWidth(s,'D',10),y-2,550,y-2);y-=26
def box(s):
 global y
 c.setStrokeColor(navy);c.rect(45,y-1,10,10);t(64,y,s,10);y-=23
def save():end();c.save()
start('Mission_5_Validation.pdf','Experiment validation')
page('Can a voice sound anchored to a screen?','Aalborg University   /   Semester 3   /   Ģirts Rutkovskis')
h('Why the target position matters')
p('A centred voice can coincide with a centred image even when spatial audio is disabled. A centre-only experiment therefore gives ordinary playback a built-in advantage. This revision presents the common rating voice once at each of three screen positions per listener. Each rendering mode occurs equally often at each position across the planned groups of 18 and 24 listeners.')
pic('listening','Figure 1. Captured controller view in the simulated P05 session. The left panel is active. The same application can send each visual cue to a separate window. The controller handles audio.')
h('Three renderings, one listening task')
p('A sums speech centrally. B places speech at screen bearings using head-related transfer functions and listener yaw. C adds a fixed reflection response to B. The development session used a 40 ms response with a wet coefficient of 0.05. The 80 ms candidate remains available for piloting.')
p('The development build contains 22 synthetic speech files, including three voices, separate practice items and a common rating passage. The visual stimuli are animated panels. No recordings of participants were used.')
page('Where did the voice seem to be?','Depth, direction and externalisation are recorded separately.')
pic('rating','Figure 2. A simulated listener selected 5 and reloaded before submitting. After resuming and recalibrating, the form restored the selection. This is a software check.')
h('Proposed human analysis')
p('Compare the seven-point externalisation scores for C and A within listeners. Report paired improvements, ties and declines. For non-ties, use the two-sided exact sign test and label the Wilson interval for the improvement proportion. Show B versus A and C versus B separately as exploratory comparisons.')
p('Summarise depth by category. Count a screen match only when a listener reports “At the monitor” and identifies the correct screen. Inspect results by position. Report uncertainty responses and omissions separately. A perception of depth alone does not establish a correct direction.')
h('Interpretation')
p('The system can present the three modes and recover drafted answers. Whether listeners experience the voice as external, find it useful or prefer it remains an empirical question.')
page('Who said what?','A conversation task tests whether listeners can attribute statements to speakers.')
pic('questions','Figure 3. Restored test answers after a second reload. Skip records an omission. Not sure records an attempted answer. Neither selection identifies a correct speaker.')
h('Data integrity')
p('Each round asks six questions. The software excludes skipped answers from the accuracy denominator and counts unsure responses as unsuccessful attempts. Report the attempted count and omissions alongside accuracy. If all items are skipped, accuracy is undefined.')
p('The browser saved each selection locally and restored it after equipment checks. A scripted run recovered the first rating and both attribution choices, completed three rounds, and exported 18 question records in JSON plus three round rows in CSV.')
h('Scope of the dry run')
p('Playwright supplied simulated landmarks and accelerated playback. The test opened three browser windows before reloading. The remaining rounds used the single-window fallback. Window presence does not demonstrate physical synchronisation across displays.')
page('Engineering results and remaining checks','Base revision 850ea7c   /   Local development build M5-local.1')
h('Automated checks')
p('The final run passed 89 client Jest tests, 61 experiment Jest tests, 71 Python tests and 15 Playwright tests. An earlier browser launch timed out during page setup. The rerun passed. Separate scripts checked recovery between rounds and inside questionnaires. FaceMesh initialised offline under software WebGL. The session tests used simulated landmarks.')
h('Digital audio observations')
p('A gated tone rendered through the Web Audio graph produced equal left and right RMS values of 0.07746 in A. In B, left placement produced 0.07591 and 0.02915. Right placement exchanged these values. Both short responses produced a measurable tail in C. The test concerns the digital signal. It cannot establish audible distance or matched speech loudness.')
h('Before involving listeners')
p('Verify physical yaw against a reference, camera orientation, dropout recovery and actual monitor geometry. Measure from the listener to each target at the intended near-screen setup. Check that the selected display configuration survives all study phases. Record latency and synchronisation on the intended hardware.')
p('Review speech and answer keys, assess whether the task is too easy or too difficult, match rendered loudness and pilot dry versus both reflection candidates. Freeze the final response and verify the consent and data-handling procedure with the institution before recruitment.')
h('Reproducibility')
p('The accompanying archive includes the experiment, synthetic speech metadata, browser tests, logs, screenshots and this report source. The controller runs on loopback port 7373. The report documents technical validation only. No human benefit, preference or adoption outcome has been measured.')
save()
