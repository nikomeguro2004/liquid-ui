"use client";

import {
  createContext,
  type MutableRefObject,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

type Vec2 = { x: number; y: number };

type CursorState = {
  rawPosition: Vec2;
  smoothPosition: Vec2;
  velocity: Vec2;
  acceleration: Vec2;
  direction: Vec2;
  influenceRadius: number;
  interactionStrength: number;
  speed: number;
  currentZoneId: string | null;
  zoneInteractive: boolean;
  time: number;
};

type InteractionNodeConfig = {
  radius: number;
  strength: number;
  stiffness: number;
  damping: number;
  zoneId?: string;
};

type InteractionNodeState = {
  id: string;
  getElement: () => HTMLElement | null;
  config: InteractionNodeConfig;
  offset: Vec2;
  velocity: Vec2;
  scale: number;
  scaleVelocity: number;
  distortionStrength: number;
  distanceToCursor: number;
  activationThreshold: number;
  snapshot: InteractionNodeSnapshot;
};

type InteractionNodeSnapshot = {
  offsetX: number;
  offsetY: number;
  scale: number;
  distortionStrength: number;
  distanceToCursor: number;
};

type ZoneConfig = {
  id: string;
  getElement: () => HTMLElement | null;
  interactive: boolean;
};

type InteractionNodeOptions = {
  strength?: number;
  radius?: number;
  stiffness?: number;
  damping?: number;
  zoneId?: string;
};

type InteractionFrameSubscriber = (time: number) => void;

type InteractionContextValue = {
  cursorRef: MutableRefObject<CursorState>;
  registerInteractionNode: (
    getElement: () => HTMLElement | null,
    options?: InteractionNodeOptions,
  ) => string;
  unregisterInteractionNode: (id: string) => void;
  getNodeSnapshot: (id: string) => InteractionNodeSnapshot;
  subscribeNode: (id: string, callback: () => void) => () => void;
  subscribeFrame: (callback: InteractionFrameSubscriber) => () => void;
  registerInteractionZone: (id: string, getElement: () => HTMLElement | null) => void;
  unregisterInteractionZone: (id: string) => void;
  enableInteractionZone: (id: string) => void;
  disableInteractionZone: (id: string) => void;
};

const DEFAULT_NODE_SNAPSHOT: InteractionNodeSnapshot = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  distortionStrength: 0,
  distanceToCursor: Number.POSITIVE_INFINITY,
};

const DEFAULT_CURSOR_STATE: CursorState = {
  rawPosition: { x: 0, y: 0 },
  smoothPosition: { x: 0, y: 0 },
  velocity: { x: 0, y: 0 },
  acceleration: { x: 0, y: 0 },
  direction: { x: 0, y: 0 },
  influenceRadius: 220,
  interactionStrength: 0,
  speed: 0,
  currentZoneId: null,
  zoneInteractive: true,
  time: 0,
};

const InteractionContext = createContext<InteractionContextValue | null>(null);

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const length = (v: Vec2) => Math.hypot(v.x, v.y);

const zoneDistanceFalloff = (distance: number) => {
  if (distance <= 40) {
    return 1;
  }

  if (distance <= 120) {
    const t = (distance - 40) / 80;
    return 1 - t * 0.45;
  }

  if (distance <= 200) {
    const t = (distance - 120) / 80;
    return 0.55 - t * 0.47;
  }

  return 0;
};

const findCurrentZone = (zones: Map<string, ZoneConfig>, cursorY: number) => {
  for (const zone of zones.values()) {
    const element = zone.getElement();

    if (!element) {
      continue;
    }

    const rect = element.getBoundingClientRect();

    if (cursorY >= rect.top && cursorY <= rect.bottom) {
      return zone;
    }
  }

  return null;
};

type ProviderProps = {
  children: ReactNode;
};

