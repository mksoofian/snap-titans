/**
 * Optional modules written by other owners. Each is loaded through import.meta.glob so a file that does not exist
 * yet (or fails to load) falls back to a stub and the game still runs. The sequence owner may replace this with
 * direct imports once everything exists.
 */
import type * as THREE from 'three';
import type { CueSink, FxLike, GiantLike, WorldLike } from '../core/types';

export interface WorldModule { createWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): { world: WorldLike; giant: GiantLike } }
export interface AudioApi { cue: CueSink; unlock(): void; setMuted(m: boolean): void; update(dt: number): void }
export interface AudioModule { createAudio(): AudioApi }
export interface FxApi { fx: FxLike; render(dt: number): void; resize(w: number, h: number): void }
export interface FxModule { createFx(scene: THREE.Scene, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): FxApi }
export interface CameraModule { createDirector(camera: THREE.PerspectiveCamera): unknown }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface TitanModule { createAssembly(ctx: any): unknown }

const worldGlob = import.meta.glob<WorldModule>('../world/index.ts');
const audioGlob = import.meta.glob<AudioModule>('../audio/index.ts');
const fxGlob = import.meta.glob<FxModule>('../fx/index.ts');
const cameraGlob = import.meta.glob<CameraModule>('../camera/index.ts');
const titanGlob = import.meta.glob<TitanModule>('../titan/index.ts');

async function load<T>(glob: Record<string, () => Promise<T>>, name: string, fn: string): Promise<T | null> {
  const loader = Object.values(glob)[0];
  if (!loader) return null;
  try {
    const m = await loader();
    if (m && typeof (m as Record<string, unknown>)[fn] === 'function') return m;
    console.warn(`game: ${name}/index.ts has no ${fn}(); using a stub`);
  } catch (e) {
    console.warn(`game: ${name}/index.ts failed to load; using a stub`, e);
  }
  return null;
}

export interface Modules { world: WorldModule | null; audio: AudioModule | null; fx: FxModule | null; camera: CameraModule | null; titan: TitanModule | null }

/** skip: module names to force onto stubs ('all' for every one), e.g. from ?stubs=world,fx */
export async function loadModules(skip: ReadonlySet<string> = new Set()): Promise<Modules> {
  const use = (n: string) => !skip.has('all') && !skip.has(n);
  const [world, audio, fx, camera, titan] = await Promise.all([
    use('world') ? load(worldGlob, 'world', 'createWorld') : null,
    use('audio') ? load(audioGlob, 'audio', 'createAudio') : null,
    use('fx') ? load(fxGlob, 'fx', 'createFx') : null,
    use('camera') ? load(cameraGlob, 'camera', 'createDirector') : null,
    use('titan') ? load(titanGlob, 'titan', 'createAssembly') : null,
  ]);
  return { world, audio, fx, camera, titan };
}
