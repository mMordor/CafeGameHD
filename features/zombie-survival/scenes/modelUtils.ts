import type { Material, Mesh, Object3D } from "three";

// Frees the GPU buffers and textures of a loaded model. three.js does not do this for objects it did not create
// itself (everything that comes out of a GLTF file), so a view that loads models calls this when it goes away.
export function disposeModel(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of materials) {
      for (const value of Object.values(mat)) {
        const tex = value as { isTexture?: boolean; dispose?: () => void } | null;
        if (tex && tex.isTexture) tex.dispose?.();
      }
      mat.dispose();
    }
  });
}
