# Predictive spatial SFANC for a moving noise source — demo

Interactive demo for the paper “Predictive spatial selective fixed-filter active noise control for a moving noise source
behind an open window” (working title).

**Demo page:** <https://wang-boxiang.github.io/DynamicSource/>

A loudspeaker moves along a rail outside an open window; six control loudspeakers in the window frame cancel the noise inside.
On the page you can pick a noise, a source trajectory and one of six monitoring microphones (M1–M6), then switch between
five control methods while the recording plays:

| Method | What it does |
| --- | --- |
| ANC off | no control |
| Fixed filter | one control filter, trained with the source at the centre of the rail |
| Adaptive | multichannel adjoint LMS, starting from zero when the source starts moving |
| Non-predictive spatial SFANC | a network selects one of 11 pre-trained filters for where the source was heard |
| Predictive spatial SFANC | the network selects the filter for where the source will be 0.25 s later |

The schematic shows the source moving along the rail and the filter in use; the chart and the table give the measured levels and reductions.

## What is in this repository

- `docs/` — the demo page (static: `index.html`, `style.css`, `app.js`, `data/demo.json`, `data/audio/<condition>/<method>_M<k>.mp3`). No external scripts or fonts.
- Code — to be released here.
- Video of the rig — to be added here.

## About the recordings

- 11 conditions: broadband noise (random noise band-limited to 200–800 Hz) on 7 trajectories (200, 300, 400, 500 mm/s, accelerating, decelerating, mid-way reversal),
  and 4 real noises (engine, aircraft, motorbike, SUV pass-by) at 400 mm/s. 5 methods × 6 microphones = 330 clips.
- Every clip is the pressure measured at a monitoring microphone that the controller does not use, band-passed to the control band (200–800 Hz),
  16 kHz MP3, starting at the moment the source starts moving. The page plays each clip up to the moment the source stops, the span the reductions are computed over
  (the files run 0.5 s longer). All clips share one gain, so level differences between clips are the measured ones.
- Levels on the page are sound pressure levels of the 200–800 Hz band in dB re 20 µPa (dB SPL), unweighted: nothing is A-weighted, so they are not dB(A) values.
- Reductions (dB) are ratios of 200–800 Hz energy with ANC off and on, integrated uniformly over the motion, each method against the ANC-off run of the same day.
- ANC off and both SFANC methods were recorded on 2026-12-19 (one filter decision every 0.25 s); the fixed filter and the adaptive controller on 2026-12-18 with the rig unchanged.
  One recording per condition, none selected.

## Run the page locally

    python -m http.server 8765 --directory docs

then open <http://localhost:8765>. Use headphones or loudspeakers that reach down to 200 Hz.

## Licence

Apache License 2.0, see `LICENSE`.
