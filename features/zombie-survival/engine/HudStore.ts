// The only game state React renders. It changes on events (a shot, a reload, a hit), never per frame,
// and the HUD subscribes with useSyncExternalStore.
export type HudState = {
  ammo: number;
  magazine: number;
  reloading: boolean;
  hitTick: number; // increments on every hit: the hit marker restarts its animation on change
  lastHitKilled: boolean;
  health: number;
  maxHealth: number;
  score: number;
  coins: number;
  wave: number;
  remaining: number; // zombies left in the wave
  countdown: number; // whole seconds until the wave starts (0 = running)
  damageTick: number; // increments whenever the player is hurt: restarts the red flash
};

export type HudStore = {
  get: () => HudState;
  set: (patch: Partial<HudState>) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createHudStore(initial: Partial<HudState> = {}): HudStore {
  let state: HudState = {
    ammo: 0, magazine: 0, reloading: false, hitTick: 0, lastHitKilled: false,
    health: 100, maxHealth: 100, score: 0, coins: 0, wave: 1, remaining: 0, countdown: 0, damageTick: 0,
    ...initial,
  };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch }; // a new object each time, as useSyncExternalStore requires
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
