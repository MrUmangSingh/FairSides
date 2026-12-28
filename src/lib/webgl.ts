/** Whether this browser can draw in 3D. Apart from the 3D code, so asking doesn't download it. */
export function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}