export function InteractionContextProvider({ children }: ProviderProps) {
  const cursorRef = useRef<CursorState>({ ...DEFAULT_CURSOR_STATE });
  const pointerActiveRef = useRef(false);
  const nodesRef = useRef(new Map<string, InteractionNodeState>());
  const zonesRef = useRef(new Map<string, ZoneConfig>());
  const frameSubscribersRef = useRef(new Set<InteractionFrameSubscriber>());
  const nodeSubscribersRef = useRef(new Map<string, Set<() => void>>());
  const nodeIdRef = useRef(0);
  const lastFrameRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const prevSmoothRef = useRef<Vec2>({ x: 0, y: 0 });

  const registerInteractionNode = useCallback(
    (getElement: () => HTMLElement | null, options: InteractionNodeOptions = {}) => {
      nodeIdRef.current += 1;
      const id = `node-${nodeIdRef.current}`;

      nodesRef.current.set(id, {
        id,
        getElement,
        config: {
          radius: options.radius ?? 200,
          strength: options.strength ?? 1,
          stiffness: options.stiffness ?? 0.12,
          damping: options.damping ?? 0.82,
          zoneId: options.zoneId,
        },
        offset: { x: 0, y: 0 },
        velocity: { x: 0, y: 0 },
        scale: 1,
        scaleVelocity: 0,
        distortionStrength: 0,
        distanceToCursor: Number.POSITIVE_INFINITY,
        activationThreshold: options.radius ?? 200,
        snapshot: {
          offsetX: 0,
          offsetY: 0,
          scale: 1,
          distortionStrength: 0,
          distanceToCursor: Number.POSITIVE_INFINITY,
        },
      });

      return id;
    },
    [],
  );

  const unregisterInteractionNode = useCallback((id: string) => {
    nodesRef.current.delete(id);
    nodeSubscribersRef.current.delete(id);
  }, []);

  const notifyNodeSubscribers = useCallback((id: string) => {
    const subs = nodeSubscribersRef.current.get(id);
    if (!subs) {
      return;
    }

    for (const callback of subs) {
      callback();
    }
  }, []);

  const subscribeNode = useCallback((id: string, callback: () => void) => {
    if (!nodeSubscribersRef.current.has(id)) {
      nodeSubscribersRef.current.set(id, new Set());
    }

    const subs = nodeSubscribersRef.current.get(id);
    if (!subs) {
      return () => undefined;
    }

    subs.add(callback);

    return () => {
      subs.delete(callback);
    };
  }, []);

  const getNodeSnapshot = useCallback((id: string): InteractionNodeSnapshot => {
    const node = nodesRef.current.get(id);

    if (!node) {
      return DEFAULT_NODE_SNAPSHOT;
    }

    return node.snapshot;
  }, []);

  const subscribeFrame = useCallback((callback: InteractionFrameSubscriber) => {
    frameSubscribersRef.current.add(callback);

    return () => {
      frameSubscribersRef.current.delete(callback);
    };
  }, []);

  const registerInteractionZone = useCallback(
    (id: string, getElement: () => HTMLElement | null) => {
      zonesRef.current.set(id, {
        id,
        getElement,
        interactive: true,
      });
    },
    [],
  );

  const unregisterInteractionZone = useCallback((id: string) => {
    zonesRef.current.delete(id);
  }, []);

  const enableInteractionZone = useCallback((id: string) => {
    const zone = zonesRef.current.get(id);
    if (zone) {
      zone.interactive = true;
    }
  }, []);

  const disableInteractionZone = useCallback((id: string) => {
    const zone = zonesRef.current.get(id);
    if (zone) {
      zone.interactive = false;
    }
  }, []);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const cursor = cursorRef.current;
      cursor.rawPosition.x = event.clientX;
      cursor.rawPosition.y = event.clientY;

      if (!pointerActiveRef.current) {
        cursor.smoothPosition.x = event.clientX;
        cursor.smoothPosition.y = event.clientY;
        prevSmoothRef.current.x = event.clientX;
        prevSmoothRef.current.y = event.clientY;
      }

      pointerActiveRef.current = true;
      lastMoveTimeRef.current = performance.now();
    };

    const handlePointerLeave = () => {
      pointerActiveRef.current = false;
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerleave", handlePointerLeave, { passive: true });

    const step = (time: number) => {
      const cursor = cursorRef.current;

      if (lastFrameRef.current === 0) {
        lastFrameRef.current = time;
      }

      const dt = Math.min((time - lastFrameRef.current) / 1000, 1 / 30);
      lastFrameRef.current = time;
      cursor.time = time / 1000;

      if (pointerActiveRef.current) {
        const smoothing = 1 - Math.exp(-dt * 16);
        cursor.smoothPosition.x += (cursor.rawPosition.x - cursor.smoothPosition.x) * smoothing;
        cursor.smoothPosition.y += (cursor.rawPosition.y - cursor.smoothPosition.y) * smoothing;
      }

      const prevVelocity = { ...cursor.velocity };
      const velocityX = (cursor.smoothPosition.x - prevSmoothRef.current.x) / Math.max(dt, 0.0001);
      const velocityY = (cursor.smoothPosition.y - prevSmoothRef.current.y) / Math.max(dt, 0.0001);

      cursor.velocity.x += (velocityX - cursor.velocity.x) * 0.22;
      cursor.velocity.y += (velocityY - cursor.velocity.y) * 0.22;
      cursor.acceleration.x = (cursor.velocity.x - prevVelocity.x) / Math.max(dt, 0.0001);
      cursor.acceleration.y = (cursor.velocity.y - prevVelocity.y) / Math.max(dt, 0.0001);
      cursor.speed = length(cursor.velocity);
      prevSmoothRef.current.x = cursor.smoothPosition.x;
      prevSmoothRef.current.y = cursor.smoothPosition.y;

      if (cursor.speed > 0.01) {
        cursor.direction.x = cursor.velocity.x / cursor.speed;
        cursor.direction.y = cursor.velocity.y / cursor.speed;
      }

      const activeZone = findCurrentZone(zonesRef.current, cursor.smoothPosition.y);
      cursor.currentZoneId = activeZone?.id ?? null;
      cursor.zoneInteractive = activeZone ? activeZone.interactive : true;

      const idleFor = time - lastMoveTimeRef.current;
      const velocityInfluence = clamp(cursor.speed / 1300, 0, 1);
      const idleAttenuation = idleFor > 140 ? Math.max(0, 1 - (idleFor - 140) / 380) : 1;
      const zoneAttenuation = cursor.zoneInteractive ? 1 : 0.2;

      cursor.interactionStrength = velocityInfluence * idleAttenuation * zoneAttenuation;

      nodesRef.current.forEach((node, id) => {
        const element = node.getElement();
        if (!element) {
          return;
        }

        const rect = element.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const toCursorX = cursor.smoothPosition.x - centerX;
        const toCursorY = cursor.smoothPosition.y - centerY;
        const distance = Math.hypot(toCursorX, toCursorY);

        node.distanceToCursor = distance;

        const zoneEnabled = !node.config.zoneId
          ? true
          : zonesRef.current.get(node.config.zoneId)?.interactive ?? true;

        const normalized = clamp(1 - distance / node.config.radius, 0, 1);
        const falloff = zoneDistanceFalloff(distance);
        const targetStrength = normalized * falloff * node.config.strength;
        const zoneMultiplier = zoneEnabled ? 1 : 0.28;
        const activeStrength = targetStrength * zoneMultiplier;

        const dirX = distance > 0.001 ? toCursorX / distance : 0;
        const dirY = distance > 0.001 ? toCursorY / distance : 0;

        const targetOffsetX = dirX * activeStrength * 18;
        const targetOffsetY = dirY * activeStrength * 18;

        node.velocity.x += (targetOffsetX - node.offset.x) * node.config.stiffness;
        node.velocity.y += (targetOffsetY - node.offset.y) * node.config.stiffness;
        node.velocity.x *= node.config.damping;
        node.velocity.y *= node.config.damping;
        node.offset.x += node.velocity.x;
        node.offset.y += node.velocity.y;

        const targetScale = 1 + activeStrength * 0.045;
        node.scaleVelocity += (targetScale - node.scale) * node.config.stiffness;
        node.scaleVelocity *= 0.76;
        node.scale += node.scaleVelocity;

        const velocityWeight = clamp(cursor.speed / 800, 0, 1);
        node.distortionStrength = activeStrength * (0.4 + velocityWeight * 0.6);

        const prevSnapshot = node.snapshot;
        const nextSnapshot: InteractionNodeSnapshot = {
          offsetX: node.offset.x,
          offsetY: node.offset.y,
          scale: node.scale,
          distortionStrength: node.distortionStrength,
          distanceToCursor: node.distanceToCursor,
        };

        if (
          prevSnapshot.offsetX !== nextSnapshot.offsetX ||
          prevSnapshot.offsetY !== nextSnapshot.offsetY ||
          prevSnapshot.scale !== nextSnapshot.scale ||
          prevSnapshot.distortionStrength !== nextSnapshot.distortionStrength ||
          prevSnapshot.distanceToCursor !== nextSnapshot.distanceToCursor
        ) {
          node.snapshot = nextSnapshot;
          notifyNodeSubscribers(id);
        }
      });

      frameSubscribersRef.current.forEach((callback) => callback(time));
      rafRef.current = window.requestAnimationFrame(step);
    };

    rafRef.current = window.requestAnimationFrame(step);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerleave", handlePointerLeave);

      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [notifyNodeSubscribers]);

  const value = useMemo<InteractionContextValue>(
    () => ({
      cursorRef,
      registerInteractionNode,
      unregisterInteractionNode,
      getNodeSnapshot,
      subscribeNode,
      subscribeFrame,
      registerInteractionZone,
      unregisterInteractionZone,
      enableInteractionZone,
      disableInteractionZone,
    }),
    [
      disableInteractionZone,
      enableInteractionZone,
      getNodeSnapshot,
      registerInteractionNode,
      registerInteractionZone,
      subscribeFrame,
      subscribeNode,
      unregisterInteractionNode,
      unregisterInteractionZone,
    ],
  );

  return <InteractionContext.Provider value={value}>{children}</InteractionContext.Provider>;
}

