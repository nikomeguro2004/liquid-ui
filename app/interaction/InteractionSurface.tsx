"use client";

import { InteractionContextProvider } from "./InteractionContext";
import { WebGLDisplacementLayer } from "./WebGLDisplacementLayer";

export function InteractionSurface() {
  return (
    <InteractionContextProvider>
      <div className="interaction-surface">
        <WebGLDisplacementLayer />
      </div>
    </InteractionContextProvider>
  );
}