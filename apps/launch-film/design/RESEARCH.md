# Research: what the video must do

Short and practical. The film is first Devpilot's launch film; the same cut is its hackathon demo, which is why the
hackathon's rules are here and never in the film. Sources were read on 9 Dec 2026. Devpost refuses automated reads of relate.devpost.com (HTTP
403), so what Relate's own rules say comes from Neo4j's announcement; the Rules tab must be read once by hand.

## What the Relate hackathon asks

From Neo4j's announcement ([neo4j.com, 11 Nov 2026][announce]) and its event page ([neo4j.com/?p=437988][event]):

- **The video:** "a 1-2 minute demo video (a screen share is fine)". The film is 1:56: inside, with 4 s to spare.
- **Also required:** a project description "that explains your use case", "a link to your public GitHub repo with a
  README that shows others how to set it up", and "working code, or the prompts you used with Relate".
- **Theme:** "Context, Connected": "agents that understand how your data connects".
- **Judging:** equal weight on creativity, usefulness, completeness, clarity, effective use of connected context, and
  how fully the entry leverages AI and agentic capabilities. Public voting picks a separate community favourite.
- **New work:** building on an existing project is allowed "as long as the work you submit for judging is new".
- **Dates:** submissions close Fri 11 Dec, 6 PM Pacific; judging closes 16 Dec; winners 17 Dec.
- **Not confirmed:** where the video must be hosted and whether it must be public. Rules of other Devpost
  hackathons commonly ask for a public YouTube, Vimeo, Facebook Video or Youku link and bar third-party music and
  trademarks used without permission (seen in search results only, not in an official page of this hackathon).
  Upload to YouTube as public unless the Rules tab says otherwise, and keep the score our own (it is: `audio/` makes
  it). The Claude Code and Codex names and marks identify those products (README, Trademarks).

## What judges reward

- **Show what it is, early, working.** Judges score a working demo over slides, want a plain "this is a tool that
  does X for Y" first, and mark down long setup before the product appears ([Kurbaitaev, notes from a year of
  judging][judging]). "Demonstrative (show actual functionality, not just slides)" ([AI Tinkerers video guide][tinker]).
- **Honesty raises scores.** Naming a known weakness "raised scores"; blurring what was built during the event "reads
  as hiding"; claiming nothing breaks loses credibility ([Kurbaitaev][judging]). For us: the end notice, and the
  Devpost text says which work was done for judging (its paragraph on the app's origin awaits the author).
- **For Neo4j's judges, the graph must be the intelligence, not the storage.** In Neo4j's own write-up of an agent
  hackathon, the top entries "treated the graph as the intelligence, not just the storage layer", and judges scored
  "Shows Thinking": agents that explain themselves through relationships ([Neo4j, 40 AI agents][forty]). The winners
  of a Neo4j context-graph hackathon were praised for provenance ("a welfare graph is an audit trail") and for a
  closed vocabulary that keeps answers grounded ([Neo4j, three winners][three]).
- **Production polish is not scored by itself** ("Production quality does not affect your judging score",
  [AI Tinkerers][tinker]); clarity is. Our polish must serve clarity and creativity, never slow the story.

## What makes a good launch video for developers

- **The first seconds decide.** "The first 10 seconds of a video decide whether viewers stay"; show the outcome
  first; "Look what you can do" rather than "Look what we built"; no self-introduction ([dx.tips, Make videos devs
  love][dx]).
- **One real workflow beats a feature list.** Show the real thing end to end (same source), tell the problem, the
  friction and the moment it clicks.
- **Most people watch without sound at first.** A Verizon Media and Publicis Media survey (2019, 5,616 US adults, as
  reported by [3Play Media][3play]) found 69% watch video with the sound off in public, and 80% said they are more
  likely to finish a video with captions. We have no narration, so the captions are the story: that choice is right.
  (A survey of stated habits; the primary report was not found.)
- I could not find an analysis of specific Devpost winners' videos; the judges' notes above are the best evidence.

## What this film does right

- It is inside the limit (1:56 of 2:00) and tells its story without narration, in captions that read with the sound
  off.
- It gives the Relate part 50 of 116 s, which matches two of the six criteria (connected context, agentic use).
- Each feature is one real workflow from the docs, with one agent handing context to the other: specific, not a list.
- Real captures with the Demo agent and real Relate stores, and an end notice that says so: honest by design.
- The montage shows how complete the app is, which speaks to "completeness" and "usefulness".

## What to change

1. **Say what Devpilot is by 0:22 at the latest.** Done in the revision of 9 Dec: the title says it at 0:18 in the
   website's own words ("Your coding agents, in one calm place.", 2.35 s to read). Let the graph that folds into
   the mark carry the real labels (`checkout.ts`, a decision, a failed test, Claude Code, Codex).
2. **Show the graph doing the work, once, in its own words.** In the memory or graph scene, draw the path the real
   query follows: `File` ← `MODIFIED` ← `Task` → `PRODUCED_MEMORY` → `Memory` (SCHEMA.md lines 28 to 39), with a few
   lines of the real Cypher in Geist Mono beside it for 2 s. This is "the graph as the intelligence" and "shows
   thinking", in a form a Neo4j judge recognises. Never invent a query: copy it from the docs.
3. **Hold provenance long enough to read.** The memory detail (session, agent, time, file) and the handover receipt
   are the audit trail judges praise; give each a zoom and about 1.5 s.
4. **Let each montage name hold about 2 s.** Superseded by the revision of 9 Dec: the montage now covers what the
   website lists, 22 features in 18 s, two or three names on screen at a time so each holds about 2.2 s (the names
   need 0.85 to 1.85 s), grouped under four of the website's headings.
5. **The end card's notice.** Now 16 words, 4.6 s to read; the plan puts it up at 110.75 s, 5.25 s before the end.
   Keep the GitHub address on screen at least 3 s.
6. **Captions large enough for Devpost's embed.** The video plays in a page column, smaller than full screen: check a
   still at 960 px wide that every caption still reads.
7. **Upload early.** Uploads and processing can take hours ([Biggin, DEV][devpost-tips]); upload a day before the
   deadline and check the Devpost page shows it.

[announce]: https://neo4j.com/blog/graph-database/announcing-the-relate-by-neo4j-hackathon-2026-build-ai-agents-on-an-embedded-graph-database/
[event]: https://neo4j.com/?p=437988
[judging]: https://dev.to/kurbaitaev/what-judges-actually-score-notes-from-a-year-of-hackathon-judging-3p4l
[tinker]: https://aitinkerers.org/docs/public/video_production_guide.md?markdown=1
[forty]: https://neo4j.com/blog/developer/what-40-ai-agents-revealed-about-the-future-of-graph-intelligence/
[three]: https://neo4j.com/blog/developer/one-starter-repo-three-winners-neo4j-at-hack-the-video-agent-context-graph/
[dx]: https://dx.tips/video
[3play]: https://www.3playmedia.com/blog/verizon-media-and-publicis-media-find-viewers-want-captions/
[devpost-tips]: https://dev.to/jacklyn/how-to-make-your-devpost-submissions-not-suck-37i0
