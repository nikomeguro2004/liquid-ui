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
} from "react";

type Vec2 = { x: number; y: number };

type CursorState = {
  rawPosition: Vec2;
  smoothPosition: Vec2;
  velocity: Vec2;
  acceleration: Vec2;
  direction: Vec2;
  speed: number;
  activity: number;
  idle: boolean;
  time: number;
};

type PigmentState = {
  currentIndex: number;
  previousIndex: number;
  transition: number;
  clickPulse: number;
};

type FramePayload = {
  time: number;
  dt: number;
};

type InteractionFrameSubscriber = (payload: FramePayload) => void;

type InteractionContextValue = {
  cursorRef: MutableRefObject<CursorState>;
  pigmentRef: MutableRefObject<PigmentState>;
  subscribeFrame: (callback: InteractionFrameSubscriber) => () => void;
  cyclePigment: () => void;
};

const DEFAULT_CURSOR_STATE: CursorState = {
  rawPosition: { x: 0, y: 0 },
  smoothPosition: { x: 0, y: 0 },
  velocity: { x: 0, y: 0 },
  acceleration: { x: 0, y: 0 },
  direction: { x: 0, y: 0 },
  speed: 0,
  activity: 0,
  idle: true,
  time: 0,
};

const DEFAULT_PIGMENT_STATE: PigmentState = {
  currentIndex: 0,
  previousIndex: 0,
  transition: 1,
  clickPulse: 0,
};

const PIGMENT_COUNT = 9;

const InteractionContext = createContext<InteractionContextValue | null>(null);

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const length = (v: Vec2) => Math.hypot(v.x, v.y);

type ProviderProps = {
  children: ReactNode;
};

export function InteractionContextProvider({ children }: ProviderProps) {
  const cursorRef = useRef<CursorState>({ ...DEFAULT_CURSOR_STATE });
  const pigmentRef = useRef<PigmentState>({ ...DEFAULT_PIGMENT_STATE });
  const pointerActiveRef = useRef(false);
  const frameSubscribersRef = useRef(new Set<InteractionFrameSubscriber>());
  const lastFrameRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const prevSmoothRef = useRef<Vec2>({ x: 0, y: 0 });

  const cyclePigment = useCallback(() => {
    const pigment = pigmentRef.current;

    pigment.previousIndex = pigment.currentIndex;
    pigment.currentIndex = (pigment.currentIndex + 1) % PIGMENT_COUNT;
    pigment.transition = 0;
    pigment.clickPulse = 1;
  }, []);

  const subscribeFrame = useCallback((callback: InteractionFrameSubscriber) => {
    frameSubscribersRef.current.add(callback);

    return () => {
      frameSubscribersRef.current.delete(callback);
    };
  }, []);

  useEffect(() => {
    cursorRef.current.rawPosition.x = window.innerWidth * 0.5;
    cursorRef.current.rawPosition.y = window.innerHeight * 0.5;
    cursorRef.current.smoothPosition.x = window.innerWidth * 0.5;
    cursorRef.current.smoothPosition.y = window.innerHeight * 0.5;
    prevSmoothRef.current.x = window.innerWidth * 0.5;
    prevSmoothRef.current.y = window.innerHeight * 0.5;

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

    const deactivatePointer = () => {
      pointerActiveRef.current = false;
    };

    const handlePointerLeave = () => {
      deactivatePointer();
    };

    const handlePointerOut = (event: PointerEvent) => {
      if (event.relatedTarget === null) {
        deactivatePointer();
      }
    };

    const handlePointerCancel = () => {
      deactivatePointer();
    };

    const handleWindowBlur = () => {
      deactivatePointer();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        deactivatePointer();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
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
      cyclePigment();
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    window.addEventListener("pointerout", handlePointerOut, { passive: true });
    window.addEventListener("pointercancel", handlePointerCancel, { passive: true });
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("blur", handleWindowBlur, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange, {
      passive: true,
    });

    const step = (time: number) => {
      const cursor = cursorRef.current;
      const pigment = pigmentRef.current;

      if (lastFrameRef.current === 0) {
        lastFrameRef.current = time;
      }

      const dt = Math.min((time - lastFrameRef.current) / 1000, 1 / 30);
      lastFrameRef.current = time;
      cursor.time = time / 1000;

      if (document.hidden || dt <= 0) {
        rafRef.current = window.requestAnimationFrame(step);
        return;
      }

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

      const idleFor = time - lastMoveTimeRef.current;

      const velocityInfluence = clamp(cursor.speed / 1900, 0, 1);
      const pointerPresence = pointerActiveRef.current ? 0.08 : 0;
      const idleAttenuation =
        idleFor > 1450 ? Math.max(0, 1 - (idleFor - 1450) / 3400) : 1;
      const targetActivity =
        (pointerPresence + velocityInfluence * 0.9) * idleAttenuation;
      const activityLerp = 1 - Math.exp(-dt * 2.4);
      cursor.activity += (targetActivity - cursor.activity) * activityLerp;
      cursor.activity = clamp(cursor.activity, 0, 1);
      cursor.idle = cursor.activity < 0.01;

      if (cursor.idle) {
        cursor.velocity.x *= 0.95;
        cursor.velocity.y *= 0.95;
      }

      if (pigment.transition < 1) {
        pigment.transition = Math.min(1, pigment.transition + dt * 0.55);
      }

      pigment.clickPulse *= Math.exp(-dt * 0.82);

      frameSubscribersRef.current.forEach((callback) => callback({ time, dt }));
      rafRef.current = window.requestAnimationFrame(step);
    };

    rafRef.current = window.requestAnimationFrame(step);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("pointerout", handlePointerOut);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);

      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [cyclePigment]);

  const value = useMemo<InteractionContextValue>(
    () => ({
      cursorRef,
      pigmentRef,
      subscribeFrame,
      cyclePigment,
    }),
    [
      cyclePigment,
      subscribeFrame,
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

export function useInteractionFrame(subscriber: InteractionFrameSubscriber) {
  const context = useInteractionContext();

  useEffect(() => context.subscribeFrame(subscriber), [context, subscriber]);
}

export function useCursorStateRef() {
  return useInteractionContext().cursorRef;
}

export function usePigmentStateRef() {
  return useInteractionContext().pigmentRef;
}

export function useCyclePigment() {
  return useInteractionContext().cyclePigment;
}