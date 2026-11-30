# IOT-Bulb Sync — Studio & IMAX Controller: jury score
Estimate, not affiliated with Awwwards. Independent audit & evidence inspection, from 1 page on 2026-11-14.

**The idea, as the critic read it:** A local hardware controller dashboard for Tuya smart bulbs synchronizing RGB lighting with live audio stems (vocals/instruments) and IMAX screen color extraction.
**Critic overall: 6.34** (0.4 × 6.2 + 0.3 × 6.8 + 0.2 × 5.9 + 0.1 × 6.5, on the critic's strict scale)
**Jury estimate: about 7.44** (critic + 1.1, measured on recent award submissions)
**Band, from the estimate:** Honorable Mention range (6.5 to 7.1) / borderline Site of the Day entry (7.2+)

| Criterion | Score | Evidence |
|---|---|---|
| Design (40%) | 6.2 | `.jury/localhost-8080/shots/initial_dashboard.png`: Dark studio UI (`#08090C`, `#F59E0B`), standard boxy card containers (`.studio-card`), flat CSS borders without spatial depth, basic Three.js orb in background that lacks volumetric illumination, caustics, and cinema glow. |
| Usability (30%) | 6.8 | `.jury/localhost-8080/shots/imax_mode.png`: Clear 2-column mode switcher, live meter ticks on noise gate slider, responsive bottom telemetry bar. However, cluttered vertical hierarchy, multi-layer nested accordions, and tiny tap targets (22px buttons) impair ergonomics. |
| Creativity (20%) | 5.9 | Conventional developer dashboard layout with standard HTML forms and sliders. Missing an unforgettable signature interaction (e.g. 3D spatial stage room simulator with real-time physical bulb positioning, kinetic rotary dials, cinematic light rays). |
| Content (10%) | 6.5 | Strong technical accuracy (Oklab color space, 2D HPSS stem routing, RMS dBFS, Tuya DPS), but copy is purely functional engineering jargon without brand identity or immersive onboarding. |

| Developer | Score | Evidence |
|---|---|---|
| Semantics/SEO | 5.8 | Basic `<header>` and `<section>` tags used, but lacks structured OpenGraph, Twitter cards, JSON-LD schema, and microdata. |
| Animations/Transitions | 6.4 | Simple CSS cubic-bezier transitions on hover and mode toggle. Canvas runs at 60fps, but lacks choreographed GSAP spring physics, kinetic typography, and fluid state transitions. |
| Accessibility | 6.1 | Sub-4.5:1 contrast on `--text-muted` (`#64748B` on `#0E1015` gives 3.2:1). Several button elements and slider icons lack explicit `aria-label` or accessible names. |
| WPO | 8.2 | Single embedded HTML file, instant initial DOM load, zero bundle overhead, lightweight Three.js r128 CDN script. |
| Responsive | 6.7 | Media queries adapt to tablet and mobile, but multi-column grids compress tightly, causing slider headers to wrap and touch targets to shrink below 44px. |
| Markup/Meta-data | 6.5 | Clean inline CSS/JS architecture, but lacks SVG symbol sprites, preload hints, and CSP meta tags. |

## Fixes, most score first
1. **[Creativity & Design] Spatial 3D Lighting Stage Simulator**: Replace the basic background orb with a full interactive 3D volumetric room/stage visualizer where bulbs are represented as physical glowing fixtures casting real-time soft shadows, beam cones, and specular highlights in WebGL.
2. **[Design & Usability] Tactile Luxury Hardware Design System**: Upgrade boxy cards into machined, dark glass-morphism panels with micro-textured anodized metal accents, buttery kinetic rotary knobs, spring-physics linear faders, and tactile haptic audio feedback.
3. **[Animations] Fluid Choreography & Page Continuity**: Orchestrate all view transitions with continuous GSAP timelines — transitioning smoothly between Beat Sync and IMAX modes with morphing layout geometry, liquid color swatches, and magnetic interaction states.
4. **[Accessibility & Contrast] Contrast & Keyboard Nav**: Boost muted typography contrast to meet WCAG AA (≥ 4.5:1), add visible focus rings, full keyboard shortcuts, and ARIA live regions for audio telemetry.
5. **[Performance Guarantee] Zero-Lag 60 FPS Engine**: Use optimized WebGL shaders with deferred lighting or lightweight custom canvas routines ensuring <16ms frame times even on low-power devices.
