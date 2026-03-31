"use client";

import { CursorTrailLayer } from "./CursorTrailLayer";
import { InteractionContextProvider } from "./InteractionContext";
import { WebGLDisplacementLayer } from "./WebGLDisplacementLayer";

type Props = {
  children: React.ReactNode;
};

export function InteractionSurface({ children }: Props) {
  return (
    <InteractionContextProvider>
      <div className="interaction-surface">
        <WebGLDisplacementLayer />
        <CursorTrailLayer />
        <div className="interaction-content-layer">{children}</div>
      </div>
    </InteractionContextProvider>
  );
}