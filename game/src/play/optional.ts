/**
 * Round 4 integrator (TEEN): which OPTIONAL teen files the build carries. A missing optional file used to cost one
 * browser console line (the 404 of its fetch, which page code cannot silence); the teen loaders now ask `teenHas(url)`
 * first and do not request a model the build does not have. The list is the teen folder's JSON sidecars, read when the
 * build (or the dev server) starts: import.meta.glob with `?url` (nothing is bundled, only the names are used). Every
 * teen GLB ships with a sidecar (`<name>.json` or `<name>.model.json`). No list at all (an odd host) = try as before.
 */
const SIDE = import.meta.glob('../../public/assets/play/teen/*.json', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const NAMES = new Set(Object.keys(SIDE).map((k) => k.slice(k.lastIndexOf('/') + 1)));

/** true when the build has this teen file (a `.glb` counts by its sidecar); always true when no list is known */
export function teenHas(url: string): boolean {
  if (!NAMES.size) return true;
  const name = url.slice(url.lastIndexOf('/') + 1).split('?')[0];
  if (NAMES.has(name)) return true;
  const base = name.replace(/\.glb$/, '');
  return NAMES.has(`${base}.json`) || NAMES.has(`${base}.model.json`);
}
/** tests: the sidecar names found */
export const teenFiles = (): string[] => [...NAMES];
