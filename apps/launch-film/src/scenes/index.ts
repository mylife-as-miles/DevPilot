/** Every section's scene, by the id timeline.json gives it. Owned by the director: add a section here and in the timeline together. */
import type { SceneCtx } from '../stage';
import { build as open } from './open';
import { build as title } from './title';
import { build as app } from './app';
import { build as relate } from './relate';
import { build as memory } from './memory';
import { build as codebase } from './codebase';
import { build as handover } from './handover';
import { build as failures } from './failures';
import { build as graph } from './graph';
import { build as montage } from './montage';
import { build as end } from './end';

export const scenes: Record<string, (s: SceneCtx) => void | Promise<void>> = { open, title, app, relate, memory, codebase, handover, failures, graph, montage, end };
