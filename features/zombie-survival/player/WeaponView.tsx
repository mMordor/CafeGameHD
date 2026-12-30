"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Box3, Scene, Vector3 } from "three";
import type { Group, Mesh, Object3D } from "three";
import { createPortal, useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GUN_MODEL, LIGHTING } from "../engine/GameConfig";
import type { GameFx } from "../engine/GameFx";
import AssetBoundary from "../scenes/AssetBoundary";
import { disposeModel } from "../scenes/modelUtils";

// The first-person weapon and hands.
//
// Rendering: the weapon lives in its OWN scene which is drawn after the world, on a cleared depth buffer. That
// way the gun always appears in front of everything (it can never poke into a wall you stand next to) while it
// still depth-sorts correctly against itself. The scene has its own lights; the group follows the camera.
// The GLB rifle (CC BY 4.0, see CREDITS.txt) is used when it loads; otherwise a built-in simple model is drawn.

useLoader.preload(GLTFLoader, GUN_MODEL.url);

const SKIN = "#c68b6a";
const SLEEVE = "#2d3b2f";
const METAL = "#2b2f38";
const DARK = "#17191f";

function Box({ color, position, size, rotationX = 0 }: {
  color: string; position: [number, number, number]; size: [number, number, number]; rotationX?: number;
}) {
  return (
    <mesh position={position} rotation-x={rotationX} frustumCulled={false}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.7} />
    </mesh>
  );
}

// Hands and sleeves, placed relative to the gun's centre. u: 0 = muzzle … 1 = stock, v: 0 = bottom … 1 = top.
function Hands({ length, height }: { length: number; height: number }) {
  const at = (u: number, v: number): [number, number, number] => [0, (v - 0.5) * height, (u - 0.5) * length];
  return (
    <group>
      <Box color={SKIN} position={at(0.8, 0.42)} size={[0.07, 0.09, 0.08]} />
      <Box color={SLEEVE} position={[0.02, -0.06, length * 0.5 + 0.2]} size={[0.085, 0.085, 0.34]} rotationX={0.25} />
      <Box color={SKIN} position={at(0.24, 0.3)} size={[0.075, 0.07, 0.12]} />
      <Box color={SLEEVE} position={[-0.05, -0.07, -length * 0.1 + 0.18]} size={[0.08, 0.08, 0.32]} rotationX={0.2} />
    </group>
  );
}

// Built-in fallback model (a simple blocky rifle), centred like the GLB one.
function SimpleGun() {
  const L = GUN_MODEL.lengthMeters;
  return (
    <group>
      <mesh position={[0, 0.025, -L * 0.38]} rotation-x={Math.PI / 2} frustumCulled={false}>
        <cylinderGeometry args={[0.02, 0.02, L * 0.5, 10]} />
        <meshStandardMaterial color={DARK} roughness={0.5} />
      </mesh>
      <Box color={METAL} position={[0, 0, -L * 0.05]} size={[0.07, 0.1, L * 0.5]} />
      <Box color={METAL} position={[0, -0.01, L * 0.3]} size={[0.06, 0.1, L * 0.3]} />
      <Box color={DARK} position={[0, -0.12, -L * 0.02]} size={[0.05, 0.16, 0.07]} rotationX={0.15} />
      <Box color={METAL} position={[0, -0.09, L * 0.2]} size={[0.05, 0.12, 0.06]} />
      <Hands length={L} height={0.18} />
    </group>
  );
}

// The rifle model, rotated so its muzzle (−x in the file) points forward (−z) and scaled to GUN_MODEL.lengthMeters.
function GlbGun() {
  const gltf = useLoader(GLTFLoader, GUN_MODEL.url);
  const { object, scale, size } = useMemo(() => {
    const root: Object3D = gltf.scene.clone(true);
    root.traverse((o) => {
      o.frustumCulled = false;
    });
    const box = new Box3().setFromObject(root);
    const dims = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    root.position.set(-center.x, -center.y, -center.z); // centre the model on the group's origin
    return { object: root, scale: GUN_MODEL.lengthMeters / dims.x, size: dims };
  }, [gltf]);

  // leaving the game page: release the model's GPU memory and drop it from the loader cache (a return visit reloads it)
  useEffect(
    () => () => {
      disposeModel(object);
      useLoader.clear(GLTFLoader, GUN_MODEL.url);
    },
    [object]
  );

  return (
    <group>
      <group rotation-y={-Math.PI / 2} scale={scale}>
        <primitive object={object} />
      </group>
      <Hands length={GUN_MODEL.lengthMeters} height={size.y * scale} />
    </group>
  );
}

export default function WeaponView({ fx }: { fx: GameFx }) {
  const camera = useThree((s) => s.camera);
  const weaponScene = useMemo(() => new Scene(), []);
  const rig = useRef<Group>(null);
  const model = useRef<Group>(null);
  const flash = useRef<Mesh>(null);

  // Take over the render loop (priority > 0, so this runs after every other frame callback, e.g. the camera rig):
  // pose the weapon, draw the world, clear depth, draw the weapon on top.
  useFrame(({ gl, scene, camera: cam }) => {
    const g = rig.current;
    const m = model.current;
    if (g && m) {
      g.position.copy(camera.position);
      g.quaternion.copy(camera.quaternion);

      const kick = fx.weaponKick;
      const dip = fx.reloadProgress >= 0 ? Math.sin(Math.PI * fx.reloadProgress) : 0; // 0 → 1 → 0 over the reload
      const [ox, oy, oz] = GUN_MODEL.offset;
      m.position.set(ox, oy - dip * 0.26, oz + kick * 0.06);
      m.rotation.set(kick * 0.08 - dip * 0.55, 0, -dip * 0.3);
      if (flash.current) flash.current.visible = fx.gameTime < fx.flashUntil;
    }

    gl.autoClear = true;
    gl.render(scene, cam);
    gl.autoClear = false;
    gl.clearDepth();
    gl.render(weaponScene, cam);
    gl.autoClear = true;
  }, 1);

  return createPortal(
    <>
      <ambientLight intensity={LIGHTING.weaponAmbient} />
      <hemisphereLight args={[LIGHTING.hemisphereSky, LIGHTING.hemisphereGround, LIGHTING.weaponHemisphere]} />
      <group ref={rig}>
        <group ref={model}>
          <AssetBoundary label="weapon model" fallback={<SimpleGun />}>
            <Suspense fallback={<SimpleGun />}>
              <GlbGun />
            </Suspense>
          </AssetBoundary>
          <mesh
            ref={flash}
            position={[0, GUN_MODEL.muzzleY, -GUN_MODEL.lengthMeters / 2 - 0.03]}
            visible={false}
            frustumCulled={false}
          >
            <sphereGeometry args={[0.06, 8, 8]} />
            <meshBasicMaterial color="#ffd36b" transparent opacity={0.95} />
          </mesh>
        </group>
      </group>
    </>,
    weaponScene
  );
}
