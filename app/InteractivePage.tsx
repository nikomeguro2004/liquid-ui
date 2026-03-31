"use client";
/* eslint-disable react-hooks/refs */

import { useMemo } from "react";
import { InteractionSurface } from "./interaction/InteractionSurface";
import { useInteractionNode, useInteractionZone } from "./interaction/InteractionContext";

type ZoneSectionProps = {
  id: string;
  title: string;
  subtitle: string;
  interactive: boolean;
  children: React.ReactNode;
};

function ZoneSection({ id, title, subtitle, interactive, children }: ZoneSectionProps) {
  const zone = useInteractionZone(id, interactive);

  return (
    <section ref={zone.setZoneRef} className="zone-section" data-interactive={interactive}>
      <header className="zone-header">
        <p className="zone-kicker">{interactive ? "Active Field" : "Calm Field"}</p>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </header>
      {children}
    </section>
  );
}

type MagneticCardProps = {
  title: string;
  copy: string;
  zoneId: string;
  strength?: number;
  radius?: number;
};

function MagneticCard({ title, copy, zoneId, strength = 1, radius = 200 }: MagneticCardProps) {
  const options = useMemo(
    () => ({
      strength,
      radius,
      stiffness: 0.1,
      damping: 0.83,
      zoneId,
    }),
    [radius, strength, zoneId],
  );

  const node = useInteractionNode(options);

  return (
    <article
      ref={node.setNodeRef}
      className="magnetic-card"
      style={{
        transform: `translate3d(${node.offsetX.toFixed(2)}px, ${node.offsetY.toFixed(2)}px, 0) scale(${node.scale.toFixed(4)})`,
        boxShadow: `0 16px 40px rgba(18, 40, 58, ${Math.min(0.18 + node.distortionStrength * 0.4, 0.34).toFixed(3)})`,
      }}
    >
      <h3>{title}</h3>
      <p>{copy}</p>
      <span className="card-indicator" style={{ opacity: Math.min(node.distortionStrength * 1.45, 1) }} />
    </article>
  );
}

export default function InteractivePage() {
  return (
    <InteractionSurface>
      <main className="liquid-shell">
        <section className="hero-shell">
          <p className="hero-eyebrow">Spatial Interface Engine</p>
          <h1>Cursor presence is treated as force, not hover.</h1>
          <p>
            Proximity, velocity, and inertia combine into one interaction field. Components react before
            contact and settle with restrained spring dynamics.
          </p>
        </section>

        <ZoneSection
          id="hero"
          interactive
          title="Hero Zone"
          subtitle="High sensitivity: tight ripple + magnetic pull in the 0-200px influence bands."
        >
          <div className="card-grid">
            <MagneticCard
              zoneId="hero"
              title="Displacement Surface"
              copy="WebGL fragment displacement samples cursor vectors and attenuates with distance falloff."
              strength={1.2}
              radius={220}
            />
            <MagneticCard
              zoneId="hero"
              title="Velocity Injection"
              copy="Cursor speed scales ripple frequency and ghost intensity without timeline animation loops."
              strength={1.1}
              radius={205}
            />
          </div>
        </ZoneSection>

        <ZoneSection
          id="about"
          interactive={false}
          title="About Zone"
          subtitle="Interaction is intentionally damped to reduce fatigue and create rhythm."
        >
          <div className="calm-panel">
            <p>
              Calm sections call disableInteractionZone so nodes retain shape memory while reducing active
              attraction. The engine still tracks spatial context but attenuates force.
            </p>
          </div>
        </ZoneSection>

        <ZoneSection
          id="projects"
          interactive
          title="Projects Zone"
          subtitle="Reactivated field for components that opt into useInteractionNode."
        >
          <div className="card-grid">
            <MagneticCard
              zoneId="projects"
              title="Proximity Engine"
              copy="Distance is measured geometrically from node centers with no hover listeners involved."
              strength={1.15}
              radius={210}
            />
            <MagneticCard
              zoneId="projects"
              title="Spring Return"
              copy="Offset velocity is damped each frame so elements return to origin with weighted elasticity."
              strength={0.92}
              radius={198}
            />
            <MagneticCard
              zoneId="projects"
              title="Trail Ghost"
              copy="A single canvas stroke chain lags behind cursor movement with opacity decay and direction flow."
              strength={0.85}
              radius={190}
            />
          </div>
        </ZoneSection>

        <ZoneSection
          id="footer"
          interactive={false}
          title="Footer Zone"
          subtitle="Low-motion end cap where the field relaxes and settles into near-idle state."
        >
          <footer className="calm-panel">
            <p>Built as an interaction engine architecture for reuse across sections, modules, and product surfaces.</p>
          </footer>
        </ZoneSection>
      </main>
    </InteractionSurface>
  );
}