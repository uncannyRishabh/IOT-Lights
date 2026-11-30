    const cameraFovSpring = new SpringValue(60, 240, 20, 1);

    // Parameter-Driven & "Water on a Woofer" Faraday Standing-Wave Springs
    const meshFreqSpring = new SpringValue(0.13, 200, 18, 1);
    const waveGainSpring = new SpringValue(1.0, 200, 18, 1);
    const flowVelSpring = new SpringValue(1.15, 180, 16, 1);
    const wooferBeatSpring = new SpringValue(0.0, 340, 17, 1); // Underdamped woofer cone spring for beat peaks/troughs
    const masterLumSpring = new SpringValue(1.0, 180, 16, 1);
    const stemBiasSpring = new SpringValue(0.0, 200, 18, 1);
    let colorLerpRate = 10.0;

    // Canonical 5-Stop HSV LUT matching ColorPalette::hues() in Rust
    const PALETTE_STOPS = {
      Cyberpunk:    [{ h: 180, s: 0.95, v: 1.0 }, { h: 300, s: 0.95, v: 1.0 }, { h: 270, s: 0.90, v: 0.95 }, { h: 210, s: 0.95, v: 1.0 }, { h: 330, s: 0.95, v: 1.0 }],
      Synthwave:    [{ h: 25,  s: 0.95, v: 1.0 }, { h: 330, s: 0.92, v: 0.95 }, { h: 280, s: 0.90, v: 0.90 }, { h: 45,  s: 0.95, v: 1.0 }, { h: 310, s: 0.90, v: 0.95 }],
      ClubRave:     [{ h: 0,   s: 1.00, v: 1.0 }, { h: 120, s: 1.00, v: 1.0 }, { h: 240, s: 1.00, v: 1.0 }, { h: 60,  s: 1.00, v: 1.0 }, { h: 300, s: 1.00, v: 1.0 }],
      Vaporwave:    [{ h: 320, s: 0.72, v: 0.98 }, { h: 180, s: 0.75, v: 0.98 }, { h: 260, s: 0.68, v: 0.95 }, { h: 30,  s: 0.70, v: 0.98 }, { h: 200, s: 0.75, v: 0.95 }],
      AmbientChill: [{ h: 140, s: 0.80, v: 0.85 }, { h: 200, s: 0.85, v: 0.90 }, { h: 40,  s: 0.75, v: 0.88 }, { h: 170, s: 0.82, v: 0.85 }, { h: 220, s: 0.85, v: 0.90 }]
    };

    function getActivePaletteStops() {
      if (syncSettings.palette === 'Custom' && Array.isArray(syncSettings.custom_palette) && syncSettings.custom_palette.length > 0) {
        return syncSettings.custom_palette;
      }
      return PALETTE_STOPS[syncSettings.palette] || PALETTE_STOPS.Cyberpunk;
    }

    function samplePaletteStop(stops, index) {
      if (!stops || stops.length === 0) return new THREE.Color(0x00F0FF);
      const stop = stops[((index % stops.length) + stops.length) % stops.length];
      const rgb = hsvToRgbObj(stop.h, stop.s, stop.v);
      return new THREE.Color(rgb.r / 255, rgb.g / 255, rgb.b / 255);
    }

    function triggerPaletteImpulse() {
      const stops = getActivePaletteStops();
      targetPrimaryColor.copy(samplePaletteStop(stops, 0));
      targetSecondaryColor.copy(samplePaletteStop(stops, 1));
      targetTertiaryColor.copy(samplePaletteStop(stops, 2));
      shockwaveRadius = 1.0;
      shockwaveIntensity = 1.6;
    }

    function updateMeshConstraints() {
      const sens = Math.max(0.20, Math.min(3.00, syncSettings.sensitivity || 1.0));
      meshFreqSpring.target = 0.09 + ((sens - 0.20) / 2.80) * 0.14;
      waveGainSpring.target = 0.70 + ((sens - 0.20) / 2.80) * 1.15;

      const spd = Math.max(0.10, Math.min(1.00, syncSettings.transition_speed || 0.65));
      flowVelSpring.target = 0.65 + ((spd - 0.10) / 0.90) * 1.10;
      colorLerpRate = 3.0 + ((spd - 0.10) / 0.90) * 15.0;

      const bright = Math.max(0.01, Math.min(1.00, syncSettings.master_brightness || 1.0));
      masterLumSpring.target = 0.15 + ((bright - 0.01) / 0.99) * 0.85;

      if (syncSettings.focus_mode === 'VocalsOnly') {
        stemBiasSpring.target = -1.0;
      } else if (syncSettings.focus_mode === 'InstrumentsOnly') {
        stemBiasSpring.target = 1.0;
      } else {
        stemBiasSpring.target = 0.0;
      }
    }

    // =========================================================================
    // 100% GPU-DRIVEN THREE.JS "WATER ON A WOOFER" SHADER VISUALIZER
    // =========================================================================
    const canvas = document.getElementById('threeCanvas');
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    const isMobile = window.innerWidth < 768;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x08090C, 1.0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, -18, 14);
    camera.rotation.x = 0.95;

    // 1. GPU Terrain ShaderMaterial ("Water on a Woofer": Sound Level drives fluid motion, Beats drive peaks/troughs!)
    const segs = isMobile ? 52 : 88;
    const terrainGeo = new THREE.PlaneGeometry(86, 86, segs, segs);

    const terrainUniforms = {
      uWaterPhase: { value: 0.0 },        // Pre-integrated on CPU from Sound Level (zero phase jumps!)
      uBeatRipplePhase: { value: 0.0 },   // Pre-integrated outward radial wave phase from Beats
      uSoundLevel: { value: 0.12 },       // Smoothed Sound Level (RMS + energy)
      uWooferExcursion: { value: 0.08 },  // Beat-driven vertical peak/trough cone excursion
      uInstrument: { value: 0.1 },
      uVocal: { value: 0.05 },
      uKickImpulse: { value: 0.0 },
      uShockRadius: { value: 0.0 },
      uShockIntensity: { value: 0.0 },
      uMeshFrequency: { value: 0.13 },
      uWaveGain: { value: 1.0 },
      uMasterLuminance: { value: 1.0 },
      uStemGeometryBias: { value: 0.0 },
      uColorPrimary: { value: new THREE.Color(0x00F0FF) },
      uColorSecondary: { value: new THREE.Color(0x6366F1) },
      uColorTertiary: { value: new THREE.Color(0xF43F5E) },
      uAmbientBoost: { value: 0.0 }
    };

    const terrainVertexShader = `
      uniform float uWaterPhase;
      uniform float uBeatRipplePhase;
      uniform float uSoundLevel;
      uniform float uWooferExcursion;
      uniform float uInstrument;
      uniform float uVocal;
      uniform float uKickImpulse;
      uniform float uShockRadius;
      uniform float uShockIntensity;
      uniform float uMeshFrequency;
      uniform float uWaveGain;
      uniform float uMasterLuminance;
      uniform float uStemGeometryBias;

      varying float vElevation;
      varying float vDist;

      void main() {
        vec3 pos = position;
        float dist = length(pos.xy);
        float angle = atan(pos.y, pos.x);
        vDist = dist;

        // 1. Continuous fluid wave motion driven by Sound Level (via pre-integrated uWaterPhase -> zero jitter!)
        float gridFlow = sin(pos.x * uMeshFrequency + uWaterPhase) * cos(pos.y * uMeshFrequency + uWaterPhase * 0.86);
        float radialFlow = sin(dist * (uMeshFrequency * 1.28) - uWaterPhase * 1.15) * cos(angle * 3.0 + uWaterPhase * 0.45);

        float vocalWeight = clamp(-uStemGeometryBias, 0.0, 1.0);
        float instWeight  = clamp(uStemGeometryBias, 0.0, 1.0);
        float fluidSurface = mix(
          mix(gridFlow, radialFlow, 0.38),
          radialFlow,
          vocalWeight * 0.72
        );
        fluidSurface = mix(fluidSurface, gridFlow, instWeight * 0.72);

        // Capillary shimmer scaled by live Sound Level
        float capillary = sin(pos.x * 0.25 - uWaterPhase * 1.25 + pos.y * 0.21) * (0.20 + uSoundLevel * 0.65 + uVocal * 0.85);

        // 2. "Water on a Woofer" Faraday Standing-Wave Peaks & Troughs (Driven by the Beat!)
        float wooferMembrane = cos(dist * 0.22 - uBeatRipplePhase) * cos(angle * 4.0) * exp(-dist * 0.020);
        float standingNodes = sin(pos.x * 0.17) * sin(pos.y * 0.17);
        float beatPeakAmp = (uWooferExcursion * 2.4 + uInstrument * 2.6 + uKickImpulse * 2.5) * uWaveGain;
        float beatStandingWave = (wooferMembrane * 0.65 + standingNodes * 0.35) * beatPeakAmp;

        float soundWaveAmp = (0.75 + uSoundLevel * 1.65) * uWaveGain;
        float z = (fluidSurface * soundWaveAmp + capillary + beatStandingWave) * (0.45 + uMasterLuminance * 0.65);

        // 3. Concentric shockwave ring on hard kick drum hits
        if (uShockRadius > 0.01) {
          float ringDiff = abs(dist - uShockRadius);
          if (ringDiff < 5.5) {
            float ringProfile = cos((ringDiff / 5.5) * 1.570796);
            z += ringProfile * uShockIntensity;
          }
        }

        pos.z += z;
        vElevation = z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `;

    const terrainFragmentShader = `
      uniform vec3 uColorPrimary;
      uniform vec3 uColorSecondary;
      uniform vec3 uColorTertiary;
      uniform float uAmbientBoost;
      uniform float uMasterLuminance;
      varying float vElevation;
      varying float vDist;

      void main() {
        float t = clamp((vElevation + 3.2) / 6.8, 0.0, 1.0);
        vec3 col = t < 0.5
          ? mix(uColorSecondary, uColorPrimary, t * 2.0)
          : mix(uColorPrimary, uColorTertiary, (t - 0.5) * 2.0);
        float edgeFade = 1.0 - smoothstep(22.0, 44.0, vDist);
        float alpha = (0.38 + t * 0.40 + uAmbientBoost * 0.22) * (0.45 + uMasterLuminance * 0.55) * edgeFade;
        gl_FragColor = vec4(col, alpha);
      }
    `;

    const terrainMat = new THREE.ShaderMaterial({
      uniforms: terrainUniforms,
      vertexShader: terrainVertexShader,
      fragmentShader: terrainFragmentShader,
      wireframe: true,
      transparent: true,
      depthWrite: false
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    scene.add(terrainMesh);

    // 2. GPU Circular Soft-Orb Particle System (100% Vertex Shader drift + Fragment Shader circular SDF!)
    const particleCount = isMobile ? 700 : 1800;
    const particleGeo = new THREE.BufferGeometry();
    const pOrigins = new Float32Array(particleCount * 3);
    const pVelocities = new Float32Array(particleCount * 3);
    const pScales = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      pOrigins[i * 3]     = (Math.random() - 0.5) * 84.0;
      pOrigins[i * 3 + 1] = (Math.random() - 0.5) * 84.0;
      pOrigins[i * 3 + 2] = Math.random() * 26.0 - 2.0;

      pVelocities[i * 3]     = (Math.random() - 0.5) * 0.7;
      pVelocities[i * 3 + 1] = (Math.random() - 0.5) * 0.7;
      pVelocities[i * 3 + 2] = Math.random() * 1.1 + 0.35;

      pScales[i] = Math.random() * 0.75 + 0.45;
    }

    particleGeo.setAttribute('position', new THREE.BufferAttribute(pOrigins, 3));
    particleGeo.setAttribute('aVelocity', new THREE.BufferAttribute(pVelocities, 3));
    particleGeo.setAttribute('aScale', new THREE.BufferAttribute(pScales, 1));

    const particleUniforms = {
      uTime: { value: 0.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) },
      uColorPrimary: { value: new THREE.Color(0x00F0FF) },
      uColorSecondary: { value: new THREE.Color(0xF59E0B) },
      uEnergy: { value: 0.15 },
      uMasterLuminance: { value: 1.0 }
    };

    const particleVertexShader = `
      attribute vec3 aVelocity;
      attribute float aScale;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uEnergy;
      uniform float uMasterLuminance;
      varying float vAlpha;
      varying float vColorMix;

      void main() {
        vec3 pos = position;
        float speed = uTime * (1.0 + uEnergy * 0.45);
        pos.x = mod(pos.x + aVelocity.x * speed + 42.0, 84.0) - 42.0;
        pos.y = mod(pos.y + aVelocity.y * speed + 42.0, 84.0) - 42.0;
        pos.z = mod(pos.z + aVelocity.z * speed + 2.0, 26.0) - 2.0;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float dist = -mvPosition.z;
        gl_PointSize = clamp((18.0 * aScale * uPixelRatio * (1.0 + uEnergy * 0.5) * (0.45 + uMasterLuminance * 0.55)) / max(dist, 1.0), 2.0, 22.0);
        vAlpha = smoothstep(26.0, 14.0, pos.z) * smoothstep(-2.0, 2.5, pos.z) * (0.45 + uMasterLuminance * 0.55);
        vColorMix = aScale;
      }
    `;

    // Fragment shader renders a smooth anti-aliased CIRCLE (never a square!)
    const particleFragmentShader = `
      uniform vec3 uColorPrimary;
      uniform vec3 uColorSecondary;
      varying float vAlpha;
      varying float vColorMix;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        // Soft circular core + radial halo
        float circle = smoothstep(0.5, 0.10, d);
        vec3 col = mix(uColorPrimary, uColorSecondary, vColorMix);
        gl_FragColor = vec4(col, circle * vAlpha * 0.85);
      }
    `;

    const particleMat = new THREE.ShaderMaterial({
      uniforms: particleUniforms,
      vertexShader: particleVertexShader,
      fragmentShader: particleFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const particleSystem = new THREE.Points(particleGeo, particleMat);
    scene.add(particleSystem);

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      particleUniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2.0);
    });

    // Clicking visualizer opens / restores full-screen immersion
    canvas.addEventListener('click', () => {
      const isFs = document.body.classList.contains('visualizer-only') || !!document.fullscreenElement;
      toggleVisualizerOnly(!isFs);
    });

    let shockwaveRadius = 0.0;
    let shockwaveIntensity = 0.0;
    let waterPhase = 0.0;
    let beatRipplePhase = 0.0;
    let smoothedSoundLevel = 0.12;
    let lastRenderTime = performance.now();
    let frameCount = 0;
    let lastFpsTime = performance.now();
    const clock = new THREE.Clock();
    const currentPrimaryColor = new THREE.Color(0x00F0FF);
    const targetPrimaryColor = new THREE.Color(0x00F0FF);
    const currentSecondaryColor = new THREE.Color(0x6366F1);
    const targetSecondaryColor = new THREE.Color(0x6366F1);
    const currentTertiaryColor = new THREE.Color(0xF43F5E);
    const targetTertiaryColor = new THREE.Color(0xF43F5E);

    function render3D() {
      if (document.hidden) {
        requestAnimationFrame(render3D);
        return;
      }

      const now = performance.now();
      const dt = Math.min((now - lastRenderTime) / 1000, 0.05);
      lastRenderTime = now;

      frameCount++;
      if (now - lastFpsTime >= 1000) {
        document.getElementById('fpsVal').innerText = frameCount;
        frameCount = 0;
        lastFpsTime = now;
      }

      const elapsed = clock.getElapsedTime();

      // 1. Smoothly track Sound Level (RMS dB above gate + overall_energy) -> drives fluid wave movement speed
      const gateFloor = syncSettings.noise_gate_db || -45.0;
      const dbAboveGate = (isSyncing && telemetry.gate_open)
        ? Math.max(0, Math.min(1, (telemetry.current_db - gateFloor) / 32.0))
        : 0.0;
      const targetSoundLevel = isSyncing
        ? Math.max(0.08, Math.min(1.0, dbAboveGate * 0.60 + (telemetry.overall_energy || 0) * 0.40))
        : 0.12;
      smoothedSoundLevel += (targetSoundLevel - smoothedSoundLevel) * (1.0 - Math.exp(-9.0 * dt));

      // Integrate waterPhase incrementally from Sound Level (never teleports when parameters change!)
      waterPhase += dt * (0.48 + smoothedSoundLevel * 2.35) * (0.65 + flowVelSpring.value * 0.35);

      // 2. Beat-Driven "Water on a Woofer" Excursion (peaks & troughs punch on kicks, bass & snares)
      const beatTransient = isSyncing
        ? Math.min(1.35, (telemetry.bass_intensity || 0) * 0.85 + (telemetry.snare_intensity || 0) * 0.55)
        : 0.08;
      wooferBeatSpring.target = beatTransient;
      instSpring.target = isSyncing ? telemetry.instrument_intensity : 0.12;
      vocalSpring.target = isSyncing ? telemetry.vocal_intensity : 0.08;

      kickSpring.step(dt);
      wooferBeatSpring.step(dt);
      instSpring.step(dt);
      vocalSpring.step(dt);
      cameraFovSpring.step(dt);
      meshFreqSpring.step(dt);
      waveGainSpring.step(dt);
      flowVelSpring.step(dt);
      masterLumSpring.step(dt);
      stemBiasSpring.step(dt);

      // Advance radial woofer ripple phase on beats
      beatRipplePhase += dt * (1.10 + Math.max(0, wooferBeatSpring.value) * 3.8 + kickSpring.value * 1.8);

      const stops = getActivePaletteStops();
      if (isSyncing || telemetry.imax_cli_active) {
        const [r, g, b] = telemetry.active_rgb;
        targetPrimaryColor.setRGB(r / 255, g / 255, b / 255);
        targetSecondaryColor.copy(samplePaletteStop(stops, 1));
        targetTertiaryColor.copy(samplePaletteStop(stops, 2));
      } else {
        const cyclePos = (elapsed * 0.12) % stops.length;
        const idx0 = Math.floor(cyclePos);
        const idx1 = (idx0 + 1) % stops.length;
        const frac = cyclePos - idx0;
        const col0 = samplePaletteStop(stops, idx0);
        const col1 = samplePaletteStop(stops, idx1);
        targetPrimaryColor.copy(col0).lerp(col1, frac);
        targetSecondaryColor.copy(samplePaletteStop(stops, idx0 + 1));
        targetTertiaryColor.copy(samplePaletteStop(stops, idx0 + 2));
      }

      const lerpFactor = 1.0 - Math.exp(-colorLerpRate * dt);
      currentPrimaryColor.lerp(targetPrimaryColor, lerpFactor);
      currentSecondaryColor.lerp(targetSecondaryColor, lerpFactor);
      currentTertiaryColor.lerp(targetTertiaryColor, lerpFactor);

      if (shockwaveRadius > 0.0) {
        shockwaveRadius += 26.0 * dt;
        shockwaveIntensity *= Math.pow(0.06, dt);
        if (shockwaveIntensity < 0.04) shockwaveRadius = 0.0;
      }

      if (Math.abs(camera.fov - cameraFovSpring.value) > 0.01) {
        camera.fov = cameraFovSpring.value;
        camera.updateProjectionMatrix();
      }

      // Update GPU Uniforms only (0 CPU vertex loops!)
      terrainUniforms.uWaterPhase.value = waterPhase;
      terrainUniforms.uBeatRipplePhase.value = beatRipplePhase;
      terrainUniforms.uSoundLevel.value = smoothedSoundLevel;
      terrainUniforms.uWooferExcursion.value = Math.max(0, wooferBeatSpring.value);
      terrainUniforms.uInstrument.value = instSpring.value;
      terrainUniforms.uVocal.value = vocalSpring.value;
      terrainUniforms.uKickImpulse.value = kickSpring.value;
      terrainUniforms.uShockRadius.value = shockwaveRadius;
      terrainUniforms.uShockIntensity.value = shockwaveIntensity;
      terrainUniforms.uMeshFrequency.value = meshFreqSpring.value;
      terrainUniforms.uWaveGain.value = waveGainSpring.value;
      terrainUniforms.uMasterLuminance.value = masterLumSpring.value;
      terrainUniforms.uStemGeometryBias.value = stemBiasSpring.value;
      terrainUniforms.uColorPrimary.value.copy(currentPrimaryColor);
      terrainUniforms.uColorSecondary.value.copy(currentSecondaryColor);
      terrainUniforms.uColorTertiary.value.copy(currentTertiaryColor);
      terrainUniforms.uAmbientBoost.value = (syncSettings.ambience_mode === 'LightMode') ? 1.0 : 0.0;

      particleUniforms.uTime.value = elapsed;
      particleUniforms.uColorPrimary.value.copy(currentPrimaryColor);
      particleUniforms.uColorSecondary.value.copy(currentSecondaryColor);
      particleUniforms.uEnergy.value = smoothedSoundLevel;
      particleUniforms.uMasterLuminance.value = masterLumSpring.value;

      renderer.render(scene, camera);
      requestAnimationFrame(render3D);
    }
    requestAnimationFrame(render3D);

    // =========================================================================
    // INTERACTIVE 360° CONIC + RADIAL HSV/WHITE COLOR WHEEL STUDIO
    // =========================================================================
    let wheelTargetContext = null; // { type: 'bulb', id: '...' } | { type: 'broadcast' } | { type: 'palette', index: N }
    let wheelHue = 35;
    let wheelSat = 0.95;
    let wheelVal = 1.0;
    let isDraggingWheel = false;

    function initColorWheelCanvas() {
      const c = document.getElementById('colorWheelCanvas');
      const ctx = c.getContext('2d');
      const w = c.width, h = c.height;
      const cx = w / 2, cy = h / 2, radius = w / 2;
      const img = ctx.createImageData(w, h);
      const data = img.data;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy);
