"use client";

import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import { useCursorStateRef, useInteractionFrame } from "./InteractionContext";

const vertexShader = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`;

const fragmentShader = `
precision highp float;

uniform vec2 cursor;
uniform float velocity;
uniform float time;
uniform vec2 resolution;
uniform float interactionStrength;

varying vec2 vUv;

void main() {
  vec2 uv = vUv;
  vec2 delta = uv - cursor;
  float dist = length(delta);

  float ripple = exp(-dist * 20.0) * sin(dist * 110.0 - time * 4.2);
  float disp = ripple * 0.0042 * interactionStrength;
  vec2 n = normalize(delta + vec2(0.0001));
  vec2 displaced = uv + n * disp;

  float forceField = exp(-dist * 8.0) * (0.18 + velocity * 0.28) * interactionStrength;
  float tension = smoothstep(0.62, 0.0, dist) * 0.08 * interactionStrength;

  vec3 base = vec3(0.940, 0.952, 0.962);
  vec3 tint = vec3(0.792, 0.850, 0.886);
  vec3 color = mix(base, tint, forceField + tension);

  color += vec3(displaced.x - uv.x, displaced.y - uv.y, 0.0) * 3.6;

  gl_FragColor = vec4(color, 0.72);
}
`;

export function WebGLDisplacementLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useCursorStateRef();
  const drawRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const uniforms = {
      cursor: { value: new THREE.Vector2(0.5, 0.5) },
      velocity: { value: 0 },
      time: { value: 0 },
      resolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      interactionStrength: { value: 0 },
    };

    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    const resize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;

      renderer.setSize(width, height, false);
      uniforms.resolution.value.set(width, height);
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });

    drawRef.current = () => {
      const cursor = cursorRef.current;
      const normalizedX = cursor.smoothPosition.x / window.innerWidth;
      const normalizedY = 1 - cursor.smoothPosition.y / window.innerHeight;

      uniforms.cursor.value.set(normalizedX, normalizedY);
      uniforms.velocity.value = Math.min(cursor.speed / 1200, 1);
      uniforms.time.value = cursor.time;
      uniforms.interactionStrength.value = cursor.interactionStrength;

      renderer.render(scene, camera);
    };

    return () => {
      window.removeEventListener("resize", resize);
      drawRef.current = null;
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [cursorRef]);

  const renderFrame = useCallback(() => {
    drawRef.current?.();
  }, []);

  useInteractionFrame(renderFrame);

  return <canvas className="interaction-webgl-layer" ref={canvasRef} aria-hidden="true" />;
}