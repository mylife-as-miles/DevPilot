# Sound credits

Every sound in the film is made for it, here, from `audio/plan.json` by the tools in `audio/tools/`. No recordings, sample libraries or reference tracks are used; the reference films were only measured.

| Sound | Where it plays | Made with | Licence |
| --- | --- | --- | --- |
| The score: kick, sub and bass, the pulse | The whole film | Synthesized in code by `audio/tools/synth.py` and arranged on the 120 BPM grid by `audio/tools/score.py` | Made for the film |
| The score: pads, electric piano, arp, plucks, the lead | The whole film | Written and synthesized in code as above, then played again by Stable Audio 3.0 Small Music, run locally through audio.cpp, with the code layers as init audio (`audio/tools/produce.py`, `plan.json` `produce`) | Made for the film; Stability AI Community License |
| The score: claps, snare, hats, shaker, rim, crash | The whole film | Synthesized in code by `audio/tools/synth.py` on the grid. A version played again by Stable Audio 3.0 Small Music at a lower noise level is made and switched off (`plan.json` `produce_beat`); switched on, this row is Stability AI Community License too | Made for the film |
| `boom` | Under the hits at 14, 40, 84 and 108, the four chapter lifts and the end button | Stable Audio 3.0 Small SFX, run locally through audio.cpp (prompt and seed in `plan.json` `takes.boom`) | Stability AI Community License |
| `riser` | Into the drops at 14, 84 and 108 | Stable Audio 3.0 Small SFX, through audio.cpp (`takes.riser`) | Stability AI Community License |
| `swell` | Into the features at 44 and into the end button | Stable Audio 3.0 Small SFX, through audio.cpp (`takes.swell`, the landing's veil prompt) | Stability AI Community License |
| `shimmer` | Effects of kind `build` (every second build run; the other plays earshot's `pro_shimmer/m0`) | Stable Audio 3.0 Small SFX, through audio.cpp (`takes.shimmer`) | Stability AI Community License |
| `glitch` | Slices in the montage, every second bar | Stable Audio 3.0 Small SFX, through audio.cpp (`takes.glitch`) | Stability AI Community License |
| `air` | The open's room tone | Stable Audio 3.0 Small SFX, through audio.cpp (`takes.air`) | Stability AI Community License |
| `subdrop`, `impact`, `shimmer_d`, `whoosh`, `swish`, `bright`, `tick_soft`, `click`, `domino`, `flick` | Sync effects (drops, impacts, builds, whooshes, hairlines, captions, ticks, cuts) | earshot's coded sounds (`pro_sub_drop/soft`, `pro_impact/short`, `pro_shimmer/m0`, `whoosh_fast/crisp`, `swish/soft`, `swish/bright`, `pro_hover_tick/soft`, `pro_click/soft`, `fit/tick/domino`, `swish/flick`) | MIT (earshot, Leon Lin) |
| The stomp score: stomps, gang claps, tambourine, snaps, strummed guitar, piano, glockenspiel | The whole film (`music.style` 'stomp') | Synthesized in code by `audio/tools/synth.py` (the guitar by Karplus-Strong) and arranged on the 120 BPM grid by `audio/tools/score.py` `arrange_stomp`; the guitar, piano, glockenspiel and pads are then played again by Stable Audio 3.0 Small Music as above | Made for the film; Stability AI Community License for the played-again layers |
| `hair`, `blip`, `dither`, `cell` | Hairlines, nodes, captions, the cells of the mark lighting | Synthesized in code by `audio/tools/fx.py` | Made for the film |

Stable Audio 3.0 Small is © Stability AI and used under the [Stability AI Community License](https://stability.ai/community-license-agreement), which is free of charge below USD 1M in annual revenue; read the licence for what applies above that.

earshot (github.com/Leonxlnx/earshot) is MIT licensed; it also did the listening checks in `audio/check.json` and the measurements in `design/notes-sound.md`.
