# Voice-over: made 10 Dec, removed the same day

The author heard the Gacrux narration in the full film and removed it: "The voice over is bad remove it... Make it a more upbeat sound like apple kinetic stomp typography". The film has no voice; `plan.json` `voice.enabled` is false. What follows is the record of what was made.


The author chose Gacrux (Gemini TTS) with the newsreel direction and the old-film colour (10 Dec: "Gacrux... And it should the old film vibe"). The direction is `STYLE` in `audio/tools/gemini_tts.py`; the colour is `voice.chain` in `audio/plan.json`, run by the mix. The open's three close-ups now have a line each (spoken from 5.3, 6.56 and 8.1 s), and the camera lands on each as it is said: the open is timed to the voice (`design/voice-words.json`). Lines with `pace: 'brisk'` in `audio/voice.json` are also made with a brisker direction, and a take that fits its slot wins. Two lines say less than their caption, so the voice fits its time: "Relate by Neo four J, on your machine." (caption: "Relate by Neo4j, embedded. On your machine.") and "Free and open source." (caption: "Free and open source. Built with Relate by Neo4j.").

What follows is the package as drafted before the choice.

## Draft (before the choice)

The reference the author named (github.com/Leonxlnx/motion-recreation, its demo video) is narrated: earshot
hears speech through its first 15 s (AST speech 0.79 at 3.6 s, "voice-over narration"), and its captions are the
narrator's words appearing as they are spoken ("How do you communicate that you're going through a change? You
don't. You just show it. Action. Intention. Curiosity. Through one's own ability. Love."). The film was cut with no
narration, reading "its voice" as the captions' tone; that reading was never confirmed by the author.

A voice-over in the same manner speaks the film's own captions at their own times, so the picture, the captions and
`publish/captions.srt` stay as they are and only the sound is rebuilt (the voice as a stem, the music about 6 dB
under it, the master, then the new sound muxed onto the existing picture with no re-render).

Nothing here is generated until the author approves the whole package: the lines, the voice, the model and the cost.

## The lines

33 lines, 183 words, 1,091 characters. Not spoken: the 22 montage feature names (0.9 to 1.4 s each), the four
feature names over the Relate chapters, and the three disclaimers on the end card (they stay on screen).
"Sent as" is only where the text sent to the voice differs from the caption.

| At (s) | Line | Sent as |
| --- | --- | --- |
| 0.15 | What did your agents learn yesterday? | |
| 3.0 | A new chat starts without it. | |
| 5.5 / 6.5 / 7.5 | The decision. / The file it touched. / The test that failed. | three lines since the kinetic open (one per close-up) |
| 10.0 | Scattered. | |
| 11.0 | Unless they are connected. | |
| 16.25 | Devpilot. | |
| 18.0 | Your coding agents, in one calm place. | |
| 28.5 | Your agents do the work. | |
| 32.5 | Devpilot shows it. | |
| 36.0 | Everything the CLIs can do, finally in view. | ... the C-L-Is can do ... |
| 40.35 | Context, connected. | |
| 41.9 | Relate by Neo4j, embedded. On your machine. | Relate by Neo four J ... (1.85 s before the stop at 43.75: tight, may need to start earlier) |
| 44.8 | Why did we build it this way? | |
| 47.45 | Claude Code records why, during the task. | (may slide 0.2 s) |
| 50.1 | After a restart, Codex finds it through checkout.ts. | ... through checkout dot T S. |
| 54.15 | What depends on this function? | |
| 56.3 | Declarations, imports, calls, tests and Git history. | |
| 60.1 | Follow the calls to the related tests. | |
| 64.15 | What should the next agent know? | |
| 66.6 | Objective, open work, test results, decisions. | |
| 70.25 | Switch agents mid-task. Codex starts from the checkpoint. | |
| 74.15 | Has this failed before? | |
| 76.1 | What failed, what was tried, what passed. | |
| 80.8 | Found before an agent investigates again. | |
| 85.0 | One graph. Two agents. Every account. | |
| 90.0 | Everything is included. | |
| 98.0 | Sub-agents work on. You're pinged when it matters. | |
| 101.5 | Built for chats that run all night. | |
| 104.5 | Your whole desk, in your pocket. | |
| 108.6 | Devpilot. Give your agents one calm place. | |
| 111.2 | Free and open source. Built with Relate by Neo4j. | ... Neo four J. (ends before the fade at 114.7) |

## Voice, model, cost

- ElevenLabs (connected here). Premade voices that fit a calm product narrator, by their own labels: George (warm,
  British, narrative), Daniel (steady, British, broadcaster), Alice (clear, British, educational), Matilda
  (professional, American), River (relaxed, neutral). Their previews in the ElevenLabs app cost nothing; the
  author picks by ear.
- Model: Multilingual v2 (1 credit a character). Three takes of each line, ranked, then one chosen: about 3,300
  credits. On 10 Dec the plan had 12,059 of 131,000 left this cycle, and its status read "past_due".
- Or Gemini TTS (also connected): cheaper, its own voices; the same package applies.

## Then

The takes ranked (earshot `rank` and `match`, then the author's ear on two or three), the voice placed at the
times above, `audio/tools/mix.py` given a voice stem with the music ducked about 6 dB under it, the master to
-14 LUFS and -1 dBTP after AAC, muxed onto `out/devpilot-launch.mp4`'s picture, then earshot again on the result.
About two hours after the go, most of it generation and checks.
