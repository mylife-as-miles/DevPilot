# What to listen for

earshot checked that each Stable Audio take is the kind of sound its description says (`check.json`), and the files' levels and the film's loudness were measured. Nobody has listened to the result yet: these are the moments that need ears, on speakers and on headphones, at a normal listening level.

How to listen: `pnpm landing:dev`, open http://localhost:5190/?nointro and turn sound on with the speaker in the nav (the choice is remembered). For the intro, open http://localhost:5190/?intro and click once on the page as it starts: most browsers start sound only after a press, and a click does not hurry the intro (the wheel and keys do), so its cues play from then on. Or watch `out/intro.mp4` after `pnpm landing:film`, which carries every cue.

| Moment | What to listen for | If it is wrong |
| --- | --- | --- |
| The bed's loop point | The pad loops about every 26 s. Listen across one loop for a bump, a click or a change of colour. | Raise `loop.crossfade` in the plan (4 s now), or pick another take with `pick`. |
| The bed under the page | Calm, not drowsy; it should sit under the page and never ask for attention. Leave it on for two minutes. | `ui.bed` in the plan (-9 dB now). |
| Hover ticks | Pointing along the nav and the cards: a tick per control, never a rattle. They are at least 70 ms apart. | `ui.tick` (-30 dB), or the design in the plan. |
| Typing in the intro | Six keys, soft and even, under the words appearing. | The `key` cues' gains. |
| Send, then the three plucks | A breath of air, then D, F sharp and A as the agents start: a rising chord, not a tune. | `send` and `pluck` gains, or the pitches. |
| The veil | A soft airy rise as the dark home dissolves into paper. It must not read as grains, coins or glass. | Retake with another prompt; earshot's first prompt read as coins dropping. |
| The dawn's colour and the last beat | The swell as colour comes into the sky, then the soft bloom; together they should feel like an arrival, not a logo sting. | `bloom` and `done` gains, or drop `done`. |
| Turning sound on | The swell that answers the switch: welcoming, not loud. | `ui.bloom` (-12 dB). |
| The exported film | The video is normalised to -16 LUFS: check the plucks and the bloom do not jump out on a phone speaker. | The cue gains in `intro`. |
