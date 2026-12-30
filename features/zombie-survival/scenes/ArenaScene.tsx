"use client";

import { BackSide } from "three";
import { ARENA, LIGHTING } from "../engine/GameConfig";
import type { PresetSettings } from "../engine/GameConfig";
import { OBSTACLES } from "../engine/arenaLayout";

// Obstacle colours by kind (the id prefix), so the layout file stays free of styling.
const COLORS: Record<string, string> = {
  crate: "#8a6544",
  wall: "#6a7080",
  barrel: "#9a3d36",
  pillar: "#7a7f8c",
};

// The circular arena: ground, boundary wall, obstacles and lights. Static scene content only —
// no per-frame work, so it costs nothing after the first render.
export default function ArenaScene({ preset }: { preset: PresetSettings }) {
  const R = ARENA.radius;
  const shadows = preset.shadows;

  return (
    <>
      <color attach="background" args={[LIGHTING.background]} />
      <fog attach="fog" args={[LIGHTING.background, 18, preset.fogFar]} />

      <hemisphereLight args={[LIGHTING.hemisphereSky, LIGHTING.hemisphereGround, LIGHTING.hemisphereIntensity]} />
      <ambientLight intensity={LIGHTING.ambientIntensity} />
      <directionalLight
        position={[12, 22, 8]}
        color={LIGHTING.sunColor}
        intensity={LIGHTING.sunIntensity}
        castShadow={shadows}
        shadow-mapSize-width={preset.shadowMapSize}
        shadow-mapSize-height={preset.shadowMapSize}
        shadow-camera-left={-R}
        shadow-camera-right={R}
        shadow-camera-top={R}
        shadow-camera-bottom={-R}
        shadow-camera-near={1}
        shadow-camera-far={70}
        shadow-bias={-0.0005}
      />

      {/* ground */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow={shadows}>
        <circleGeometry args={[R, 72]} />
        <meshStandardMaterial color={LIGHTING.ground} roughness={0.95} />
      </mesh>
      {/* start-area ring and an outer ring: purely visual landmarks for orientation */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
        <ringGeometry args={[ARENA.spawnClearRadius - 0.12, ARENA.spawnClearRadius, 64]} />
        <meshBasicMaterial color="#ff5b3a" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
        <ringGeometry args={[R - 1.2, R - 1.05, 96]} />
        <meshBasicMaterial color="#6a7388" />
      </mesh>

      {/* boundary wall, drawn from the inside (BackSide) so the player sees it but never clips into it */}
      <mesh position-y={ARENA.wallHeight / 2}>
        <cylinderGeometry args={[R, R, ARENA.wallHeight, 72, 1, true]} />
        <meshStandardMaterial color={LIGHTING.wall} roughness={1} side={BackSide} />
      </mesh>
      <mesh position-y={1.1}>
        <cylinderGeometry args={[R - 0.02, R - 0.02, 0.18, 72, 1, true]} />
        <meshBasicMaterial color="#ff3b30" side={BackSide} />
      </mesh>

      {/* obstacles */}
      {OBSTACLES.map((o) => {
        const color = COLORS[o.id.split("-")[0]] ?? "#555";
        return o.kind === "box" ? (
          <mesh key={o.id} position={[o.x, o.h / 2, o.z]} rotation-y={o.rotY} castShadow={shadows} receiveShadow={shadows}>
            <boxGeometry args={[o.w, o.h, o.d]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        ) : (
          <mesh key={o.id} position={[o.x, o.h / 2, o.z]} castShadow={shadows} receiveShadow={shadows}>
            <cylinderGeometry args={[o.radius, o.radius, o.h, 20]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        );
      })}
    </>
  );
}
