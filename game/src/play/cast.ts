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
