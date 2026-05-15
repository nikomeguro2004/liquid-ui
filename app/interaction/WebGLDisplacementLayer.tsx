"use client";

import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import {
  useCursorStateRef,
  useInteractionFrame,
  usePigmentStateRef,
} from "./InteractionContext";

const vertexShader = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`;

const fieldSimulationFragmentShader = `
precision highp float;

uniform sampler2D previousField;
uniform vec2 cursorPosition;
uniform vec2 cursorVelocity;
uniform float cursorSpeed;
uniform float activity;
uniform vec2 simulationResolution;

varying vec2 vUv;

vec4 sampleField(vec2 uv) {
  return texture2D(previousField, clamp(uv, vec2(0.0), vec2(1.0)));
}

void main() {
  vec2 uv = vUv;
  vec2 texel = 1.0 / simulationResolution;

  vec4 centerSample = sampleField(uv);
  vec4 northSample = sampleField(uv + vec2(0.0, texel.y));
  vec4 southSample = sampleField(uv - vec2(0.0, texel.y));
  vec4 eastSample = sampleField(uv + vec2(texel.x, 0.0));
  vec4 westSample = sampleField(uv - vec2(texel.x, 0.0));

  vec2 velocity = centerSample.xy * 2.0 - 1.0;
  float energy = centerSample.z;

  vec2 laplacianVelocity =
    ((northSample.xy + southSample.xy + eastSample.xy + westSample.xy) * 0.25 - centerSample.xy) * 2.0;
  float laplacianEnergy =
    ((northSample.z + southSample.z + eastSample.z + westSample.z) * 0.25 - centerSample.z);

  vec2 toCursor = uv - cursorPosition;
  float dist = length(toCursor) + 0.0001;
  float speedNorm = clamp(cursorSpeed / 1800.0, 0.0, 1.0);
  float influence = exp(-dist * 19.2) * (0.12 + activity * 0.88);

  vec2 cursorDir = normalize(cursorVelocity + vec2(0.0001, 0.0001));
  vec2 radialDir = normalize(-toCursor);
  vec2 tangentDir = vec2(-radialDir.y, radialDir.x);

  vec2 injectedForce = vec2(0.0);
  injectedForce += cursorDir * influence * (0.0012 + speedNorm * 0.0105);
  injectedForce += tangentDir * influence * (0.00075 + speedNorm * 0.0054);

  float centerPull = smoothstep(0.46, 0.0, dist) * 0.0023 * activity;
  injectedForce += radialDir * centerPull;

  float leftZone = smoothstep(0.22, 0.02, abs(uv.x - 0.18));
  float rightZone = smoothstep(0.22, 0.02, abs(uv.x - 0.82));
  float topZone = smoothstep(0.22, 0.02, abs(uv.y - 0.18));
  float bottomZone = smoothstep(0.22, 0.02, abs(uv.y - 0.82));
  injectedForce += tangentDir * influence * leftZone * 0.0022;
  injectedForce -= tangentDir * influence * rightZone * 0.0022;
  injectedForce += tangentDir * influence * topZone * 0.0022;
  injectedForce -= tangentDir * influence * bottomZone * 0.0022;

  float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float edgeMask = 1.0 - smoothstep(0.0, 0.08, edgeDist);
  vec2 edgeDir = normalize(uv - vec2(0.5) + vec2(0.0001, 0.0001));
  injectedForce += edgeDir * edgeMask * (0.0008 + speedNorm * 0.0032) * activity;

  velocity += laplacianVelocity * 0.16;
  velocity += injectedForce;
  velocity *= mix(0.994, 0.9885, activity);

  float cornerMask = smoothstep(0.72, 1.0, length((uv - vec2(0.5)) * 1.4142));
  energy += influence * (0.014 + speedNorm * 0.03);
  energy += influence * cornerMask * (0.004 + speedNorm * 0.01);
  energy += length(velocity) * 0.05;
  energy += laplacianEnergy * 0.22;
  energy *= mix(0.9987, 0.996, activity);
  energy = clamp(energy, 0.0, 1.0);

  vec2 packedVelocity = clamp(velocity * 0.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(packedVelocity, energy, 1.0);
}
`;

const colorSimulationFragmentShader = `
precision highp float;

uniform sampler2D previousColor;
uniform sampler2D fieldTexture;
uniform vec2 cursorPosition;
uniform float cursorSpeed;
uniform float activity;
uniform vec2 simulationResolution;
uniform vec3 pigmentFrom;
uniform vec3 pigmentTo;
uniform float pigmentBlend;
uniform float clickPulse;

varying vec2 vUv;

vec3 sampleColor(vec2 uv) {
  return texture2D(previousColor, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
}

void main() {
  vec2 uv = vUv;
  vec2 texel = 1.0 / simulationResolution;

  vec4 field = texture2D(fieldTexture, uv);
  vec2 velocity = field.xy * 2.0 - 1.0;
  vec2 flow = normalize(velocity + vec2(0.0001, 0.0001));
  float energy = field.z;

  vec2 advectionOffset = velocity * (0.0024 + energy * 0.0085);
  vec3 advected = sampleColor(uv - advectionOffset);

  vec3 north = sampleColor(uv + vec2(0.0, texel.y));
  vec3 south = sampleColor(uv - vec2(0.0, texel.y));
  vec3 east = sampleColor(uv + vec2(texel.x, 0.0));
  vec3 west = sampleColor(uv - vec2(texel.x, 0.0));
  vec3 neighborMix = (north + south + east + west) * 0.25;

  float diffusion = 0.018 + energy * 0.045;
  vec3 color = mix(advected, neighborMix, diffusion);

  float dist = length(uv - cursorPosition);
  float speedNorm = clamp(cursorSpeed / 2100.0, 0.0, 1.0);
  float influence = exp(-dist * 19.4) * (0.05 + activity * 0.95);

  vec3 pigment = mix(pigmentFrom, pigmentTo, smoothstep(0.0, 1.0, pigmentBlend));
  vec3 companionPigment = clamp(mix(pigment.bgr, vec3(1.0) - pigment, 0.32), 0.0, 1.0);
  float companionMix = smoothstep(0.18, 0.86, speedNorm) * (0.35 + energy * 0.65);
  vec3 activePigment = mix(pigment, companionPigment, companionMix * 0.58);

  float pulseSpread = mix(1.0, 1.45, clickPulse);
  float pulseInfluence = exp(-dist * (15.5 / pulseSpread));
  float deposit =
    (influence + pulseInfluence * clickPulse * 0.35) *
    (0.009 + speedNorm * 0.028) *
    (1.0 + clickPulse * 0.95);
  color += activePigment * deposit;

  float flowAngle = atan(flow.y, flow.x);
  mat2 rot = mat2(cos(flowAngle), -sin(flowAngle), sin(flowAngle), cos(flowAngle));
  vec2 weaveUv = rot * (uv - vec2(0.5));

  float silkA =
    sin(weaveUv.x * 270.0 + velocity.y * 9.0) *
    sin(weaveUv.y * 210.0 - velocity.x * 8.0);
  float silkB = sin((weaveUv.x + weaveUv.y) * 320.0) * sin((weaveUv.x - weaveUv.y) * 160.0);
  float silkC = sin(weaveUv.x * 500.0) * sin(weaveUv.y * 500.0);
  float weave = silkA * 0.5 + silkB * 0.3 + silkC * 0.2;
  color += activePigment * weave * influence * 0.0031;

  color *= mix(0.99955, 0.99845, activity);
  color += activePigment * energy * 0.0011;
  color = clamp(color, 0.0, 1.0);

  gl_FragColor = vec4(color, max(max(color.r, color.g), color.b));
}
`;

const displayFragmentShader = `
precision highp float;

uniform sampler2D fieldTexture;
uniform sampler2D colorTexture;
uniform vec2 resolution;
uniform vec2 simulationResolution;

varying vec2 vUv;

float computeLuma(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec2 uv = vUv;
  vec2 fieldTexel = 1.0 / simulationResolution;
  vec2 colorTexel = 1.0 / simulationResolution;

  vec4 field = texture2D(fieldTexture, uv);
  vec2 velocity = field.xy * 2.0 - 1.0;
  float energy = field.z;

  vec2 displacedUv = clamp(uv + velocity * (0.0055 + energy * 0.019), vec2(0.0), vec2(1.0));
  vec2 aberrationOffset = velocity * energy * 0.003;
  vec3 colorBase;
  colorBase.r = texture2D(colorTexture, clamp(displacedUv + aberrationOffset, vec2(0.0), vec2(1.0))).r;
  colorBase.g = texture2D(colorTexture, displacedUv).g;
  colorBase.b = texture2D(colorTexture, clamp(displacedUv - aberrationOffset, vec2(0.0), vec2(1.0))).b;

  vec2 flow = normalize(velocity + vec2(0.0001, 0.0001));
  vec2 crossFlow = vec2(-flow.y, flow.x);

  vec3 alongA = texture2D(colorTexture, displacedUv + flow * 0.008).rgb;
  vec3 alongB = texture2D(colorTexture, displacedUv - flow * 0.008).rgb;
  vec3 crossA = texture2D(colorTexture, displacedUv + crossFlow * 0.006).rgb;
  vec3 crossB = texture2D(colorTexture, displacedUv - crossFlow * 0.006).rgb;

  vec3 directionalContrast = abs((alongA + alongB) - (crossA + crossB));
  float anisotropy = clamp(dot(directionalContrast, vec3(0.3333)), 0.0, 1.0);

  float eLeft = texture2D(fieldTexture, uv - vec2(fieldTexel.x * 1.8, 0.0)).z;
  float eRight = texture2D(fieldTexture, uv + vec2(fieldTexel.x * 1.8, 0.0)).z;
  float eDown = texture2D(fieldTexture, uv - vec2(0.0, fieldTexel.y * 1.8)).z;
  float eUp = texture2D(fieldTexture, uv + vec2(0.0, fieldTexel.y * 1.8)).z;

  vec2 grad = vec2(eRight - eLeft, eUp - eDown);
  float structure = clamp(length(grad) * 9.8 + length(velocity) * 1.55, 0.0, 1.0);
  float depth = clamp(energy * 0.95 + structure * 0.76, 0.0, 1.0);

  vec3 normal = normalize(vec3(-grad.x * 7.2, -grad.y * 7.2, 1.0));
  vec3 keyLight = normalize(vec3(0.42, 0.36, 0.83));
  vec3 rimLight = normalize(vec3(-0.58, 0.16, 0.8));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);

  float ndlKey = max(dot(normal, keyLight), 0.0);
  float ndlRim = max(dot(normal, rimLight), 0.0);
  float specKey = pow(max(dot(reflect(-keyLight, normal), viewDir), 0.0), 34.0);
  float specRim = pow(max(dot(reflect(-rimLight, normal), viewDir), 0.0), 58.0);

  vec3 glowBlur =
    texture2D(colorTexture, displacedUv + flow * colorTexel * 9.0).rgb +
    texture2D(colorTexture, displacedUv - flow * colorTexel * 9.0).rgb +
    texture2D(colorTexture, displacedUv + crossFlow * colorTexel * 8.0).rgb +
    texture2D(colorTexture, displacedUv - crossFlow * colorTexel * 8.0).rgb;
  glowBlur *= 0.25;
  vec3 bloom = glowBlur * (0.06 + depth * 0.25);

  float luma = computeLuma(colorBase);
  float maxChannel = max(max(colorBase.r, colorBase.g), colorBase.b);
  float minChannel = min(min(colorBase.r, colorBase.g), colorBase.b);
  float sat = maxChannel - minChannel;
  float vibrance = 1.0 + (1.0 - sat) * 0.52;
  vec3 vibrant = mix(vec3(luma), colorBase, 1.42 * vibrance);

  vec3 diffuse = vibrant * (0.24 + ndlKey * 0.61 + ndlRim * 0.27);
  vec3 clearcoat = vec3(0.24, 0.28, 0.33) * (specKey * 0.68 + specRim * 0.48 + anisotropy * 0.22);
  float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.4);
  vec3 subsurface = vibrant * fresnel * (0.11 + energy * 0.28);

  vec3 color = diffuse + bloom + clearcoat + subsurface + vibrant * energy * 0.56;
  float reveal = clamp(depth * 1.12 + energy * 0.52, 0.0, 1.0);
  float revealFloor = 0.14 + depth * 0.06;
  vec3 baseLift = vec3(0.008, 0.009, 0.012);
  color = mix(baseLift, color + baseLift * 0.75, clamp(revealFloor + reveal * 0.78, 0.0, 1.0));

  color = 1.0 - exp(-color * 1.52);

  float vignette = smoothstep(1.02, 0.08, length(uv - vec2(0.5)));
  color *= 0.84 + vignette * 0.16;

  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) * 52.9829189);
  color += (grain - 0.5) * 0.003 * (0.22 + depth * 0.78);

  color = clamp(color, 0.0, 1.0);

  gl_FragColor = vec4(color, 1.0);
}
`;

const SIMULATION_SIZE = 384;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const PIGMENT_PALETTE = [
  new THREE.Color(0.12, 0.42, 1.0),
  new THREE.Color(0.08, 0.9, 0.92),
  new THREE.Color(0.86, 0.28, 1.0),
  new THREE.Color(1.0, 0.55, 0.16),
  new THREE.Color(0.24, 0.96, 0.52),
  new THREE.Color(1.0, 0.24, 0.62),
  new THREE.Color(1.0, 0.84, 0.0), // Gold
  new THREE.Color(0.36, 0.0, 1.0), // Deep Purple
  new THREE.Color(0.0, 0.8, 0.4), // Emerald Green
];

export function WebGLDisplacementLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useCursorStateRef();
  const pigmentRef = usePigmentStateRef();
  const drawRef = useRef<((deltaTime?: number) => void) | null>(null);
  const viewportRef = useRef({ width: 1, height: 1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: false,
        antialias: false,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 1);

    const fieldScene = new THREE.Scene();
    const colorScene = new THREE.Scene();
    const displayScene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const fieldUniforms = {
      previousField: { value: null as THREE.Texture | null },
      cursorPosition: { value: new THREE.Vector2(0.5, 0.5) },
      cursorVelocity: { value: new THREE.Vector2(0, 0) },
      cursorSpeed: { value: 0 },
      activity: { value: 0 },
      simulationResolution: {
        value: new THREE.Vector2(SIMULATION_SIZE, SIMULATION_SIZE),
      },
    };

    const colorUniforms = {
      previousColor: { value: null as THREE.Texture | null },
      fieldTexture: { value: null as THREE.Texture | null },
      cursorPosition: { value: new THREE.Vector2(0.5, 0.5) },
      cursorSpeed: { value: 0 },
      activity: { value: 0 },
      simulationResolution: {
        value: new THREE.Vector2(SIMULATION_SIZE, SIMULATION_SIZE),
      },
      pigmentFrom: { value: new THREE.Vector3(0.15, 0.34, 0.95) },
      pigmentTo: { value: new THREE.Vector3(0.15, 0.34, 0.95) },
      pigmentBlend: { value: 1 },
      clickPulse: { value: 0 },
    };

    const displayUniforms = {
      fieldTexture: { value: null as THREE.Texture | null },
      colorTexture: { value: null as THREE.Texture | null },
      resolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      simulationResolution: {
        value: new THREE.Vector2(SIMULATION_SIZE, SIMULATION_SIZE),
      },
    };

    const geometry = new THREE.PlaneGeometry(2, 2);
    const fieldMaterial = new THREE.ShaderMaterial({
      uniforms: fieldUniforms,
      vertexShader,
      fragmentShader: fieldSimulationFragmentShader,
    });
    const colorMaterial = new THREE.ShaderMaterial({
      uniforms: colorUniforms,
      vertexShader,
      fragmentShader: colorSimulationFragmentShader,
    });
    const displayMaterial = new THREE.ShaderMaterial({
      uniforms: displayUniforms,
      vertexShader,
      fragmentShader: displayFragmentShader,
    });

    const fieldMesh = new THREE.Mesh(geometry, fieldMaterial);
    const colorMesh = new THREE.Mesh(geometry, colorMaterial);
    const displayMesh = new THREE.Mesh(geometry, displayMaterial);
    fieldScene.add(fieldMesh);
    colorScene.add(colorMesh);
    displayScene.add(displayMesh);

    const createTarget = () =>
      new THREE.WebGLRenderTarget(SIMULATION_SIZE, SIMULATION_SIZE, {
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
      });

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      drawRef.current = null;
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);

    let readFieldTarget = createTarget();
    let writeFieldTarget = createTarget();
    let readColorTarget = createTarget();
    let writeColorTarget = createTarget();

    renderer.setRenderTarget(readFieldTarget);
    renderer.clear();
    renderer.setRenderTarget(writeFieldTarget);
    renderer.clear();
    renderer.setRenderTarget(readColorTarget);
    renderer.clear();
    renderer.setRenderTarget(writeColorTarget);
    renderer.clear();
    renderer.setRenderTarget(null);

    const resize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;

      viewportRef.current.width = Math.max(1, width);
      viewportRef.current.height = Math.max(1, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(viewportRef.current.width, viewportRef.current.height, false);
      displayUniforms.resolution.value.set(
        viewportRef.current.width,
        viewportRef.current.height,
      );
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });

    drawRef.current = () => {
      if (document.hidden) {
        return;
      }

      const cursor = cursorRef.current;
      const pigmentState = pigmentRef.current;
      const viewport = viewportRef.current;

      const normalizedX = clamp01(cursor.smoothPosition.x / viewport.width);
      const normalizedY = clamp01(1 - cursor.smoothPosition.y / viewport.height);
      const velocityX = Math.max(-1, Math.min(1, cursor.velocity.x / viewport.width));
      const velocityY = Math.max(-1, Math.min(1, -cursor.velocity.y / viewport.height));

      fieldUniforms.cursorPosition.value.set(normalizedX, normalizedY);
      fieldUniforms.cursorVelocity.value.set(velocityX, velocityY);
      fieldUniforms.cursorSpeed.value = cursor.speed;
      fieldUniforms.activity.value = cursor.activity;
      fieldUniforms.previousField.value = readFieldTarget.texture;

      renderer.setRenderTarget(writeFieldTarget);
      renderer.render(fieldScene, camera);

      const fromColor =
        PIGMENT_PALETTE[
          ((pigmentState.previousIndex % PIGMENT_PALETTE.length) +
            PIGMENT_PALETTE.length) %
            PIGMENT_PALETTE.length
        ];
      const toColor =
        PIGMENT_PALETTE[
          ((pigmentState.currentIndex % PIGMENT_PALETTE.length) +
            PIGMENT_PALETTE.length) %
            PIGMENT_PALETTE.length
        ];

      colorUniforms.previousColor.value = readColorTarget.texture;
      colorUniforms.fieldTexture.value = writeFieldTarget.texture;
      colorUniforms.cursorPosition.value.set(normalizedX, normalizedY);
      colorUniforms.cursorSpeed.value = cursor.speed;
      colorUniforms.activity.value = cursor.activity;
      colorUniforms.pigmentFrom.value.set(fromColor.r, fromColor.g, fromColor.b);
      colorUniforms.pigmentTo.value.set(toColor.r, toColor.g, toColor.b);
      colorUniforms.pigmentBlend.value = pigmentState.transition;
      colorUniforms.clickPulse.value = pigmentState.clickPulse;

      renderer.setRenderTarget(writeColorTarget);
      renderer.render(colorScene, camera);

      displayUniforms.fieldTexture.value = writeFieldTarget.texture;
      displayUniforms.colorTexture.value = writeColorTarget.texture;
      renderer.setRenderTarget(null);
      renderer.render(displayScene, camera);

      const tempField = readFieldTarget;
      readFieldTarget = writeFieldTarget;
      writeFieldTarget = tempField;

      const tempColor = readColorTarget;
      readColorTarget = writeColorTarget;
      writeColorTarget = tempColor;
    };

    return () => {
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      drawRef.current = null;
      geometry.dispose();
      fieldMaterial.dispose();
      colorMaterial.dispose();
      displayMaterial.dispose();
      readFieldTarget.dispose();
      writeFieldTarget.dispose();
      readColorTarget.dispose();
      writeColorTarget.dispose();
      renderer.dispose();
    };
  }, [cursorRef, pigmentRef]);

  const renderFrame = useCallback(() => {
    drawRef.current?.();
  }, []);

  useInteractionFrame(renderFrame);

  return <canvas className="interaction-webgl-layer" ref={canvasRef} aria-hidden="true" />;
}
