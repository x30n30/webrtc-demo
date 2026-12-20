"""From repo root: python experiment/tests/audit_direction.py (Playwright Chromium).
Inject synthetic FaceMesh landmarks. Test physical turn sign through to stereo
channel energy. No camera, signalling or physical headphone claims.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME'))
    for mode in ('live', 'study'):
        page = browser.new_page()
        directory = root / ('client' if mode == 'live' else 'experiment/app/js')
        for script in ('landmark-to-yaw', 'camera-head-tracker',
                       'spatial-audio' if mode == 'live' else 'audio-engine'):
            page.add_script_tag(path=str(directory / (script + '.js')))
        rows = page.evaluate("""async mode => {
          let deliver, az;
          class Mesh {
            setOptions() {}
            onResults(cb) { deliver = cb; }
            async initialize() {}
          }
          const tracker = new CameraHeadTracker({FaceMeshClass: Mesh, setIntervalFn: () => 1});
          tracker.onHeadAngle = angle => { az = angle; };
          await tracker.start({});
          function frame(x) {
            const a = Array.from({length: 468}, () => ({x: .5}));
            a[234].x = a[33].x = .3;
            a[454].x = a[263].x = .7;
            a[4].x = x;
            deliver({multiFaceLandmarks: [a]});
          }
          frame(.5);
          tracker.calibrate();
          window.AudioContext = class extends OfflineAudioContext {
            constructor() { super(2, 44100, 44100); }
          };
          const rows = [];
          for (const mirrored of [false, true]) {
            tracker.mirroredInput = mirrored;
            for (const turn of [-1, 0, 1]) {
              // Facing a camera, a physical right turn moves the nose to image left.
              frame(.5 + (mirrored ? 1 : -1) * turn * .1);
              const yaw = az > 180 ? az - 360 : az;
              const study = mode === 'study';
              const engine = study ? new AudioEngine({mode:'B'}) : new SpatialAudio();
              if (study) await engine.init();
              else engine._ctx = new AudioContext();
              const ctx = engine._ctx;
              const src = ctx.createBufferSource();
              src.buffer = ctx.createBuffer(1, 44100, 44100);
              const samples = src.buffer.getChannelData(0);
              let seed = 123;
              for (let i=0; i<samples.length; ++i) {
                seed = seed * 16807 % 2147483647;
                samples[i] = .2 * (seed / 2147483647 - .5);
              }
              if (study) {
                engine.setSlot('C');
                engine.setListenerYaw(yaw);
                engine.createSource(src.buffer).start();
              } else {
                await engine._buildGraph(ctx, src);
                engine.setSourcePosition(0, .5);
                engine.setListenerOrientation(az);
                src.start();
              }
              const audio = await ctx.startRendering();
              const energy = [0,1].map(i => audio.getChannelData(i).slice(5000)
                .reduce((sum,x) => sum + x*x, 0));
              rows.push([mirrored, turn, yaw, 10*Math.log10(energy[1]/energy[0])]);
            }
          }
          return rows;
        }""", mode)
        for mirrored, turn, yaw, db in rows:
            print(mode, mirrored, turn, yaw, round(db, 3))
            assert abs(yaw - turn * 22.5) < .001
            assert (turn * db < -1 if turn else abs(db) < .1)
        page.close()
    browser.close()
