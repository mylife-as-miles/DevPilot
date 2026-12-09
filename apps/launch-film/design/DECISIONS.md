# Decisions

The memory of this production. Read it before changing anything; add a row when the author settles something.

| Decision | Choice |
| --- | --- |
| What | Devpilot's product launch film: the whole app shown working, as the website tells it, with its project intelligence on Relate by Neo4j as the main highlight: a feature like the rest, never announced as new, given the most time. The same cut is the demo video of Devpilot's entry to the Relate by Neo4j Hackathon 2026 (relate.devpost.com, theme "Context, Connected"), which is why Relate is its heart and why it stays under two minutes. The film never talks about the hackathon. |
| Words | The website's own lines lead (`apps/landing`: "Your coding agents, in one calm place.", "Everything the CLIs can do, finally in view.", "Give your agents one calm place."), and the montage covers what the website lists (its features, tiles and recent releases), grouped by the website's chapters. Relate's part keeps its question and answer captions. (The author, 9 Dec.) |
| Deadline | Submissions close Fri 11 Dec 2026, 6 PM Pacific. |
| Length | 1:56 (116 s). The hackathon asks for a 1 to 2 minute demo video ("a screen share is fine"); 4 s of margin under 2:00. |
| Format | 1920x1080, 30 fps, H.264 + AAC, mastered to -14 LUFS integrated, true peak -1 dBTP (YouTube and Devpost). |
| Judged on | Equally: creativity, usefulness, completeness, clarity, effective use of connected context, how fully it leverages AI and agentic capabilities. So the Relate part is the heart (50 s of 116), and every claim is specific. |
| What it shows of Relate | The four features Devpilot builds on RelateDB, all in the README and docs/intelligence: Project memory, Codebase graph, Intelligent handover, Engineering experience (failure learning). One graph, local, shared by Claude Code, Codex and their accounts. |
| What it shows of the rest | Everything in the README's "What is different" and "Everything else", about a second each in a montage, so the film covers the whole app. |
| Footage | Real captures of the app (dev server, the Demo agent, sample projects), never redrawn mocks. RelateDB stores and searches in the footage are real, made through the app's own methods. The end card says so. No signed-in Claude Code or Codex (they cost the owner's quota). |
| Look | Devpilot's own: the app's ink, ivory, dither field and pixel mark, flat controls, calm glass; the website's paper for light scenes. Colour only in the field and the agent marks (Claude #d97757, Codex ivory). |
| Inspiration | The three reference videos (Gemini-style motion reels): music-led, fast cuts on the beat, a glowing composer pill, UI floating in space, node lines that branch, dot-matrix dissolves, end card with the mark. And github.com/Leonxlnx/motion-recreation: motion design rebuilt in code, small bold captions that tell a story in a question and short answers, pixel objects orbiting in a ring, film grain, paper and ink. Nothing of theirs is copied: no footage, artwork, soundtrack or type. |
| Voice | No narration: like every reference, the story is told by captions, music and sound design. The captions take motion-recreation's voice (short, plain, a question then an answer) in Devpilot's type rules (sentence case, no exclamation marks, no em dashes). A narrated version can follow if the author asks (ElevenLabs or Gemini voices cost credits: package first). |
| Music | Made for the film on a 120 BPM grid (a bar is 2 s), so cuts land on beats: electronic, warm and precise, closer to the references' pulse than to ambient. Sources are local and free (Stable Audio run here, earshot's coded sounds, synthesis in code). |
| Where it lives | apps/launch-film in the DevPilot workspace, not a cines-engine studio folder: it is built from the app's own UI, the workspace's motion engine (@devpilot/cines) and the website's helpers. It keeps a studio production's layout (README, design/DECISIONS.md, audio/, out/ ignored). |
| Branch | ccr-af086247-02a3lj (the session's branch), not one named after the production: this session may push only there. |