function useInteractionContext() {
  const context = useContext(InteractionContext);
  if (!context) {
    throw new Error("useInteractionContext must be used inside InteractionContextProvider.");
  }

  return context;
}

export function useInteractionNode(options: InteractionNodeOptions = {}) {
  const context = useInteractionContext();
  const elementRef = useRef<HTMLElement | null>(null);
  const [nodeId, setNodeId] = useState<string | null>(null);
  const strength = options.strength ?? 1;
  const radius = options.radius ?? 200;
  const stiffness = options.stiffness ?? 0.12;
  const damping = options.damping ?? 0.82;
  const zoneId = options.zoneId;

  useEffect(() => {
    const id = context.registerInteractionNode(() => elementRef.current, {
      strength,
      radius,
      stiffness,
      damping,
      zoneId,
    });
    setNodeId(id);

    return () => {
      context.unregisterInteractionNode(id);
      setNodeId((prev) => (prev === id ? null : prev));
    };
  }, [context, damping, radius, stiffness, strength, zoneId]);

  const subscribe = useCallback(
    (callback: () => void) => {
      if (!nodeId) {
        return () => undefined;
      }

      return context.subscribeNode(nodeId, callback);
    },
    [context, nodeId],
  );

  const getSnapshot = useCallback(() => {
    if (!nodeId) {
      return DEFAULT_NODE_SNAPSHOT;
    }

    return context.getNodeSnapshot(nodeId);
  }, [context, nodeId]);

  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return {
    setNodeRef: (node: HTMLElement | null) => {
      elementRef.current = node;
    },
    offsetX: snapshot.offsetX,
    offsetY: snapshot.offsetY,
    scale: snapshot.scale,
    distortionStrength: snapshot.distortionStrength,
    distanceToCursor: snapshot.distanceToCursor,
  };
}

export function useInteractionZone(zoneId: string, interactive: boolean) {
  const context = useInteractionContext();
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    context.registerInteractionZone(zoneId, () => sectionRef.current);

    if (interactive) {
      context.enableInteractionZone(zoneId);
    } else {
      context.disableInteractionZone(zoneId);
    }

    return () => {
      context.unregisterInteractionZone(zoneId);
    };
  }, [context, interactive, zoneId]);

  useEffect(() => {
    if (interactive) {
      context.enableInteractionZone(zoneId);
    } else {
      context.disableInteractionZone(zoneId);
    }
  }, [context, interactive, zoneId]);

  return {
    setZoneRef: (node: HTMLElement | null) => {
      sectionRef.current = node;
    },
  };
}

export function useInteractionFrame(subscriber: InteractionFrameSubscriber) {
  const context = useInteractionContext();

  useEffect(() => context.subscribeFrame(subscriber), [context, subscriber]);
}

export function useCursorStateRef() {
  return useInteractionContext().cursorRef;
}