# Audio: every sound, synthesised (Web Audio, no files)
Files: `src/audio/{index,synth,sheet,render}.ts`, `audio-test.html` + `src/dev/audiotest.ts`, `tools/audio_render.mjs`.

## API (`src/audio/index.ts`)
```ts
const audio = createAudio();                 // { cue, unlock, setMuted, update, setBed, setVolume, playSheet, context }
addEventListener('pointerdown', () => audio.unlock());   // also keydown: needs a user gesture; safe to call often
audio.cue('lock', { pan: -0.5 });            // CueSink: plays now, or opts.delay seconds later
audio.cue('dockNote', { step: 2, delay: 0.085 });         // the note lands on the lock's CHUNK (85 ms after KA)
audio.setBed({ harbour: 1, engine: 0.6, speed: 0.4, mood: 1 });   // beds, all 0..1, glide; mood 1 dips them and trims the sfx bus
audio.setBed({ titan: 1 });                  // Titan presence; unset, it turns on when mood falls 1 -> 0 and off on 'scatter'
audio.update(dt);                            // each frame: unhooks finished voices, drops stale queued cues
```
Cues fired before `unlock()` are queued for 0.5 s. Unknown cues are ignored; nothing throws into the frame. Default bed:
harbour 1, engine 0, titan 0. Mix shape (measured, see Verify): fold clatter about -25 dBFS, each lock about -15 (8 dB or
more above the second before it), a near-silent breath (about -35) between powerOn and the stab, the stab about -12,
Titan bed about -28 with footfalls about -17 and the palm strike about -13. The master chain adds about 12 ms latency (compressor lookahead), the same live and offline.
Offline (video): `renderSheet({ name, duration, entries: [{ t, cue, opts } | { t, bed }] })` -> `AudioBuffer`;
`toWav(buf)`; `ASSEMBLY` is the built-in sheet at the ARCHITECTURE.md times. Same `Synth`, explicit times, seeded RNG.

## Cues (`SfxOpts`: gain x, pitch x, pan -1..1, plus the ones listed)
| cue | sound | opts |
| --- | --- | --- |
| call | brassy D-A-D rising call over an energy sweep | |
| engine / thruster / whoosh | diesel rev surge / jet roar / air band panning across | dur |
| servo | motor spin-up, whir, spin-down, start tick, stop clunk | dur (0.45), pitch |
| ratchet | tight run of heavy clicks, each with a low thud, + seat | dur (0.34), size (0.8) |
| hydraulic | valve tick, hiss + pump whine, bottom-out thump | dur |
| slide | resonant scrape with a low 250 Hz grind, rising (extend) or falling (`step: 1` retract), clack | dur |
| clank | struck plate | size 0 bracket .. 1 hull |
| lock | signature dock: KA latch, CHUNK slam 85 ms later, ring in D, low thud; ducks the clatter from the KA for 0.32 s | size |
| spark / steam | crackling zap / vent pop + hiss | dur |
| impact | sub boom + mid slam + crunch + debris + rumble | size |
| dockNote | brass note + ring, strikes then settles low; steps 0..4 = D2 A2 F#3 A3 D4 build one D chord; spread outward on the lock's side | step, dur |
| riser / surge / powerOn | climbs onto A (dominant) over a D1->A1 reactor sub and five quickening thumps (end it on powerOn) / A7 chord sweep L->R / short visor ignition, then the suck-out until the stab; hum starts with the stab | dur |
| stab | full D major brass chord (voices 3 ms apart), wide, sub, crash, ~4.5 s tail; loudest moment of the sequence; ends the suck-out | |
| blast.tremor/torrent/gantry/darter/fathom | cannon / water jet / electric bolt / laser triplet / sonic pulse; each shot +-4% pitch, +-1.5 dB, alternating top transient | |
| footfall, strike, hit, giant.bell, giant.groan | step (+-3% pitch, alternate sides, lifts the Titan servo whine) / palm strike, crack on t, ducks the rest / clang on the giant / clock bell (one full bell per 0.9 s, clinks between) / groan | size, dur |
| ui.tick/select/ready/perfect, scatter | quiet UI (perfect: Perfect Snap chime) / burst apart: boom, steam, motors, whoosh | |

**Verify.** `node tools/audio_render.mjs` renders every cue alone plus `captures/assembly_audio.wav`, `audio_tour.wav` and their
spectrogram PNGs, then prints peak, RMS, crest, centroid, band shares, clipping and nearest-sounding cue (`--cues`,
`--sheet assembly|tour|beds`, `--spec`, `--json`). Shares the shots.mjs lock. All checks are measurements; nobody listened.
