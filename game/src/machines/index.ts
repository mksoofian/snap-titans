/**
 * Machine registry. Every `./<id>.machine.ts` that default-exports a MachineDef is discovered automatically; a
 * machine without a file gets a labelled placeholder rig. Nobody edits this file to register a machine.
 *
 *   import { createMachine } from './machines';
 *   const rig = createMachine('tremor'); scene.add(rig.root); rig.setFold('legs', 0.5);
 */
import type { MachineDef, MachineId, Rig } from '../core/types';
import { createPlaceholder } from './placeholder';

const mods = import.meta.glob<{ default?: MachineDef }>('./*.machine.ts', { eager: true });
const defs = new Map<MachineId, MachineDef>();
for (const [file, m] of Object.entries(mods)) {
  if (m.default && typeof m.default.create === 'function') defs.set(m.default.id, m.default);
  else console.warn(`machines: ${file} has no default MachineDef export; ignored`);
}

/** True if a real (non-placeholder) machine file exists for this id. */
export const hasMachine = (id: MachineId): boolean => defs.has(id);

export function createMachine(id: MachineId): Rig {
  const def = defs.get(id);
  if (def) {
    try { return def.create(); } catch (e) { console.error(`machines: ${id}.create() threw; using a placeholder`, e); }
  }
  return createPlaceholder(id);
}
