"use client";

import dynamic from "next/dynamic";

// three.js needs WebGL and browser APIs, so the whole game is loaded on the client only.
const GameRoot = dynamic(() => import("./GameRoot"), {
  ssr: false,
  loading: () => (
    <div className="za-loading" role="status">
      در حال بارگذاری بازی…
    </div>
  ),
});

export default function ZombieArenaClient() {
  return <GameRoot />;
}
