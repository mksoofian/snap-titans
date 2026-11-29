/**
 * Keyboard state for the fixed-step loop. Keys are named in lower case: w a s d j k c m space enter 1..5 (plus any
 * other KeyboardEvent.key in lower case). `down(k)` is held, `hit(k)` is "pressed since the last tick" (edge),
 * `held(k)` is seconds the key has been held. Tests drive it without real events:
 *   input.setVirtual({ w: true, j: true });  input.tap('enter');
 */
export type KeyName = string;

const CODE_MAP: Record<string, KeyName> = {
  KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyJ: 'j', KeyK: 'k', KeyC: 'c', KeyM: 'm',
  Space: 'space', Enter: 'enter', NumpadEnter: 'enter',
  Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5',
  ArrowUp: 'w', ArrowDown: 's', ArrowLeft: 'a', ArrowRight: 'd',
};

export class Input {
  private real = new Set<KeyName>();
  private virtual = new Set<KeyName>();
  private edges = new Set<KeyName>();
  private heldFor = new Map<KeyName, number>();
  /** False until the start overlay is dismissed (real key events are ignored before that). */
  enabled = true;

  constructor(target: Window | null = typeof window !== 'undefined' ? window : null) {
    if (!target) return;
    target.addEventListener('keydown', (e) => {
      const k = CODE_MAP[e.code] ?? e.key.toLowerCase();
      if (k === 'space' || k.startsWith('arrow')) e.preventDefault();
      if (!this.enabled || e.repeat) return;
      if (!this.real.has(k)) this.edges.add(k);
      this.real.add(k);
    });
    target.addEventListener('keyup', (e) => { this.real.delete(CODE_MAP[e.code] ?? e.key.toLowerCase()); });
    target.addEventListener('blur', () => this.real.clear());
  }

  down(k: KeyName): boolean { return this.real.has(k) || this.virtual.has(k); }
  hit(k: KeyName): boolean { return this.edges.has(k); }
  held(k: KeyName): number { return this.heldFor.get(k) ?? 0; }
  /** -1..1 from two keys. */
  axis(neg: KeyName, pos: KeyName): number { return (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0); }

  /** Test hook: replace the set of virtually held keys. New keys count as pressed this tick. */
  setVirtual(keys: Record<string, boolean>): void {
    const next = new Set(Object.entries(keys).filter(([, v]) => v).map(([k]) => k.toLowerCase()));
    for (const k of next) if (!this.virtual.has(k) && !this.real.has(k)) this.edges.add(k);
    this.virtual = next;
  }
  /** Test hook: a single press (edge) delivered on the next tick. */
  tap(k: KeyName): void { this.edges.add(k.toLowerCase()); }

  /** Called by the game after each simulation tick. */
  endTick(dt: number): void {
    this.edges.clear();
    for (const k of this.heldFor.keys()) if (!this.down(k)) this.heldFor.delete(k);
    for (const k of this.real) this.heldFor.set(k, (this.heldFor.get(k) ?? 0) + dt);
    for (const k of this.virtual) if (!this.real.has(k)) this.heldFor.set(k, (this.heldFor.get(k) ?? 0) + dt);
  }
}
