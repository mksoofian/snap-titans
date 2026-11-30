// Which cast the game shows. Teen (concept B) is the default; `?cast=mil` gives the military cast.
// Shared contract for round 3: read these, do not redefine them elsewhere.
const q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export type Cast = 'teen' | 'mil';
export const CAST: Cast = q.get('cast') === 'mil' ? 'mil' : 'teen';
export const TEEN = CAST === 'teen';
/** Teen robot game files: `${TEEN_DIR}/<id>_exo.glb` + `<id>_exo.model.json` (groups, pivots, parents, bounds). */
export const TEEN_DIR = 'assets/play/teen';
/** Teen vehicle / giant models land here later (may be missing: always fall back): `<id>-vehicle.glb`, `grand-titan.glb`. */
export const teenVehicleUrl = (id: string) => `${TEEN_DIR}/${id}-vehicle.glb`;
export const GRAND_TITAN_URL = `${TEEN_DIR}/grand-titan.glb`;
/** Round 6 (TEEN only): which stage the teen game plays. `?stage=canyon`; anything else is the harbour. The military
 *  cast always plays its own yard: read STAGE only inside TEEN branches. */
export type Stage = 'harbour' | 'canyon';
export const STAGE: Stage = TEEN && q.get('stage') === 'canyon' ? 'canyon' : 'harbour';
/** Round 6 (TEEN only): the play mode. `?mode=boss` (one giant boss monster) or `?mode=free` (free play: nobody goes
 *  down, every form unlocked); anything else is the wave adventure. */
export type Mode = 'waves' | 'boss' | 'free';
export const MODE: Mode = !TEEN ? 'waves' : q.get('mode') === 'boss' ? 'boss' : q.get('mode') === 'free' ? 'free' : 'waves';
