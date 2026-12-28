/**
 * @devpilot/cines: motion for the Devpilot website, on the cines-engine way of working
 * (github.com/mylife-as-miles/cines-engine, the film engine of claude-film/autopilot).
 *
 *   time     seg, key, ease: any moment as a pure function of a clock
 *   noise    seeded rng, value noise, fbm: never Math.random, never Date
 *   film     Film: renderAt(t) for a sequence; plays live (once or round), scrubs, exports frame by frame
 *   loop     loopGroup: endless drifts and swells on the compositor (a living background)
 *   scroll   scrollClock / inView: the page's scroll as a second clock
 *   dither   ordered dither, dissolves and pixel edges (Devpilot's own texture)
 *   scenes   painted scenes drawn in code (dawn, night, dusk, ...)
 */
export * from './time';
export * from './noise';
export * from './film';
export * from './loop';
export * from './scroll';
export * from './dither';
export * from './scenes';
