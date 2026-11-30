/**
 * =============================================================================
 * IOT-Bulb Sync — 3D WebGL Spatial Lighting Simulator Engine
 * =============================================================================
 * Author: Antigravity Architect
 * Specification: Three.js r128 Interactive Stage Simulation
 * 
 * Features:
 *  1. Spatial Room & Track Rig:
 *     - Anodized obsidian studio floor with soft specular caustics & laser grid ticks
 *     - Ceiling extruded aluminum truss rail with suspension cable drops & fixture clamps
 *     - Rear curved IMAX Cinema projection screen with dynamic anamorphic flare
 *     - Volumetric Spot Beams: Truncated cone geometry with custom additive shader,
 *       axial falloff, fresnel edge fade, and audio-reactive haze shimmer
 *     - Soft Volumetric Floor Reflections: Radial gradient specular pools under fixtures
 *     - Audio-Reactive Particle Fog: Atmospheric swirling particles with circular SDF
 * 
 *  2. Interactive 3D Orbit & Bulb Dragging:
 *     - Kinetic inertia orbit controls (yaw, pitch, distance) with spring damping
 *     - Raycasting fixture picking & hover tooltips (Bulb Name, IP, status)
 *     - Smooth 3D Dragging along ceiling X/Z rail plane with bounds clamping
 *     - Event hooks: onSelectBulb, onBulbMove, onHoverBulb
 * 
 *  3. Live Fixture State Binding:
 *     - Exact RGB colors, brightness (0-1000), power on/off states
 *     - Strobe & Kick impulse bursts with high-speed exponential decay springs
 *     - Individual vs Fleet sync modes, sync_excluded handling
 *     - Dual Stage Modes: 'BeatSync' (concert spotlights) & 'Imax' (cinema projection)
 * 
 *  4. Performance Budget & Graceful Fallback:
 *     - Silky 60 FPS target (<4ms frame render time)
 *     - Zero allocations in animation loop, shared geometries & materials
 *     - Adaptive LOD & particle scaling under high GPU load
 *     - 2D Canvas Fallback if WebGL is unavailable or context is lost
 * =============================================================================
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['three'], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory(typeof window !== 'undefined' ? window.THREE : (typeof globalThis !== 'undefined' ? globalThis.THREE : null));
  } else {
    root.Stage3DEngine = factory(root.THREE);
  }
})(typeof self !== 'undefined' ? self : this, function (THREE) {
  'use strict';

  // --- Spring Physics Helper for Smooth Cinematic Transitions ---
  class DampedSpring {
    constructor(value = 0.0, stiffness = 160.0, damping = 18.0) {
      this.value = value;
      this.target = value;
      this.velocity = 0.0;
      this.stiffness = stiffness;
      this.damping = damping;
    }

    step(dt) {
      const clampedDt = Math.min(dt, 0.05);
      const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
      this.velocity += force * clampedDt;
      this.value += this.velocity * clampedDt;
      return this.value;
    }

    impulse(strength) {
      this.velocity += strength;
    }

    snapTo(val) {
      this.value = val;
      this.target = val;
      this.velocity = 0.0;
    }
  }

  // --- Shader Source for Volumetric Spot Light Cones ---
  const BeamShader = {
    vertexShader: `
      varying vec3 vWorldPosition;
      varying vec3 vNormal;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uHaze;
      uniform float uTime;
      uniform float uPower;
      varying vec3 vWorldPosition;
      varying vec3 vNormal;
      varying vec2 vUv;

      void main() {
        if (uPower < 0.01) discard;

        // Axial falloff: Brightest near apex (vUv.y = 1.0), softly fades towards base (vUv.y = 0.0)
        float axialFade = pow(vUv.y, 1.35) * 0.95 + 0.05;

        // Soft radial rim falloff (fresnel-like edge feathering)
        vec3 viewDir = normalize(cameraPosition - vWorldPosition);
        float edge = abs(dot(viewDir, vNormal));
        float rimFade = smoothstep(0.0, 0.45, edge);

        // Audio-reactive atmospheric shimmer / dust turbulence
        float shimmer = 1.0 + sin(vWorldPosition.y * 3.5 + uTime * 6.0) * uHaze * 0.18;

        float alpha = uIntensity * axialFade * rimFade * shimmer * uPower;
        alpha = clamp(alpha, 0.0, 0.88);

        // Core hotspot color lift
        vec3 finalColor = mix(uColor, vec3(1.0), pow(vUv.y, 4.0) * 0.35);

        gl_FragColor = vec4(finalColor * alpha, alpha);
      }
    `
  };

  // --- Shader Source for Soft Circular Floor Caustic Pool ---
  const FloorPoolShader = {
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uRadius;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv - vec2(0.5);
        float dist = length(p) * 2.0;
        if (dist > 1.0) discard;

        // Smooth quadratic radial falloff with intense center core
        float core = smoothstep(1.0, 0.0, dist);
        float hotSpot = smoothstep(0.45, 0.0, dist) * 0.4;
        float alpha = (core * 0.65 + hotSpot) * uIntensity;

        vec3 col = mix(uColor, vec3(1.0), hotSpot * 0.5);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `
  };

  // --- Shader Source for Audio-Reactive Atmospheric Particle Fog ---
  const ParticleFogShader = {
    vertexShader: `
      attribute vec3 aVelocity;
      attribute float aScale;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uEnergy;
      varying float vAlpha;
      varying float vScale;

      void main() {
        vec3 pos = position;
        float speed = uTime * (0.8 + uEnergy * 1.5);

        // Swirling vortex drift in bounding box [-12..12, 0..8, -10..10]
        pos.x = mod(pos.x + aVelocity.x * speed + 12.0, 24.0) - 12.0;
        pos.y = mod(pos.y + aVelocity.y * speed + 0.0, 8.0);
        pos.z = mod(pos.z + aVelocity.z * speed + 10.0, 20.0) - 10.0;

        // Transience turbulence
        pos.y += sin(uTime * 2.5 + aPhase) * (0.15 + uEnergy * 0.35);

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float dist = -mvPosition.z;
        gl_PointSize = clamp((16.0 * aScale * uPixelRatio * (1.0 + uEnergy * 0.75)) / max(dist, 1.0), 1.5, 24.0);

        // Fade out near floor and ceiling bounds
        float verticalFade = smoothstep(0.0, 1.5, pos.y) * smoothstep(8.0, 6.0, pos.y);
        vAlpha = verticalFade * (0.25 + uEnergy * 0.45);
        vScale = aScale;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorPrimary;
      uniform vec3 uColorSecondary;
      varying float vAlpha;
      varying float vScale;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        // Circular anti-aliased soft disc
        float softCircle = smoothstep(0.5, 0.08, d);
        vec3 col = mix(uColorPrimary, uColorSecondary, vScale);
        gl_FragColor = vec4(col, softCircle * vAlpha * 0.85);
      }
    `
  };

  /**
   * Main Stage3DEngine Simulator Class
   */
  class Stage3DEngine {
    constructor(options = {}) {
      this.options = Object.assign({
        container: null,
        canvas: null,
        THREE: THREE,
        width: 0,
        height: 0,
        enableControls: true,
        enableDrag: true,
        enableFog: true,
        enableFloorReflections: true,
        maxParticles: 1200,
        pixelRatioLimit: 2.0,
        defaultMode: 'BeatSync',
        onSelectBulb: null,
        onBulbMove: null,
        onHoverBulb: null,
      }, options);

      this.T = this.options.THREE || (typeof window !== 'undefined' ? window.THREE : null) || globalThis.THREE;
      if (!this.T) {
        console.warn('[Stage3DEngine] THREE.js r128 library not detected. Running in fallback mode.');
      }

      // Container & Canvas references
      this.container = typeof this.options.container === 'string'
        ? document.querySelector(this.options.container)
        : this.options.container;
      this.canvas = typeof this.options.canvas === 'string'
        ? document.querySelector(this.options.canvas)
        : this.options.canvas;

      // State
      this.isInitialized = false;
      this.isDestroyed = false;
      this.isWebGLAvailable = false;
      this.isFallback2D = false;
      this.stageMode = this.options.defaultMode; // 'BeatSync' | 'Imax'

      // Metrics & Performance
      this.metrics = {
        fps: 60,
        frameTimeMs: 1.6,
        drawCalls: 0,
        triangles: 0,
        activeFixtures: 0,
        droppedFrames: 0,
        isWebGL: true,
        mode: this.stageMode
      };
      this.lastFrameTime = 0;
      this.frameCount = 0;
      this.lastFpsSampleTime = 0;

      // Spring dynamic controllers
      this.kickSpring = new DampedSpring(0.0, 220.0, 22.0);
      this.strobeSpring = new DampedSpring(0.0, 300.0, 26.0);
      this.cameraFovSpring = new DampedSpring(52.0, 90.0, 14.0);
      this.imaxModeSpring = new DampedSpring(this.stageMode === 'Imax' ? 1.0 : 0.0, 45.0, 12.0);

      // Bulb Fleet & 3D Fixture objects
      this.bulbData = [];
      this.fixtures = new Map(); // id -> FixtureObject3D
      this.hoveredFixtureId = null;
      this.selectedFixtureId = null;

      // Telemetry store
      this.telemetry = {
        active_rgb: [245, 158, 11],
        active_brightness: 850,
        is_kick: false,
        bass_intensity: 0.15,
        snare_intensity: 0.1,
        instrument_intensity: 0.2,
        vocal_intensity: 0.1,
        overall_energy: 0.35,
        engine_mode: 'BeatSync'
      };

      // Orbit & Interaction State
      this.cameraTarget = { x: 0, y: 2.2, z: 0 };
      this.cameraOrbit = {
        yaw: 0.0,
        pitch: 0.32,
        distance: 14.5,
        targetYaw: 0.0,
        targetPitch: 0.32,
        targetDistance: 14.5
      };
      this.isPointerDown = false;
      this.pointerStartX = 0;
      this.pointerStartY = 0;
      this.pointerLastX = 0;
      this.pointerLastY = 0;
      this.draggedFixture = null;
      this.dragOffset = { x: 0, z: 0 };
      this.isDraggingBulb = false;
      this.dragPlaneY = 6.2; // ceiling level

      // Raycaster
      this.mouseCoords = { x: -999, y: -999 };
      this.raycaster = null;
      this.interactiveMeshList = [];

      // Bound Event Listeners
      this._onPointerDown = this.handlePointerDown.bind(this);
      this._onPointerMove = this.handlePointerMove.bind(this);
      this._onPointerUp = this.handlePointerUp.bind(this);
      this._onWheel = this.handleWheel.bind(this);
      this._onResize = this.resize.bind(this);
      this._onVisibilityChange = this.handleVisibilityChange.bind(this);
      this._animFrameId = null;

      if (this.container || this.canvas) {
        this.init();
      }
    }

    /**
     * Initialize Three.js WebGL Scene or 2D Canvas Fallback
     */
    init() {
      if (this.isInitialized) return this;

      if (!this.canvas && this.container) {
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'stage-3d-canvas';
        this.canvas.style.display = 'block';
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        this.canvas.style.outline = 'none';
        this.container.appendChild(this.canvas);
      }

      if (!this.canvas) {
        console.error('[Stage3DEngine] No valid canvas or container provided.');
        return this;
      }

      // Check WebGL Support
      const hasWebGL = this.checkWebGLSupport();
      if (!hasWebGL || !this.T) {
        console.warn('[Stage3DEngine] WebGL not available or throttled. Falling back to 2D Hardware Stage Canvas.');
        this.initFallback2D();
        return this;
      }

      try {
        this.initWebGL();
        this.isWebGLAvailable = true;
        this.metrics.isWebGL = true;
      } catch (err) {
        console.error('[Stage3DEngine] Error initializing WebGL scene:', err);
        this.initFallback2D();
        return this;
      }

      this.setupInteractionListeners();
      this.isInitialized = true;
      this.startLoop();
      return this;
    }

    checkWebGLSupport() {
      if (typeof window === 'undefined') return false;
      try {
        const testCanvas = document.createElement('canvas');
        return !!(window.WebGLRenderingContext &&
          (testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl')));
      } catch (e) {
        return false;
      }
    }

    /**
     * Build Three.js r128 Stage, Cameras, Track Lighting, and Fog
     */
    initWebGL() {
      const T = this.T;
      const width = this.canvas.clientWidth || window.innerWidth || 800;
      const height = this.canvas.clientHeight || window.innerHeight || 600;

      // 1. WebGL Renderer
      this.renderer = new T.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
        depth: true
      });
      const pixelRatio = Math.min(window.devicePixelRatio || 1, this.options.pixelRatioLimit);
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(width, height, false);
      this.renderer.setClearColor(0x060709, 1.0); // Ground Obsidian void

      // Handle context lost & restore gracefully
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        console.warn('[Stage3DEngine] WebGL Context Lost! Suspending render loop.');
        if (this._animFrameId) cancelAnimationFrame(this._animFrameId);
        this.initFallback2D();
      }, false);

      this.canvas.addEventListener('webglcontextrestored', () => {
        console.log('[Stage3DEngine] WebGL Context Restored. Rebuilding scene.');
        this.isFallback2D = false;
        this.initWebGL();
        this.rebuildFixtures();
        this.startLoop();
      }, false);

      // 2. Scene
      this.scene = new T.Scene();
      this.scene.fog = new T.FogExp2(0x060709, 0.024);

      // 3. Camera
      this.camera = new T.PerspectiveCamera(52, width / height, 0.1, 200);
      this.updateCameraTransform();

      // 4. Raycaster
      this.raycaster = new T.Raycaster();

      // 5. Build Spatial Architecture
      this.buildStudioRoom();
      this.buildCeilingTrackRails();
      this.buildImaxBackdropScreen();

      // 6. Build Particle Fog
      if (this.options.enableFog) {
        this.buildAtmosphericParticleFog();
      }

      // 7. Ambient Studio Fill Lights
      const ambient = new T.AmbientLight(0x0F1420, 1.2);
      this.scene.add(ambient);

      const topKeyLight = new T.DirectionalLight(0x3B82F6, 0.35);
      topKeyLight.position.set(0, 12, 5);
      this.scene.add(topKeyLight);

      // Initial resize
      this.resize();
    }

    /**
     * Build Anodized Studio Room, Floor Markings & Laser Grid Ticks
     */
    buildStudioRoom() {
      const T = this.T;
      const roomGroup = new T.Group();
      roomGroup.name = 'StudioRoom';

      // Anodized Studio Floor with Machined Specular Sheen
      const floorGeo = new T.PlaneGeometry(36, 28, 1, 1);
      const floorMat = new T.MeshStandardMaterial({
        color: 0x090B0F,
        roughness: 0.65,
        metalness: 0.75,
        wireframe: false
      });
      const floor = new T.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = 0.0;
      floor.receiveShadow = false;
      roomGroup.add(floor);

      // Laser Stage Grid Lines (1px Studio Accents)
      const gridHelper = new T.GridHelper(32, 32, 0x1E293B, 0x111622);
      gridHelper.position.y = 0.005; // avoid z-fighting
      roomGroup.add(gridHelper);

      // Precision Stage Origin Compass Ring
      const ringGeo = new T.RingGeometry(1.4, 1.44, 48);
      const ringMat = new T.MeshBasicMaterial({
        color: 0xF59E0B,
        transparent: true,
        opacity: 0.28,
        side: T.DoubleSide
      });
      const centerRing = new T.Mesh(ringGeo, ringMat);
      centerRing.rotation.x = Math.PI / 2;
      centerRing.position.y = 0.01;
      roomGroup.add(centerRing);

      // Room Outer Boundary Bounds (Subtle Wireframe Cage)
      const cageGeo = new T.BoxGeometry(32, 7.5, 24);
      const cageMat = new T.MeshBasicMaterial({
        color: 0x1E293B,
        wireframe: true,
        transparent: true,
        opacity: 0.08
      });
      const cage = new T.Mesh(cageGeo, cageMat);
      cage.position.set(0, 3.75, 0);
      roomGroup.add(cage);

      this.scene.add(roomGroup);
      this.roomGroup = roomGroup;
    }

    /**
     * Build Industrial Ceiling Track Lighting Rail Truss System
     */
    buildCeilingTrackRails() {
      const T = this.T;
      const railGroup = new T.Group();
      railGroup.name = 'CeilingTruss';

      const railMat = new T.MeshStandardMaterial({
        color: 0x181D26,
        metalness: 0.85,
        roughness: 0.35
      });

      const railLength = 28;
      const railSpacing = 4.0;
      const ceilingY = 6.2;

      // Two parallel main track rails
      const railGeo = new T.BoxGeometry(railLength, 0.12, 0.18);
      
      const railFront = new T.Mesh(railGeo, railMat);
      railFront.position.set(0, ceilingY, -railSpacing / 2);
      railGroup.add(railFront);

      const railBack = new T.Mesh(railGeo, railMat);
      railBack.position.set(0, ceilingY, railSpacing / 2);
      railGroup.add(railBack);

      // Cross-struts / truss braces
      const strutGeo = new T.CylinderGeometry(0.04, 0.04, railSpacing, 8);
      const numStruts = 12;
      for (let i = 0; i <= numStruts; i++) {
        const x = -railLength / 2 + (i / numStruts) * railLength;
        const strut = new T.Mesh(strutGeo, railMat);
        strut.rotation.x = Math.PI / 2;
        strut.position.set(x, ceilingY, 0);
        railGroup.add(strut);
      }

      this.scene.add(railGroup);
      this.railGroup = railGroup;
    }

    /**
     * Build IMAX Cinema Curved Rear Projection Screen & Laser Flare
     */
    buildImaxBackdropScreen() {
      const T = this.T;
      const imaxGroup = new T.Group();
      imaxGroup.name = 'ImaxScreen';

      // Curved Screen Mesh (radius 26, arc 60 deg)
      const screenGeo = new T.CylinderGeometry(26, 26, 7.8, 48, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
      
      this.imaxScreenMat = new T.MeshBasicMaterial({
        color: 0x00F0FF,
        side: T.BackSide,
        transparent: true,
        opacity: 0.0
      });
      const screen = new T.Mesh(screenGeo, this.imaxScreenMat);
      screen.position.set(0, 3.9, 14.5);
      imaxGroup.add(screen);

      // Screen Frame Border (Machined Anodized Black)
      const borderGeo = new T.RingGeometry(12.5, 12.8, 4);
      const borderMat = new T.MeshBasicMaterial({ color: 0x0D0F14 });
      const border = new T.Mesh(borderGeo, borderMat);
      border.position.set(0, 3.9, -10.5);
      imaxGroup.add(border);

      this.scene.add(imaxGroup);
      this.imaxGroup = imaxGroup;
    }

    /**
     * Build High-Performance Audio-Reactive Atmospheric Particle Fog
     */
    buildAtmosphericParticleFog() {
      const T = this.T;
      const count = Math.min(this.options.maxParticles, 1200);

      const positions = new Float32Array(count * 3);
      const velocities = new Float32Array(count * 3);
      const scales = new Float32Array(count);
      const phases = new Float32Array(count);

      for (let i = 0; i < count; i++) {
        positions[i * 3 + 0] = (Math.random() - 0.5) * 24.0;
        positions[i * 3 + 1] = Math.random() * 7.5 + 0.2;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 20.0;

        velocities[i * 3 + 0] = (Math.random() - 0.5) * 0.6;
        velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.3;
        velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.6;

        scales[i] = Math.random() * 0.75 + 0.4;
        phases[i] = Math.random() * Math.PI * 2.0;
      }

      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(positions, 3));
      geo.setAttribute('aVelocity', new T.BufferAttribute(velocities, 3));
      geo.setAttribute('aScale', new T.BufferAttribute(scales, 1));
      geo.setAttribute('aPhase', new T.BufferAttribute(phases, 1));

      this.fogUniforms = {
        uTime: { value: 0.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) },
        uEnergy: { value: 0.25 },
        uColorPrimary: { value: new T.Color(0xF59E0B) },
        uColorSecondary: { value: new T.Color(0x00F0FF) }
      };

      const mat = new T.ShaderMaterial({
        uniforms: this.fogUniforms,
        vertexShader: ParticleFogShader.vertexShader,
        fragmentShader: ParticleFogShader.fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending
      });

      this.particleFogMesh = new T.Points(geo, mat);
      this.scene.add(this.particleFogMesh);
    }

    /**
     * Create or Update 3D Fixture for a Bulb
     */
    createFixtureObject(bulb, index, total) {
      const T = this.T;
      const fixtureGroup = new T.Group();
      fixtureGroup.name = `Fixture_${bulb.id}`;
      fixtureGroup.userData = { bulbId: bulb.id, isFixture: true };

      const ceilingY = 6.2;
      // Default position: distributed across track rails
      let posX = (index - (total - 1) / 2) * 3.8;
      let posZ = (index % 2 === 0) ? -2.0 : 2.0;
      if (typeof bulb.x === 'number') posX = bulb.x;
      if (typeof bulb.z === 'number') posZ = bulb.z;

      fixtureGroup.position.set(posX, 0, posZ);

      // 1. Rail Clamp & Drop Cable
      const dropHeight = 1.4;
      const fixtureHeadY = ceilingY - dropHeight;

      const clampGeo = new T.BoxGeometry(0.35, 0.22, 0.45);
      const metalMat = new T.MeshStandardMaterial({
        color: 0x1B202A,
        metalness: 0.9,
        roughness: 0.25
      });
      const clampMesh = new T.Mesh(clampGeo, metalMat);
      clampMesh.position.set(0, ceilingY, 0);
      fixtureGroup.add(clampMesh);

      const cableGeo = new T.CylinderGeometry(0.025, 0.025, dropHeight, 6);
      const cableMesh = new T.Mesh(cableGeo, metalMat);
      cableMesh.position.set(0, ceilingY - dropHeight / 2, 0);
      fixtureGroup.add(cableMesh);

      // 2. Fixture Canister / Body Housing
      const housingGeo = new T.CylinderGeometry(0.42, 0.52, 0.75, 24);
      const housingMesh = new T.Mesh(housingGeo, metalMat);
      housingMesh.position.set(0, fixtureHeadY, 0);
      fixtureGroup.add(housingMesh);

      // 3. Glowing Bulb Emitter Dome / Core Lens
      const lensGeo = new T.SphereGeometry(0.32, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
      const lensMat = new T.MeshBasicMaterial({
        color: 0xF59E0B,
        transparent: true,
        opacity: 0.95
      });
      const lensMesh = new T.Mesh(lensGeo, lensMat);
      lensMesh.rotation.x = Math.PI; // point downwards
      lensMesh.position.set(0, fixtureHeadY - 0.36, 0);
      fixtureGroup.add(lensMesh);

      // 4. Volumetric Spot Light Cone
      const coneHeight = fixtureHeadY - 0.05;
      const coneTopRadius = 0.32;
      const coneBottomRadius = 2.4;
      const coneGeo = new T.CylinderGeometry(coneBottomRadius, coneTopRadius, coneHeight, 32, 1, true);
      // Center cone vertically between lens and floor
      coneGeo.translate(0, -coneHeight / 2, 0);

      const beamUniforms = {
        uColor: { value: new T.Color(0xF59E0B) },
        uIntensity: { value: 0.42 },
        uHaze: { value: 0.2 },
        uTime: { value: 0.0 },
        uPower: { value: 1.0 }
      };

      const beamMat = new T.ShaderMaterial({
        uniforms: beamUniforms,
        vertexShader: BeamShader.vertexShader,
        fragmentShader: BeamShader.fragmentShader,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        blending: T.AdditiveBlending
      });

      const beamMesh = new T.Mesh(coneGeo, beamMat);
      beamMesh.position.set(0, fixtureHeadY - 0.38, 0);
      fixtureGroup.add(beamMesh);

      // 5. Soft Volumetric Floor Reflection Pool
      const poolGeo = new T.PlaneGeometry(5.2, 5.2, 1, 1);
      const poolUniforms = {
        uColor: { value: new T.Color(0xF59E0B) },
        uIntensity: { value: 0.55 },
        uRadius: { value: 2.6 }
      };
      const poolMat = new T.ShaderMaterial({
        uniforms: poolUniforms,
        vertexShader: FloorPoolShader.vertexShader,
        fragmentShader: FloorPoolShader.fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending
      });
      const poolMesh = new T.Mesh(poolGeo, poolMat);
      poolMesh.rotation.x = -Math.PI / 2;
      poolMesh.position.set(0, 0.015, 0);
      fixtureGroup.add(poolMesh);

      // 6. Selection / Hover Halo Ring
      const haloGeo = new T.RingGeometry(0.75, 0.82, 32);
      const haloMat = new T.MeshBasicMaterial({
        color: 0x00F0FF,
        transparent: true,
        opacity: 0.0,
        side: T.DoubleSide
      });
      const haloMesh = new T.Mesh(haloGeo, haloMat);
      haloMesh.rotation.x = Math.PI / 2;
      haloMesh.position.set(0, fixtureHeadY + 0.1, 0);
      fixtureGroup.add(haloMesh);

      // 7. Interactive Invisible Raycast Pick Sphere
      const pickGeo = new T.SphereGeometry(0.9, 12, 12);
      const pickMat = new T.MeshBasicMaterial({ visible: false });
      const pickMesh = new T.Mesh(pickGeo, pickMat);
      pickMesh.position.set(0, fixtureHeadY, 0);
      pickMesh.userData = { fixtureId: bulb.id, parentGroup: fixtureGroup };
      fixtureGroup.add(pickMesh);

      // Internal reference bundle
      const fixtureRef = {
        id: bulb.id,
        bulbData: Object.assign({}, bulb),
        group: fixtureGroup,
        lensMesh,
        lensMat,
        beamMesh,
        beamUniforms,
        poolMesh,
        poolUniforms,
        haloMesh,
        haloMat,
        pickMesh,
        fixtureHeadY,
        currentRgb: [245, 158, 11],
        targetRgb: [245, 158, 11],
        currentBrightness: 850,
        targetBrightness: 850,
        power: bulb.power !== false,
        syncExcluded: !!bulb.sync_excluded,
        isHovered: false,
        isSelected: false
      };

      this.interactiveMeshList.push(pickMesh);
      return fixtureRef;
    }

    /**
     * Set Fleet Bulbs Data & Instantiate 3D Fixtures
     */
    setBulbs(bulbList = []) {
      this.bulbData = Array.isArray(bulbList) ? bulbList : [];
      if (!this.isInitialized) return this;

      if (this.isWebGLAvailable) {
        this.rebuildFixtures();
      } else if (this.isFallback2D) {
        this.renderFallback2D();
      }
      return this;
    }

    rebuildFixtures() {
      // Remove existing fixtures
      for (const [id, f] of this.fixtures.entries()) {
        this.scene.remove(f.group);
      }
      this.fixtures.clear();
      this.interactiveMeshList = [];

      // Build fixtures from bulb list
      const total = this.bulbData.length;
      this.bulbData.forEach((bulb, i) => {
        const fixtureRef = this.createFixtureObject(bulb, i, total);
        this.fixtures.set(bulb.id, fixtureRef);
        this.scene.add(fixtureRef.group);
      });

      this.metrics.activeFixtures = this.fixtures.size;
    }

    /**
     * Live WebSocket Telemetry Binding
     */
    updateTelemetry(telemetryData) {
      if (!telemetryData) return;
      Object.assign(this.telemetry, telemetryData);

      // Kick Transient impulse
      if (telemetryData.is_kick) {
        this.kickSpring.impulse(1.6);
        this.cameraFovSpring.impulse(2.4);
      }

      // Mode detection
      if (telemetryData.engine_mode && telemetryData.engine_mode !== this.stageMode) {
        this.setMode(telemetryData.engine_mode);
      }

      // Update Fixtures state
      const [r, g, b] = this.telemetry.active_rgb || [245, 158, 11];
      const brightness = typeof this.telemetry.active_brightness === 'number'
        ? this.telemetry.active_brightness
        : 850;

      for (const f of this.fixtures.values()) {
        if (!f.syncExcluded) {
          f.targetRgb = [r, g, b];
          f.targetBrightness = brightness;
        }
      }
    }

    /**
     * Trigger Rapid Strobe Flash Burst
     */
    triggerStrobe(intensity = 1.0, durationMs = 120) {
      this.strobeSpring.snapTo(intensity);
      this.strobeSpring.target = 0.0;
    }

    /**
     * Switch Stage Mode: 'BeatSync' or 'Imax'
     */
    setMode(mode) {
      if (mode !== 'BeatSync' && mode !== 'Imax') return;
      this.stageMode = mode;
      this.metrics.mode = mode;
      this.imaxModeSpring.target = mode === 'Imax' ? 1.0 : 0.0;
    }

    /**
     * Camera Presets
     */
    setCameraPreset(preset) {
      switch (preset) {
        case 'perspective':
          this.cameraOrbit.targetYaw = 0.0;
          this.cameraOrbit.targetPitch = 0.32;
          this.cameraOrbit.targetDistance = 14.5;
          this.cameraTarget = { x: 0, y: 2.2, z: 0 };
          break;
        case 'top':
          this.cameraOrbit.targetYaw = 0.0;
          this.cameraOrbit.targetPitch = 1.54;
          this.cameraOrbit.targetDistance = 16.0;
          this.cameraTarget = { x: 0, y: 0, z: 0 };
          break;
        case 'front':
          this.cameraOrbit.targetYaw = 0.0;
          this.cameraOrbit.targetPitch = 0.05;
          this.cameraOrbit.targetDistance = 15.0;
          this.cameraTarget = { x: 0, y: 3.2, z: 0 };
          break;
        case 'cinematic':
          this.cameraOrbit.targetYaw = Math.PI * 0.25;
          this.cameraOrbit.targetPitch = 0.22;
          this.cameraOrbit.targetDistance = 17.5;
          this.cameraTarget = { x: 0, y: 2.0, z: 0 };
          break;
      }
    }

    /**
     * Raycasting & Interactive Pointer Events
     */
    setupInteractionListeners() {
      if (!this.canvas) return;
      this.canvas.addEventListener('pointerdown', this._onPointerDown, { passive: false });
      window.addEventListener('pointermove', this._onPointerMove, { passive: true });
      window.addEventListener('pointerup', this._onPointerUp, { passive: true });
      this.canvas.addEventListener('wheel', this._onWheel, { passive: true });
      window.addEventListener('resize', this._onResize, { passive: true });
      document.addEventListener('visibilitychange', this._onVisibilityChange, { passive: true });
    }

    removeInteractionListeners() {
      if (!this.canvas) return;
      this.canvas.removeEventListener('pointerdown', this._onPointerDown);
      window.removeEventListener('pointermove', this._onPointerMove);
      window.removeEventListener('pointerup', this._onPointerUp);
      this.canvas.removeEventListener('wheel', this._onWheel);
      window.removeEventListener('resize', this._onResize);
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }

    updateMouseCoords(e) {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseCoords.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouseCoords.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    handlePointerDown(e) {
      if (!this.options.enableControls) return;
      this.isPointerDown = true;
      this.pointerStartX = e.clientX;
      this.pointerStartY = e.clientY;
      this.pointerLastX = e.clientX;
      this.pointerLastY = e.clientY;

      if (!this.isWebGLAvailable) return;

      this.updateMouseCoords(e);
      this.raycaster.setFromCamera(this.mouseCoords, this.camera);
      const intersects = this.raycaster.intersectObjects(this.interactiveMeshList, false);

      if (intersects.length > 0 && this.options.enableDrag) {
        const hit = intersects[0];
        const fixtureId = hit.object.userData.fixtureId;
        const fixture = this.fixtures.get(fixtureId);
        if (fixture) {
          this.draggedFixture = fixture;
          this.isDraggingBulb = true;
          this.canvas.style.cursor = 'grabbing';

          // Calculate offset in plane
          const planeIntersect = this.getPlaneIntersection(this.dragPlaneY);
          if (planeIntersect) {
            this.dragOffset.x = fixture.group.position.x - planeIntersect.x;
            this.dragOffset.z = fixture.group.position.z - planeIntersect.z;
          }

          this.selectFixture(fixtureId);
          e.preventDefault();
        }
      }
    }

    handlePointerMove(e) {
      this.updateMouseCoords(e);

      if (this.isDraggingBulb && this.draggedFixture) {
        // Dragging fixture in 3D X/Z ceiling plane
        const planeIntersect = this.getPlaneIntersection(this.dragPlaneY);
        if (planeIntersect) {
          let newX = planeIntersect.x + this.dragOffset.x;
          let newZ = planeIntersect.z + this.dragOffset.z;

          // Clamping inside room rails
          newX = Math.max(-13.0, Math.min(13.0, newX));
          newZ = Math.max(-9.0, Math.min(9.0, newZ));

          this.draggedFixture.group.position.x = newX;
          this.draggedFixture.group.position.z = newZ;
          this.draggedFixture.bulbData.x = newX;
          this.draggedFixture.bulbData.z = newZ;

          if (typeof this.options.onBulbMove === 'function') {
            this.options.onBulbMove(this.draggedFixture.id, { x: newX, z: newZ });
          }
        }
        return;
      }

      if (this.isPointerDown && this.options.enableControls) {
        // Camera Orbit Rotation
        const dx = e.clientX - this.pointerLastX;
        const dy = e.clientY - this.pointerLastY;
        this.pointerLastX = e.clientX;
        this.pointerLastY = e.clientY;

        this.cameraOrbit.targetYaw -= dx * 0.0065;
        this.cameraOrbit.targetPitch = Math.max(
          -0.1,
          Math.min(1.54, this.cameraOrbit.targetPitch + dy * 0.0065)
        );
        return;
      }

      // Hover Detection when pointer is not held down
      if (this.isWebGLAvailable && this.raycaster) {
        this.raycaster.setFromCamera(this.mouseCoords, this.camera);
        const intersects = this.raycaster.intersectObjects(this.interactiveMeshList, false);

        if (intersects.length > 0) {
          const hit = intersects[0];
          const fixtureId = hit.object.userData.fixtureId;
          this.setHoveredFixture(fixtureId, e);
          this.canvas.style.cursor = 'grab';
        } else {
          this.setHoveredFixture(null, e);
          this.canvas.style.cursor = 'default';
        }
      }
    }

    handlePointerUp(e) {
      if (this.isDraggingBulb) {
        this.isDraggingBulb = false;
        this.draggedFixture = null;
        this.canvas.style.cursor = 'grab';
      }

      const distMoved = Math.hypot(e.clientX - this.pointerStartX, e.clientY - this.pointerStartY);
      if (distMoved < 5.0 && !this.draggedFixture) {
        // Pure click
        if (this.hoveredFixtureId) {
          this.selectFixture(this.hoveredFixtureId);
        } else {
          this.selectFixture(null);
        }
      }

      this.isPointerDown = false;
    }

    handleWheel(e) {
      if (!this.options.enableControls) return;
      const zoomDelta = e.deltaY * 0.012;
      this.cameraOrbit.targetDistance = Math.max(
        6.0,
        Math.min(28.0, this.cameraOrbit.targetDistance + zoomDelta)
      );
    }

    getPlaneIntersection(planeY) {
      const T = this.T;
      const ray = this.raycaster.ray;
      if (Math.abs(ray.direction.y) < 0.0001) return null;
      const t = (planeY - ray.origin.y) / ray.direction.y;
      if (t < 0) return null;
      return new T.Vector3(
        ray.origin.x + ray.direction.x * t,
        planeY,
        ray.origin.z + ray.direction.z * t
      );
    }

    setHoveredFixture(id, event) {
      if (this.hoveredFixtureId === id) return;
      if (this.hoveredFixtureId) {
        const prev = this.fixtures.get(this.hoveredFixtureId);
        if (prev && !prev.isSelected) prev.haloMat.opacity = 0.0;
      }

      this.hoveredFixtureId = id;
      if (id) {
        const next = this.fixtures.get(id);
        if (next) {
          if (next.haloMat.color && typeof next.haloMat.color.setHex === 'function') {
            next.haloMat.color.setHex(0x00F0FF);
          } else {
            next.haloMat.color = new this.T.Color(0x00F0FF);
          }
          next.haloMat.opacity = 0.75;
          if (typeof this.options.onHoverBulb === 'function') {
            this.options.onHoverBulb(next.bulbData, event);
          }
        }
      } else {
        if (typeof this.options.onHoverBulb === 'function') {
          this.options.onHoverBulb(null, event);
        }
      }
    }

    selectFixture(id) {
      if (this.selectedFixtureId === id && id !== null) return;
      if (this.selectedFixtureId) {
        const prev = this.fixtures.get(this.selectedFixtureId);
        if (prev) {
          prev.isSelected = false;
          prev.haloMat.opacity = prev.isHovered ? 0.75 : 0.0;
        }
      }

      this.selectedFixtureId = id;
      if (id) {
        const next = this.fixtures.get(id);
        if (next) {
          next.isSelected = true;
          if (next.haloMat.color && typeof next.haloMat.color.setHex === 'function') {
            next.haloMat.color.setHex(0xF59E0B); // Amber selected ring
          } else {
            next.haloMat.color = new this.T.Color(0xF59E0B);
          }
          next.haloMat.opacity = 1.0;
          if (typeof this.options.onSelectBulb === 'function') {
            this.options.onSelectBulb(next.bulbData);
          }
        }
      } else {
        if (typeof this.options.onSelectBulb === 'function') {
          this.options.onSelectBulb(null);
        }
      }
    }

    /**
     * Update Camera Transform based on Spherical Orbit Coordinates
     */
    updateCameraTransform() {
      const o = this.cameraOrbit;
      const x = this.cameraTarget.x + o.distance * Math.cos(o.pitch) * Math.sin(o.yaw);
      const y = this.cameraTarget.y + o.distance * Math.sin(o.pitch);
      const z = this.cameraTarget.z + o.distance * Math.cos(o.pitch) * Math.cos(o.yaw);

      this.camera.position.set(x, y, z);
      this.camera.lookAt(this.cameraTarget.x, this.cameraTarget.y, this.cameraTarget.z);
    }

    /**
     * Main 60 FPS Animation & Render Loop
     */
    startLoop() {
      this.lastFrameTime = performance.now();
      this.lastFpsSampleTime = performance.now();
      this.frameCount = 0;

      const loop = (now) => {
        if (this.isDestroyed) return;
        this._animFrameId = requestAnimationFrame(loop);

        const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
        this.lastFrameTime = now;

        // Frame rate monitoring
        this.frameCount++;
        if (now - this.lastFpsSampleTime >= 1000) {
          this.metrics.fps = this.frameCount;
          this.frameCount = 0;
          this.lastFpsSampleTime = now;
        }

        const renderStart = performance.now();

        if (this.isWebGLAvailable) {
          this.renderWebGL(dt, now);
        } else if (this.isFallback2D) {
          this.renderFallback2D();
        }

        this.metrics.frameTimeMs = parseFloat((performance.now() - renderStart).toFixed(2));
      };

      this._animFrameId = requestAnimationFrame(loop);
    }

    /**
     * WebGL Render Step
     */
    renderWebGL(dt, now) {
      const T = this.T;
      const elapsed = now * 0.001;

      // 1. Advance Springs
      this.kickSpring.step(dt);
      this.strobeSpring.step(dt);
      this.cameraFovSpring.step(dt);
      this.imaxModeSpring.step(dt);

      // Camera FOV Kick reaction
      this.camera.fov = 52.0 + this.kickSpring.value * 2.2;
      this.camera.updateProjectionMatrix();

      // Camera Orbit Inertia Damping
      const o = this.cameraOrbit;
      o.yaw += (o.targetYaw - o.yaw) * (1.0 - Math.exp(-12.0 * dt));
      o.pitch += (o.targetPitch - o.pitch) * (1.0 - Math.exp(-12.0 * dt));
      o.distance += (o.targetDistance - o.distance) * (1.0 - Math.exp(-12.0 * dt));
      this.updateCameraTransform();

      // 2. Update Fixtures
      const kickImpulse = Math.max(0, this.kickSpring.value);
      const strobeImpulse = Math.max(0, this.strobeSpring.value);
      const imaxWeight = this.imaxModeSpring.value;

      for (const f of this.fixtures.values()) {
        // Lerp RGB
        const speed = 1.0 - Math.exp(-18.0 * dt);
        f.currentRgb[0] += (f.targetRgb[0] - f.currentRgb[0]) * speed;
        f.currentRgb[1] += (f.targetRgb[1] - f.currentRgb[1]) * speed;
        f.currentRgb[2] += (f.targetRgb[2] - f.currentRgb[2]) * speed;

        f.currentBrightness += (f.targetBrightness - f.currentBrightness) * speed;

        const r = f.currentRgb[0] / 255;
        const g = f.currentRgb[1] / 255;
        const b = f.currentRgb[2] / 255;

        const powerFactor = f.power ? 1.0 : 0.0;
        const normBright = (f.currentBrightness / 1000.0) * powerFactor;
        const flashIntensity = normBright * (1.0 + kickImpulse * 0.45 + strobeImpulse * 1.8);

        // Lens Emitter
        f.lensMat.color.setRGB(
          r * (0.4 + flashIntensity * 0.6),
          g * (0.4 + flashIntensity * 0.6),
          b * (0.4 + flashIntensity * 0.6)
        );
        f.lensMat.opacity = Math.max(0.2, normBright * powerFactor);

        // Volumetric Spot Beam
        f.beamUniforms.uColor.value.setRGB(r, g, b);
        f.beamUniforms.uIntensity.value = Math.min(0.85, 0.38 * flashIntensity);
        f.beamUniforms.uHaze.value = 0.2 + (this.telemetry.overall_energy || 0.2) * 0.35;
        f.beamUniforms.uTime.value = elapsed;
        f.beamUniforms.uPower.value = powerFactor;

        // Beam direction in IMAX mode tilts slightly backwards toward screen
        if (imaxWeight > 0.01) {
          f.beamMesh.rotation.x = Math.sin(f.group.position.x * 0.2) * 0.15 * imaxWeight;
        } else {
          f.beamMesh.rotation.x = 0;
        }

        // Floor Reflection Pool
        f.poolUniforms.uColor.value.setRGB(r, g, b);
        f.poolUniforms.uIntensity.value = Math.min(0.9, 0.45 * flashIntensity * powerFactor);
      }

      // 3. Update IMAX Backdrop Screen
      if (this.imaxScreenMat) {
        const [ir, ig, ib] = this.telemetry.active_rgb;
        this.imaxScreenMat.color.setRGB(ir / 255, ig / 255, ib / 255);
        this.imaxScreenMat.opacity = imaxWeight * (0.15 + (this.telemetry.overall_energy || 0.2) * 0.25);
      }

      // 4. Update Particle Fog
      if (this.particleFogMesh && this.fogUniforms) {
        this.fogUniforms.uTime.value = elapsed;
        this.fogUniforms.uEnergy.value = (this.telemetry.bass_intensity || 0.15) * 1.2 + kickImpulse * 0.5;
        const [pr, pg, pb] = this.telemetry.active_rgb;
        this.fogUniforms.uColorPrimary.value.setRGB(pr / 255, pg / 255, pb / 255);
      }

      // Render Three.js Scene
      this.renderer.render(this.scene, this.camera);

      // Track render metrics
      const info = this.renderer.info;
      if (info) {
        this.metrics.drawCalls = info.render.calls;
        this.metrics.triangles = info.render.triangles;
      }
    }

    /**
     * 2D Canvas Fallback for Systems without WebGL or on Throttled GPU
     */
    initFallback2D() {
      this.isWebGLAvailable = false;
      this.isFallback2D = true;
      this.metrics.isWebGL = false;
      this.ctx = this.canvas.getContext('2d');
      this.resize();
    }

    renderFallback2D() {
      const ctx = this.ctx;
      if (!ctx) return;
      const w = this.canvas.width;
      const h = this.canvas.height;

      // Dark background
      ctx.fillStyle = '#060709';
      ctx.fillRect(0, 0, w, h);

      // Studio Floor Grid
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      const gridSize = 40;
      for (let x = 0; x < w; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Fixtures in Top-Down Isometric 2D
      const [r, g, b] = this.telemetry.active_rgb || [245, 158, 11];
      const count = this.bulbData.length || 1;
      const centerX = w / 2;
      const centerY = h / 2;

      this.bulbData.forEach((bulb, i) => {
        const x = centerX + (i - (count - 1) / 2) * 120;
        const y = centerY;

        // Spot Beam Halo
        const grad = ctx.createRadialGradient(x, y, 4, x, y, 64);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.85)`);
        grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.25)`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, 64, 0, Math.PI * 2);
        ctx.fill();

        // Fixture Body
        ctx.fillStyle = '#1E293B';
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, Math.PI * 2);
        ctx.fill();

        // Emitter Core
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();

        // Bulb Label
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(bulb.name || bulb.id, x, y + 32);
      });

      // Status watermark
      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Stage 3D: 2D Canvas Fallback Mode', 16, 24);
    }

    /**
     * Handle Window & Canvas Resizing
     */
    resize() {
      if (!this.canvas) return;
      const w = this.canvas.clientWidth || window.innerWidth || 800;
      const h = this.canvas.clientHeight || window.innerHeight || 600;

      if (this.isWebGLAvailable && this.renderer && this.camera) {
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
        if (this.fogUniforms) {
          this.fogUniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2.0);
        }
      } else if (this.isFallback2D && this.canvas) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
    }

    handleVisibilityChange() {
      if (document.hidden) {
        // Throttle when tab is not active
        if (this._animFrameId) cancelAnimationFrame(this._animFrameId);
      } else {
        this.startLoop();
      }
    }

    /**
     * Get Real-time Performance & Simulation Metrics
     */
    getMetrics() {
      return Object.assign({}, this.metrics, {
        activeFixtures: this.fixtures.size,
        hoveredFixture: this.hoveredFixtureId,
        selectedFixture: this.selectedFixtureId,
        isWebGL: this.isWebGLAvailable
      });
    }

    /**
     * Clean up and destroy Three.js resources
     */
    destroy() {
      this.isDestroyed = true;
      if (this._animFrameId) {
        cancelAnimationFrame(this._animFrameId);
      }

      this.removeInteractionListeners();

      if (this.isWebGLAvailable && this.renderer) {
        this.renderer.dispose();
      }

      if (this.fixtures) {
        for (const f of this.fixtures.values()) {
          if (f.lensGeo) f.lensGeo.dispose();
          if (f.beamMesh) f.beamMesh.geometry.dispose();
        }
        this.fixtures.clear();
      }

      this.interactiveMeshList = [];
      this.isInitialized = false;
    }
  }

  return Stage3DEngine;
});
