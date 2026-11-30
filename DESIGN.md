# IOT-Bulb Sync — Awwwards SOTD Interactive Redesign

## Phase 0: Brief
- **Subject:** IOT-Bulb Sync — an advanced real-time audio-reactive and cinema-sync smart lighting studio that controls Tuya IoT fixtures via high-speed UDP/TCP, featuring 2D HPSS stem routing, noise gate analysis, and IMAX screen pixel extraction.
- **Audience:** Audiophiles, home cinema enthusiasts, creative developers, VJs, and lighting designers seeking studio-grade responsive ambiance.
- **Job:** Deliver an unforgettable, award-caliber tactile hardware controller that feels like handling a million-dollar analog mixing console fused with a futuristic IMAX projection rig.
- **Performance Budget:** 60 FPS locked, zero layout shift (CLS 0), instant initial load (<150ms), WebGL render pass under 4ms.

---

## Phase 1: Concept Card

```
Idea:        An obsidian & amber tactile cinema studio controller that breathes and pulses in real-time with acoustic transients and cinematic light.
Metaphor:    A precision master recording console meets an IMAX 70mm laser projection room.
Signature:   The 3D Volumetric Room & Fixture Simulator: a real-time ray-marched spatial stage where user can drag physical smart bulbs in 3D space, casting interactive soft light cones, chromatic caustics, and audio-reactive aura.
Emotion:     Deep acoustic immersion, tactile mechanical precision, effortless power.
Motion verb: "Settle like heavy machined aluminum, pulse like an analog vacuum tube."
Screenshot:  The 3D Spatial Rig view at peak drop: amber and cyan light beams cutting through volumetric haze with kinetic level meters and gold rotary encoders.
```

---

## Phase 2: Art Direction System

### Palette: Obsidian & Amber Laser
- `--ground`: `#060709` (Deepest Obsidian Void)
- `--surface-1`: `#0D0F14` (Machined Anodized Plate)
- `--surface-2`: `#141720` (Brushed Aluminum Chasis)
- `--accent-gold`: `#F59E0B` (Warm Tungsten Filament & Amber Tube Glow)
- `--accent-cyan`: `#00F0FF` (IMAX Laser Precision Beam)
- `--accent-violet`: `#8B5CF6` (Harmonic Overtone)
- `--text-pure`: `#F8FAFC` (Crisp Stencil Readouts)
- `--text-muted`: `#94A3B8` (4.8:1 WCAG AA Compliant Subtext)

### Typography
- Primary Display: Inter / SF Pro Display (`tracking: -0.03em`, clean industrial precision)
- Telemetry & Data: SF Mono / JetBrains Mono (`font-variant-numeric: tabular-nums`)

### Signature Components
1. **Interactive Spatial Fixture Rig:** 3D Three.js scene rendered to full viewport with orbit controls, interactive bulb position drag, live beam projections matching Tuya bulb states, and real-time audio reactive particle fog.
2. **Kinetic Tactile Rotary Encoders:** Interactive SVG circular dials for Noise Gate and Sensitivity with inertia dragging, angle indicators, and live sound wave rings.
3. **Liquid Mode Morphing:** Seamless transition between "Beat Sync" and "IMAX Cinema Mode" with morphing glass cards, sliding magnetic indicators, and camera animation in 3D space.
4. **Broadcast & Fixture Matrix:** Glassomorphic fleet rack with live power toggles, real-time color swatches, drag-and-drop fixture grouping, and instant 360° color wheel inspector.
5. **Ultra-Low-Latency Telemetry HUD:** Bottom-docked studio meter bridge with stereo RMS meters, spectral centroid waveform, and live WebSocket latency ping indicator.
