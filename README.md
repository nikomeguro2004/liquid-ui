# Cursor Interaction Surface

A fullscreen, shader-driven interaction instrument built with Next.js App Router, React, Three.js, and GLSL.

This project intentionally renders a single living visual surface, not a traditional website UI. The screen starts black and dormant. Cursor motion injects energy and pigment into a GPU simulation that diffuses, mixes, and relaxes over time.

## What It Does

- Runs as a fullscreen black surface with no navigation, cards, or UI controls.
- Uses a single centralized RAF-driven interaction loop.
- Simulates temporal memory with ping-pong render targets.
- Reacts to cursor position, velocity, and activity (stored in refs, outside React render state).
- Mixes persistent pigment in a separate color simulation pass.
- Produces silk-like depth, flow, and highlights in a final display pass.

## Controls

- Move cursor: injects force and color into the field.
- Slow movement: softer, lower-energy diffusion.
- Fast movement: brighter, stronger influence and richer mixing.
- Click anywhere: cycles to the next pigment and injects a pulse of that color.
- Pause/hover: field keeps reacting briefly, then relaxes gradually.

## Hidden Force Zones

These zones are invisible and discovered through exploration:

- Center region: inward pull.
- Left region: clockwise rotational bias.
- Right region: counter-clockwise rotational bias.
- Edges: outward reflection force.
- Corners: amplified energy and color response.

## Architecture

### 1) Cursor Engine

File: app/interaction/InteractionContext.tsx

- Tracks raw and smoothed cursor position.
- Computes velocity, acceleration, speed, direction, and activity.
- Maintains pigment state (current/previous index, transition, click pulse).
- Publishes one frame subscription API used by the renderer.

### 2) WebGL Simulation Layer

File: app/interaction/WebGLDisplacementLayer.tsx

- Field simulation shader:
	- propagates velocity/energy,
	- applies cursor injection and hidden-zone forces,
	- decays energy for physical relaxation.
- Color simulation shader:
	- advects pigment using field velocity,
	- diffuses neighboring color,
	- deposits pigment from motion + click pulse,
	- preserves color memory across frames.
- Display shader:
	- displaces sampling with field velocity,
	- computes depth/structure from gradients,
	- adds realistic lighting, clearcoat, and subtle bloom.

### 3) Surface Composition

Files:

- app/interaction/InteractionSurface.tsx
- app/page.tsx
- app/globals.css

Renders only one fullscreen canvas layer.

## Rendering Pipeline

Each frame:

1. Read previous field texture.
2. Simulate next field texture (force + propagation + decay).
3. Read previous color texture and current field texture.
4. Simulate next color texture (advection + diffusion + pigment deposit).
5. Render final fullscreen display pass.
6. Swap read/write targets for both field and color buffers.

## Project Structure

```text
app/
	globals.css
	layout.tsx
	page.tsx
	interaction/
		InteractionContext.tsx
		InteractionSurface.tsx
		WebGLDisplacementLayer.tsx
```

## Stack

- Next.js 16 (App Router)
- React 19
- Three.js
- GLSL shaders (fragment simulation + display)
- TypeScript

## Local Development

Install dependencies:

```bash
npm install
```

Run development server:

```bash
npm run dev
```

Build production bundle:

```bash
npm run build
```

Start production server:

```bash
npm run start
```

Run lint:

```bash
npm run lint
```

## Performance Notes

- Simulation is GPU-based and uses fixed-size render targets.
- No per-frame React re-renders are used for interaction updates.
- Cursor and pigment state are refs to keep the main loop lightweight.
- The renderer clamps pixel ratio for stability on high-DPI displays.

## Troubleshooting

If the canvas appears static:

- Move the cursor to inject energy.
- Ensure WebGL is available in the browser.
- Hard refresh after shader edits to clear stale compiled programs.

If performance drops:

- Reduce SIMULATION_SIZE in app/interaction/WebGLDisplacementLayer.tsx.
- Close other GPU-heavy tabs/windows.

If colors feel too aggressive or too muted:

- Tune pigment palette and deposit values in app/interaction/WebGLDisplacementLayer.tsx.
- Tune activity interpolation in app/interaction/InteractionContext.tsx.
