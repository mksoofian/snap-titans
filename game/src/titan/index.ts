/**
 * The sequence owner's entry point: `createAssembly(ctx)` (see docs/game.md "For the sequence owner").
 *   start(info)   SNAP: the cinematic assembly (sequence.ts) plays, then the player controls the Titan (titan.ts)
 *   update(dt)    every fixed tick in 'assembly' and 'titan' modes
 *   scatter()     Enter in titan mode: the Titan bursts back into five machines, then game.backToDrive()
 *   timeScale()   hit-stop factor for the rest of the simulation this tick
 * Dev hooks on window.__snap.titan: seq (the Sequence), ctl (the controller), body, seek(t), autoPerfect(on).
 */
import type { Director } from '../camera';
import type { Fx } from '../fx';
import type { AssemblyCtx, AssemblyLike } from '../game/game';
import type { MachineId } from '../core/types';
import type * as THREE from 'three';
import { TitanBody } from './body';
import { Sequence } from './sequence';
import { TitanController } from './titan';
import { createDirector } from '../camera';

export { BEAT, FOLDS, seqTime, realTime, REAL_END } from './plan';

class Assembly implements AssemblyLike {
  readonly body: TitanBody;
  readonly seq: Sequence;
  readonly ctl: TitanController;
  private k = 1;
  constructor(private ctx: AssemblyCtx) {
    const c = ctx as AssemblyCtx & { director: Director; fx: Fx };
    if (!c.director) c.director = createDirector(ctx.camera);
    this.body = new TitanBody(ctx.scene, ctx.rigs);
    this.seq = new Sequence(c, this.body);
    this.ctl = new TitanController(c, this.body);
    this.seq.onDone = () => { ctx.game.endAssembly(); this.ctl.begin(this.seq.skipped); };
    const w = window as unknown as { __snap?: Record<string, unknown> };
    if (w.__snap) w.__snap.titan = { seq: this.seq, ctl: this.ctl, body: this.body, seek: (t: number) => this.seq.seek(t), autoPerfect: (on = true) => { this.seq.autoPerfect = on; } };
  }
  start(info: { lead: MachineId; leadPos: THREE.Vector3; heading: number }): void {
    this.ctl.active = false;
    const q = new URLSearchParams(location.search);
    if (q.get('autosnap') === '1') this.seq.autoPerfect = true;
    this.seq.start(info);
  }
  update(dt: number): void {
    this.k = 1;
    if (this.seq.running) this.k = this.seq.update(dt);
    else if (this.ctl.active) this.ctl.update(dt);
    void this.ctx;
  }
  scatter(): void { this.ctl.scatter(); }
  timeScale(): number { return this.k; }
}

export function createAssembly(ctx: AssemblyCtx): AssemblyLike { return new Assembly(ctx); }
