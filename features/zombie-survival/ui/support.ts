// Browser capability checks for the game page.

// True when this browser can create a WebGL context. The probe context is released straight away: phones allow
// only a handful of contexts per page and the game needs one.
export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
