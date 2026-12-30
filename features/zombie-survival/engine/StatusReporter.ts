// Tells the UI when the game leaves "playing" (wave cleared / player died), exactly once per such change.
// It re-arms every time the game goes back to "playing", so the SECOND, third… wave clear is reported too.
// (A one-shot flag that never reset was the bug that stopped the game after wave 2.)
import type { GameStatus } from "./GameManager";

export function createStatusReporter(onStatus: (status: "intermission" | "gameover") => void) {
  let reported = false;
  return {
    check(status: GameStatus): void {
      if (status === "playing") {
        reported = false;
        return;
      }
      if (!reported) {
        reported = true;
        onStatus(status);
      }
    },
  };
}
