/**
 * ============================================================================
 * IOT-Bulb Sync — Obsidian & Amber Studio Console UI System
 * Tactile Luxury Hardware Design & Interaction Architecture
 *
 * Components:
 * 1. StudioConsole: Obsidian & Amber master console shell with telemetry & badges
 * 2. RotaryEncoder: Tactile circular dials with kinetic dragging, ticks, and arcs
 * 3. LiquidModeController: Smooth morphing between Beat Sync & IMAX Cinema decks
 * 4. PrecisionHardwareFader: Analog mixing console faders with LED peak VU meters
 * 5. ColorWheelSystem: 360° Chromatic ring with pure white core, loupe & swatch deck
 * ============================================================================
 */

// Color conversion math utilities
const ColorMath = {
  hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h >= 0 && h < 60) { r = c; g = x; b = 0; }
    else if (h >= 60 && h < 120) { r = x; g = c; b = 0; }
    else if (h >= 120 && h < 180) { r = 0; g = c; b = x; }
    else if (h >= 180 && h < 240) { r = 0; g = x; b = c; }
    else if (h >= 240 && h < 300) { r = x; g = 0; b = c; }
    else if (h >= 300 && h < 360) { r = c; g = 0; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  },

  rgbToHex(r, g, b) {
    const toHex = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  },

  hsvToHex(h, s, v) {
    const { r, g, b } = this.hsvToRgb(h, s, v);
    return this.rgbToHex(r, g, b);
  },

  hexToRgb(hex) {
    hex = hex.replace(/^#/, '');
    if (hex.length === 3) {
      hex = hex.split('').map(c => c + c).join('');
    }
    const num = parseInt(hex, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  },

  hexToHsv(hex) {
    const { r, g, b } = this.hexToRgb(hex);
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const delta = max - min;
    let h = 0, s = max === 0 ? 0 : delta / max, v = max;

    if (delta !== 0) {
      if (max === rn) {
        h = ((gn - bn) / delta) % 6;
      } else if (max === gn) {
        h = (bn - rn) / delta + 2;
      } else {
        h = (rn - gn) / delta + 4;
      }
      h = Math.round(h * 60);
      if (h < 0) h += 360;
    }
    return { h, s, v };
  }
};

/**
 * ============================================================================
 * 2. TACTILE ROTARY ENCODER
 * Interactive circular dial with knurled cap, angle ticks, glowing SVG arc,
 * kinetic vertical/rotational mouse dragging, and numerical readout.
 * ============================================================================
 */
class RotaryEncoder {
  constructor(options = {}) {
    this.id = options.id || 'rotary-' + Math.random().toString(36).substr(2, 9);
    this.label = options.label || 'Encoder';
    this.min = options.min !== undefined ? options.min : 0;
    this.max = options.max !== undefined ? options.max : 100;
    this.step = options.step !== undefined ? options.step : 1;
    this.value = options.value !== undefined ? options.value : (this.min + this.max) / 2;
    this.defaultValue = options.defaultValue !== undefined ? options.defaultValue : this.value;
    this.unit = options.unit || '';
    this.tooltip = options.tooltip || '';
    this.formatFn = options.formatFn || ((v) => `${v.toFixed(0)}${this.unit}`);
    this.onChange = options.onChange || null;
    this.onInput = options.onInput || null;

    // Angle configuration: 270 degree sweep (-135deg to +135deg)
    this.sweepDeg = 270;
    this.startAngle = -135;
    this.radius = 68;
    this.circumference = 2 * Math.PI * this.radius * (this.sweepDeg / 360);

    // State
    this.isDragging = false;
    this.startY = 0;
    this.startVal = this.value;

    this.element = this.createElement();
    this.bindEvents();
    this.updateVisuals();
  }

  createElement() {
    const wrap = document.createElement('div');
    wrap.className = 'rotary-encoder-module';
    wrap.id = this.id;

    // Generate radial degree ticks (25 ticks along 270 degree arc)
    const tickCount = 25;
    let ticksSvg = '';
    const cx = 80, cy = 80, rTickOuter = 76, rTickInner = 71, rTickMajorInner = 67;

    for (let i = 0; i <= tickCount; i++) {
      const frac = i / tickCount;
      const angleDeg = this.startAngle + frac * this.sweepDeg;
      const angleRad = (angleDeg - 90) * (Math.PI / 180);
      const isMajor = (i % 6 === 0);
      const inner = isMajor ? rTickMajorInner : rTickInner;

      const x1 = (cx + inner * Math.cos(angleRad)).toFixed(1);
      const y1 = (cy + inner * Math.sin(angleRad)).toFixed(1);
      const x2 = (cx + rTickOuter * Math.cos(angleRad)).toFixed(1);
      const y2 = (cy + rTickOuter * Math.sin(angleRad)).toFixed(1);

      ticksSvg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="rotary-svg-tick ${isMajor ? 'major' : ''}" data-tick-idx="${i}" />`;
    }

    // Arc path calculation
    const startRad = (this.startAngle - 90) * (Math.PI / 180);
    const endRad = (this.startAngle + this.sweepDeg - 90) * (Math.PI / 180);
    const startX = cx + this.radius * Math.cos(startRad);
    const startY = cy + this.radius * Math.sin(startRad);
    const endX = cx + this.radius * Math.cos(endRad);
    const endY = cy + this.radius * Math.sin(endRad);
    const dTrack = `M ${startX.toFixed(1)} ${startY.toFixed(1)} A ${this.radius} ${this.radius} 0 1 1 ${endX.toFixed(1)} ${endY.toFixed(1)}`;

    wrap.innerHTML = `
      <div class="rotary-header">
        <div class="rotary-label-group">
          <span class="rotary-title">${this.label}</span>
          ${this.tooltip ? `
            <span class="studio-info-tip" aria-label="Info">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
              <span class="studio-info-popup">${this.tooltip}</span>
            </span>
          ` : ''}
        </div>
        <span class="rotary-readout-pill" id="${this.id}-readout">${this.formatFn(this.value)}</span>
      </div>

      <div class="rotary-dial-stage" id="${this.id}-stage" tabindex="0" role="slider" aria-valuenow="${this.value}" aria-valuemin="${this.min}" aria-valuemax="${this.max}" aria-label="${this.label}">
        <svg class="rotary-svg-canvas" viewBox="0 0 160 160">
          <path d="${dTrack}" class="rotary-svg-track" />
          <path d="${dTrack}" class="rotary-svg-arc" id="${this.id}-arc" stroke-dasharray="${this.circumference.toFixed(1)} ${this.circumference.toFixed(1)}" stroke-dashoffset="${this.circumference.toFixed(1)}" />
          ${ticksSvg}
        </svg>

        <div class="rotary-knob-cap" id="${this.id}-knob">
          <div class="rotary-knob-inner">
            <div class="rotary-indicator-pip"></div>
          </div>
        </div>
      </div>

      <div class="rotary-footer">
        <span class="rotary-subtext">Drag vertical / scroll</span>
        <button type="button" class="rotary-reset-btn" id="${this.id}-reset" title="Double click or click to reset">Reset</button>
      </div>
    `;

    return wrap;
  }

  bindEvents() {
    const stage = this.element.querySelector(`#${this.id}-stage`);
    const resetBtn = this.element.querySelector(`#${this.id}-reset`);

    if (stage) {
      // Mouse / Touch kinetic drag
      stage.addEventListener('pointerdown', (e) => {
        this.isDragging = true;
        this.startY = e.clientY;
        this.startVal = this.value;
        if (stage.setPointerCapture && e.pointerId !== undefined) {
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        }
        if (stage.focus) stage.focus();
        e.preventDefault();
      });

      stage.addEventListener('pointermove', (e) => {
        if (!this.isDragging) return;
        const dy = this.startY - e.clientY; // upward drag increases
        const range = this.max - this.min;
        const speed = range / 200; // 200px drag for full sweep
        let newVal = this.startVal + dy * speed;
        newVal = Math.max(this.min, Math.min(this.max, newVal));

        if (this.step > 0) {
          newVal = Math.round(newVal / this.step) * this.step;
        }

        if (newVal !== this.value) {
          this.value = newVal;
          this.updateVisuals();
          if (this.onInput) this.onInput(this.value);
        }
      });

      const finishDrag = () => {
        if (this.isDragging) {
          this.isDragging = false;
          if (this.onChange) this.onChange(this.value);
        }
      };

      stage.addEventListener('pointerup', finishDrag);
      stage.addEventListener('pointercancel', finishDrag);

      // Mouse wheel support (fine-tune)
      stage.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = (e.deltaY < 0 ? 1 : -1) * (this.step || (this.max - this.min) / 50);
        let newVal = Math.max(this.min, Math.min(this.max, this.value + delta));
        if (this.step > 0) {
          newVal = Math.round(newVal / this.step) * this.step;
        }
        if (newVal !== this.value) {
          this.value = newVal;
          this.updateVisuals();
          if (this.onInput) this.onInput(this.value);
          if (this.onChange) this.onChange(this.value);
        }
      }, { passive: false });

      // Keyboard navigation
      stage.addEventListener('keydown', (e) => {
        let delta = 0;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = this.step || 1;
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -(this.step || 1);
        else if (e.key === 'PageUp') delta = (this.step || 1) * 5;
        else if (e.key === 'PageDown') delta = -(this.step || 1) * 5;
        else if (e.key === 'Home') this.setValue(this.min);
        else if (e.key === 'End') this.setValue(this.max);

        if (delta !== 0) {
          e.preventDefault();
          this.setValue(this.value + delta);
        }
      });

      stage.addEventListener('dblclick', () => this.setValue(this.defaultValue));
    }

    // Reset button
    if (resetBtn) {
      resetBtn.addEventListener('click', () => this.setValue(this.defaultValue));
    }
  }

  updateVisuals() {
    const norm = Math.max(0, Math.min(1, (this.value - this.min) / (this.max - this.min)));
    const angle = this.startAngle + norm * this.sweepDeg;

    // Rotate knob cap
    const knob = this.element.querySelector(`#${this.id}-knob`);
    if (knob) {
      knob.style.transform = `rotate(${angle}deg)`;
    }

    // Update illuminated SVG arc
    const arc = this.element.querySelector(`#${this.id}-arc`);
    if (arc) {
      const offset = this.circumference * (1 - norm);
      arc.style.strokeDashoffset = offset.toFixed(1);
    }

    // Update active ticks along the circumference
    const tickLines = this.element.querySelectorAll('.rotary-svg-tick');
    const activeIndex = Math.round(norm * (tickLines.length - 1));
    tickLines.forEach((tick, i) => {
      tick.classList.toggle('active-tick', i <= activeIndex);
    });

    // Update readout
    const readout = this.element.querySelector(`#${this.id}-readout`);
    if (readout) {
      readout.textContent = this.formatFn(this.value);
    }

    const stage = this.element.querySelector(`#${this.id}-stage`);
    if (stage) {
      stage.setAttribute('aria-valuenow', this.value);
    }
  }

  setValue(val, triggerCallback = true) {
    let newVal = Math.max(this.min, Math.min(this.max, val));
    if (this.step > 0) {
      newVal = Math.round(newVal / this.step) * this.step;
    }
    this.value = newVal;
    this.updateVisuals();
    if (triggerCallback) {
      if (this.onInput) this.onInput(this.value);
      if (this.onChange) this.onChange(this.value);
    }
  }

  getValue() {
    return this.value;
  }
}

/**
 * ============================================================================
 * 3. LIQUID 2-STAGE MODE CONTROLLER
 * Smooth morphing between 'Beat Sync' and 'IMAX Cinema' decks without jumpy
 * reflows, with sliding magnetic spring indicator pill.
 * ============================================================================
 */
class LiquidModeController {
  constructor(options = {}) {
    this.currentMode = options.initialMode || 'BeatSync';
    this.onModeChange = options.onModeChange || null;
    this.deckBeatSyncEl = options.deckBeatSyncEl || null;
    this.deckImaxEl = options.deckImaxEl || null;

    this.element = this.createElement();
    this.bindEvents();
  }

  createElement() {
    const wrap = document.createElement('div');
    wrap.className = 'liquid-mode-controller-wrap';
    wrap.innerHTML = `
      <div class="liquid-segmented-track" id="liquidModeTrack" data-mode="${this.currentMode}">
        <div class="liquid-magnetic-pill"></div>
        <button type="button" class="mode-stage-btn ${this.currentMode === 'BeatSync' ? 'active' : ''}" data-mode="BeatSync">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
          <span>🎵 Beat Sync Deck</span>
          <span class="mode-badge">2D HPSS</span>
        </button>
        <button type="button" class="mode-stage-btn ${this.currentMode === 'Imax' ? 'active' : ''}" data-mode="Imax">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
          <span>🎬 IMAX Cinema Deck</span>
          <span class="mode-badge">70MM LASER</span>
        </button>
      </div>
    `;
    return wrap;
  }

  bindEvents() {
    const track = this.element.querySelector('#liquidModeTrack');
    if (!track) return;
    const buttons = track.querySelectorAll('.mode-stage-btn');

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        this.setMode(mode);
      });
    });
  }

  setMode(mode) {
    if (this.currentMode === mode) return;
    this.currentMode = mode;

    const track = this.element.querySelector('#liquidModeTrack');
    if (track) {
      track.setAttribute('data-mode', mode);
      const buttons = track.querySelectorAll('.mode-stage-btn');
      buttons.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
      });
    }

    // Morph decks smoothly if registered
    if (this.deckBeatSyncEl && this.deckImaxEl) {
      if (mode === 'BeatSync') {
        this.deckImaxEl.classList.remove('active-pane');
        this.deckImaxEl.classList.add('hidden-pane');

        setTimeout(() => {
          this.deckBeatSyncEl.classList.remove('hidden-pane');
          this.deckBeatSyncEl.classList.add('active-pane');
        }, 120);
      } else {
        this.deckBeatSyncEl.classList.remove('active-pane');
        this.deckBeatSyncEl.classList.add('hidden-pane');

        setTimeout(() => {
          this.deckImaxEl.classList.remove('hidden-pane');
          this.deckImaxEl.classList.add('active-pane');
        }, 120);
      }
    }

    if (this.onModeChange) {
      this.onModeChange(mode);
    }
  }

  getMode() {
    return this.currentMode;
  }
}

/**
 * ============================================================================
 * 4. PRECISION HARDWARE FADER & PEAK VU METER
 * Analog Neve-style studio faders with knurled cap, milled guide slots,
 * center illuminated slit, quick snap chips, and live LED peak meter ladder.
 * ============================================================================
 */
class PrecisionHardwareFader {
  constructor(options = {}) {
    this.id = options.id || 'fader-' + Math.random().toString(36).substr(2, 9);
    this.label = options.label || 'Master Fader';
    this.min = options.min !== undefined ? options.min : 0;
    this.max = options.max !== undefined ? options.max : 100;
    this.step = options.step !== undefined ? options.step : 1;
    this.value = options.value !== undefined ? options.value : 100;
    this.unit = options.unit || '%';
    this.tooltip = options.tooltip || '';
    this.presets = options.presets || [25, 50, 75, 100];
    this.formatFn = options.formatFn || ((v) => `${Math.round(v)}${this.unit}`);
    this.onChange = options.onChange || null;
    this.onInput = options.onInput || null;

    this.element = this.createElement();
    this.bindEvents();
    this.updateVisuals();
  }

  createElement() {
    const wrap = document.createElement('div');
    wrap.className = 'fader-rack-channel';
    wrap.id = this.id;

    // 10 calibration tick marks
    let ticksHtml = '';
    for (let i = 0; i <= 10; i++) {
      ticksHtml += `<div class="fader-tick ${i % 5 === 0 ? 'major' : ''}"></div>`;
    }

    // VU meter segments (10 segments: 6 green, 2 amber, 2 red)
    let vuHtml = '';
    for (let i = 0; i < 10; i++) {
      let colorClass = 'green';
      if (i >= 6 && i < 8) colorClass = 'amber';
      else if (i >= 8) colorClass = 'red';
      vuHtml += `<div class="vu-segment ${colorClass}" data-vu-idx="${i}"></div>`;
    }

    // Preset buttons
    let presetsHtml = this.presets.map((p) =>
      `<button type="button" class="fader-snap-chip" data-snap="${p}">${p}${this.unit}</button>`
    ).join('');

    wrap.innerHTML = `
      <div class="fader-channel-header">
        <div class="fader-channel-title">
          <span>${this.label}</span>
          ${this.tooltip ? `
            <span class="studio-info-tip">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
              <span class="studio-info-popup">${this.tooltip}</span>
            </span>
          ` : ''}
        </div>
        <span class="fader-channel-readout" id="${this.id}-readout">${this.formatFn(this.value)}</span>
      </div>

      <div class="fader-channel-body">
        <div class="fader-slot-assembly" id="${this.id}-assembly">
          <div class="fader-track-milled">
            <div class="fader-tick-marks">${ticksHtml}</div>
            <div class="fader-active-fill" id="${this.id}-fill"></div>
            <div class="fader-knob-handle" id="${this.id}-handle">
              <div class="fader-knob-slit"></div>
            </div>
            <input type="range" class="fader-accessible-range" id="${this.id}-range" min="${this.min}" max="${this.max}" step="${this.step}" value="${this.value}" aria-label="${this.label}">
          </div>
        </div>

        <div class="fader-vu-meter-ladder" id="${this.id}-vu" title="Stereo Audio Peak Level">
          ${vuHtml}
        </div>
      </div>

      <div class="fader-preset-row">
        <span style="font-size:10px; color:var(--text-dim); margin-right:4px;">Snap:</span>
        ${presetsHtml}
      </div>
    `;

    return wrap;
  }

  bindEvents() {
    const range = this.element.querySelector(`#${this.id}-range`);
    const chips = this.element.querySelectorAll('.fader-snap-chip');

    if (range) {
      range.addEventListener('input', (e) => {
        this.value = parseFloat(e.target.value);
        this.updateVisuals();
        if (this.onInput) this.onInput(this.value);
      });

      range.addEventListener('change', (e) => {
        this.value = parseFloat(e.target.value);
        this.updateVisuals();
        if (this.onChange) this.onChange(this.value);
      });
    }

    if (chips) {
      chips.forEach((chip) => {
        chip.addEventListener('click', () => {
          const snap = parseFloat(chip.dataset.snap);
          this.setValue(snap);
        });
      });
    }
  }

  updateVisuals() {
    const norm = Math.max(0, Math.min(1, (this.value - this.min) / (this.max - this.min)));
    const pct = `${(norm * 100).toFixed(1)}%`;

    const assembly = this.element.querySelector(`#${this.id}-assembly`);
    if (assembly) {
      assembly.style.setProperty('--fader-pct', pct);
    }

    const readout = this.element.querySelector(`#${this.id}-readout`);
    if (readout) {
      readout.textContent = this.formatFn(this.value);
    }

    const range = this.element.querySelector(`#${this.id}-range`);
    if (range && parseFloat(range.value) !== this.value) {
      range.value = this.value;
    }
  }

  setValue(val, triggerCallback = true) {
    this.value = Math.max(this.min, Math.min(this.max, val));
    this.updateVisuals();
    if (triggerCallback) {
      if (this.onInput) this.onInput(this.value);
      if (this.onChange) this.onChange(this.value);
    }
  }

  getValue() {
    return this.value;
  }

  /**
   * Set live VU meter audio peak level (0.0 to 1.0 or in dBFS -60 to 0)
   */
  setMeterLevel(norm0to1) {
    const vu = this.element.querySelector(`#${this.id}-vu`);
    if (!vu) return;
    const segments = vu.querySelectorAll('.vu-segment');
    const activeCount = Math.round(norm0to1 * segments.length);
    segments.forEach((seg, i) => {
      seg.classList.toggle('active', i < activeCount);
    });
  }
}

/**
 * ============================================================================
 * 5. INTERACTIVE 360° COLOR WHEEL & SWATCH DECK
 * High-performance 2D canvas color wheel with pure white core, magnified
 * optical reticle loupe, precision Value slider, and custom swatch manager.
 * ============================================================================
 */
class ColorWheelSystem {
  constructor(options = {}) {
    this.container = options.container || null;
    this.initialHue = options.h !== undefined ? options.h : 38; // Warm Amber
    this.initialSat = options.s !== undefined ? options.s : 0.94;
    this.initialVal = options.v !== undefined ? options.v : 0.96;

    this.h = this.initialHue;
    this.s = this.initialSat;
    this.v = this.initialVal;

    this.onColorChange = options.onColorChange || null;
    this.onPaletteChange = options.onPaletteChange || null;

    // Palette management
    this.customPalette = options.customPalette || [
      { h: 38, s: 0.94, v: 0.96 }, // Amber #F59E0B
      { h: 184, s: 1.00, v: 1.00 }, // Laser Cyan #00F0FF
      { h: 263, s: 0.70, v: 0.96 }, // Harmonic Violet #8B5CF6
      { h: 345, s: 0.85, v: 0.95 }, // Coral Crimson #F43F5E
      { h: 158, s: 0.80, v: 0.85 }  // Emerald #10B981
    ];
    this.activeSwatchIndex = 0;

    this.canvasRadius = 114;
    this.canvasCenter = 120;
    this.isDraggingLoupe = false;

    this.element = this.createElement();
    this.bindEvents();
    this.renderWheelCanvas();
    this.updateLoupePosition();
    this.renderSwatchDeck();
  }

  createElement() {
    const wrap = document.createElement('div');
    wrap.className = 'color-system-container';
    wrap.innerHTML = `
      <div class="color-wheel-module">
        <div class="wheel-header-row">
          <div class="wheel-title-group">
            <span class="wheel-title">Precision 360° Color &amp; White Wheel</span>
            <span class="wheel-subtitle">Outer Rim: 360° Pure Hue • Center: Pure 100% White</span>
          </div>
          <button type="button" class="studio-btn studio-btn-primary" id="wheelPureWhiteBtn">Pure White Core</button>
        </div>

        <div class="wheel-stage-wrap" id="wheelStageWrap">
          <div class="wheel-bezel-frame"></div>
          <canvas class="wheel-canvas" id="wheelCanvas" width="240" height="240"></canvas>
          <button type="button" class="wheel-center-core-btn" id="wheelCenterPip" title="Click for Pure Crisp White"></button>
          <div class="wheel-magnified-loupe" id="wheelLoupe">
            <div class="wheel-loupe-cross-h"></div>
            <div class="wheel-loupe-cross-v"></div>
          </div>
        </div>

        <div class="wheel-value-rack">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:11px; font-weight:600; color:var(--text-muted);">Luminance / Value:</span>
            <span id="wheelValReadout" style="font-family:var(--font-mono); font-size:11px; font-weight:700; color:var(--accent-amber);">${Math.round(this.v * 100)}%</span>
          </div>
          <input type="range" class="fader-accessible-range" id="wheelValSlider" min="5" max="100" value="${Math.round(this.v * 100)}" style="position:relative; opacity:1; width:100%; height:8px; accent-color:var(--accent-amber);">
        </div>

        <div style="display:flex; align-items:center; justify-content:space-between; width:100%; max-width:280px; margin-top:14px; padding-top:12px; border-top:1px solid var(--border-subtle);">
          <div style="display:flex; align-items:center; gap:8px;">
            <div id="wheelCurrentPip" style="width:24px; height:24px; border-radius:6px; border:1px solid var(--border-strong); background:${ColorMath.hsvToHex(this.h, this.s, this.v)}; box-shadow:0 2px 6px rgba(0,0,0,0.5);"></div>
            <span id="wheelHexReadout" style="font-family:var(--font-mono); font-size:13px; font-weight:700; color:var(--text-pure);">${ColorMath.hsvToHex(this.h, this.s, this.v)}</span>
          </div>
          <button type="button" class="studio-btn" id="addCurrentToDeckBtn">+ Add to Deck</button>
        </div>
      </div>

      <div class="swatch-deck-module">
        <div class="swatch-deck-header">
          <span class="swatch-deck-title">Studio Swatch Palette Deck</span>
          <select class="swatch-palette-selector" id="deckPalettePresetSelect">
            <option value="Custom">Custom User Palette</option>
            <option value="Cyberpunk">Cyberpunk Neon</option>
            <option value="Synthwave">Synthwave Sunset</option>
            <option value="BladeRunner">Blade Runner Amber</option>
            <option value="ImaxLaser">IMAX 70mm Laser</option>
          </select>
        </div>
        <div class="swatch-deck-strip" id="swatchDeckStrip"></div>
      </div>
    `;

    return wrap;
  }

  bindEvents() {
    const canvas = this.element.querySelector('#wheelCanvas');
    const stage = this.element.querySelector('#wheelStageWrap');
    const valSlider = this.element.querySelector('#wheelValSlider');
    const pureWhiteBtn = this.element.querySelector('#wheelPureWhiteBtn');
    const centerPip = this.element.querySelector('#wheelCenterPip');
    const addBtn = this.element.querySelector('#addCurrentToDeckBtn');
    const presetSelect = this.element.querySelector('#deckPalettePresetSelect');

    const handlePointerColor = (e) => {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
      const x = (e.clientX !== undefined ? e.clientX : 0) - rect.left;
      const y = (e.clientY !== undefined ? e.clientY : 0) - rect.top;
      const dx = x - this.canvasCenter;
      const dy = y - this.canvasCenter;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Hue: angle in degrees 0..360
      let angle = Math.atan2(dy, dx) * (180 / Math.PI);
      if (angle < 0) angle += 360;

      this.h = Math.round(angle);
      this.s = Math.max(0, Math.min(1, dist / this.canvasRadius));

      this.updateLoupePosition();
      this.notifyColorChange();
    };

    if (stage) {
      stage.addEventListener('pointerdown', (e) => {
        this.isDraggingLoupe = true;
        if (stage.setPointerCapture && e.pointerId !== undefined) {
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        }
        handlePointerColor(e);
        if (e.preventDefault) e.preventDefault();
      });

      stage.addEventListener('pointermove', (e) => {
        if (this.isDraggingLoupe) {
          handlePointerColor(e);
        }
      });

      const stopDrag = () => {
        this.isDraggingLoupe = false;
      };
      stage.addEventListener('pointerup', stopDrag);
      stage.addEventListener('pointercancel', stopDrag);
    }

    // Value slider
    if (valSlider) {
      valSlider.addEventListener('input', (e) => {
        this.v = parseFloat(e.target.value) / 100;
        const valReadout = this.element.querySelector('#wheelValReadout');
        if (valReadout) valReadout.textContent = `${Math.round(this.v * 100)}%`;
        this.renderWheelCanvas();
        this.updateLoupePosition();
        this.notifyColorChange();
      });
    }

    // Pure white buttons
    const setWhite = () => {
      this.s = 0;
      this.v = 1.0;
      if (valSlider) valSlider.value = 100;
      const valReadout = this.element.querySelector('#wheelValReadout');
      if (valReadout) valReadout.textContent = '100%';
      this.renderWheelCanvas();
      this.updateLoupePosition();
      this.notifyColorChange();
    };

    if (pureWhiteBtn) pureWhiteBtn.addEventListener('click', setWhite);
    if (centerPip) centerPip.addEventListener('click', setWhite);

    // Add current color to deck
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        this.customPalette.push({ h: this.h, s: this.s, v: this.v });
        this.activeSwatchIndex = this.customPalette.length - 1;
        this.renderSwatchDeck();
        if (this.onPaletteChange) this.onPaletteChange(this.customPalette);
      });
    }

    // Preset palette switcher
    if (presetSelect) {
      presetSelect.addEventListener('change', (e) => {
        const preset = e.target.value;
        if (preset === 'Cyberpunk') {
          this.customPalette = [
            { h: 184, s: 1.0, v: 1.0 }, // Cyan
            { h: 310, s: 0.95, v: 1.0 }, // Magenta
            { h: 270, s: 0.8, v: 0.9 }
          ];
        } else if (preset === 'Synthwave') {
          this.customPalette = [
            { h: 35, s: 0.95, v: 1.0 },  // Amber Sunset
            { h: 280, s: 0.85, v: 0.95 }, // Purple
            { h: 345, s: 0.9, v: 0.9 }
          ];
        } else if (preset === 'BladeRunner') {
          this.customPalette = [
            { h: 28, s: 1.0, v: 0.9 },
            { h: 42, s: 0.9, v: 0.95 },
            { h: 15, s: 0.95, v: 0.85 }
          ];
        } else if (preset === 'ImaxLaser') {
          this.customPalette = [
            { h: 195, s: 1.0, v: 1.0 },
            { h: 215, s: 0.9, v: 0.95 },
            { h: 175, s: 0.85, v: 1.0 }
          ];
        }
        this.activeSwatchIndex = 0;
        this.renderSwatchDeck();
        if (this.customPalette.length > 0) {
          this.setColorHsv(this.customPalette[0].h, this.customPalette[0].s, this.customPalette[0].v);
        }
      });
    }
  }

  renderWheelCanvas() {
    const canvas = this.element.querySelector('#wheelCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const imgData = ctx.createImageData(width, height);
    const data = imgData.data;

    const cx = this.canvasCenter;
    const cy = this.canvasCenter;
    const rMax = this.canvasRadius;
    const val = this.v;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * width + x) * 4;

        if (dist <= rMax) {
          let angle = Math.atan2(dy, dx) * (180 / Math.PI);
          if (angle < 0) angle += 360;

          const sat = dist / rMax;
          const { r, g, b } = ColorMath.hsvToRgb(angle, sat, val);

          // Smooth edge antialiasing
          let alpha = 255;
          if (dist > rMax - 1) {
            alpha = Math.round(255 * (rMax - dist));
          }

          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = alpha;
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  updateLoupePosition() {
    const loupe = this.element.querySelector('#wheelLoupe');
    if (!loupe) return;

    const angleRad = this.h * (Math.PI / 180);
    const dist = this.s * this.canvasRadius;
    const x = this.canvasCenter + dist * Math.cos(angleRad);
    const y = this.canvasCenter + dist * Math.sin(angleRad);

    loupe.style.left = `${x}px`;
    loupe.style.top = `${y}px`;

    const hex = ColorMath.hsvToHex(this.h, this.s, this.v);
    loupe.style.setProperty('--reticle-color', hex);

    const pip = this.element.querySelector('#wheelCurrentPip');
    const readout = this.element.querySelector('#wheelHexReadout');
    if (pip) pip.style.background = hex;
    if (readout) readout.textContent = hex;
  }

  notifyColorChange() {
    const hex = ColorMath.hsvToHex(this.h, this.s, this.v);
    const rgb = ColorMath.hsvToRgb(this.h, this.s, this.v);

    if (this.activeSwatchIndex >= 0 && this.activeSwatchIndex < this.customPalette.length) {
      this.customPalette[this.activeSwatchIndex] = { h: this.h, s: this.s, v: this.v };
      this.renderSwatchDeck();
    }

    if (this.onColorChange) {
      this.onColorChange({
        hex,
        rgb,
        hsv: { h: this.h, s: this.s, v: this.v }
      });
    }
  }

  setColorHsv(h, s, v) {
    this.h = h;
    this.s = s;
    this.v = v;
    const valSlider = this.element.querySelector('#wheelValSlider');
    if (valSlider) {
      valSlider.value = Math.round(this.v * 100);
      this.element.querySelector('#wheelValReadout').textContent = `${Math.round(this.v * 100)}%`;
    }
    this.renderWheelCanvas();
    this.updateLoupePosition();
    this.notifyColorChange();
  }

  renderSwatchDeck() {
    const strip = this.element.querySelector('#swatchDeckStrip');
    if (!strip) return;

    strip.innerHTML = this.customPalette.map((color, idx) => {
      const hex = ColorMath.hsvToHex(color.h, color.s, color.v);
      const isActive = idx === this.activeSwatchIndex;
      return `
        <div class="swatch-chip ${isActive ? 'active-swatch' : ''}" data-swatch-idx="${idx}">
          <div class="swatch-chip-pip" style="background:${hex};"></div>
          <span class="swatch-chip-hex">${hex}</span>
          ${this.customPalette.length > 1 ? `<button type="button" class="swatch-chip-del" data-del-idx="${idx}">&times;</button>` : ''}
        </div>
      `;
    }).join('');

    // Bind swatch clicks & deletes
    strip.querySelectorAll('.swatch-chip').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        const idx = parseInt(chip.dataset.swatchIdx, 10);
        this.activeSwatchIndex = idx;
        const c = this.customPalette[idx];
        this.setColorHsv(c.h, c.s, c.v);
      });
    });

    strip.querySelectorAll('.swatch-chip-del').forEach((delBtn) => {
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(delBtn.dataset.delIdx, 10);
        if (this.customPalette.length <= 1) return;
        this.customPalette.splice(idx, 1);
        if (this.activeSwatchIndex >= this.customPalette.length) {
          this.activeSwatchIndex = this.customPalette.length - 1;
        }
        this.renderSwatchDeck();
        if (this.customPalette[this.activeSwatchIndex]) {
          const c = this.customPalette[this.activeSwatchIndex];
          this.setColorHsv(c.h, c.s, c.v);
        }
      });
    });
  }
}

/**
 * ============================================================================
 * 1. OBSIDIAN & AMBER MASTER STUDIO CONSOLE
 * Comprehensive luxury studio container orchestrating all tactile hardware
 * modules, rotary encoders, faders, mode controller, and color wheel.
 * ============================================================================
 */
class StudioConsole {
  constructor(container, options = {}) {
    this.container = typeof container === 'string' ? document.querySelector(container) : container;
    this.options = options;
    this.state = Object.assign({
      noiseGateDb: -45.0,
      sensitivity: 1.0,
      masterBrightness: 100,
      colorTemp: 4000,
      ambienceFloor: 20,
      currentMode: 'BeatSync',
      gateOpen: false,
      currentDb: -58.2,
      latencyMs: 3.4,
      fps: 60.0
    }, options.initialState || {});

    this.mount();
  }

  mount() {
    this.container.innerHTML = `
      <div class="studio-root studio-noise-bg">
        <div class="studio-console">
          <!-- Master Header -->
          <header class="console-header">
            <div class="console-brand-row">
              <div class="console-logo-mark">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
              </div>
              <div class="console-title-group">
                <div class="console-headline">
                  <span>IOT-BULB SYNC</span>
                  <span class="console-version-badge">MASTER MK-IV</span>
                </div>
                <span class="console-subheadline">Analog-Precision Tactile Hardware &amp; Volumetric Lighting Rig</span>
              </div>
            </div>

            <!-- Telemetry HUD -->
            <div class="console-telemetry-strip">
              <div class="telemetry-cell">
                <span class="telemetry-label">Status</span>
                <span class="telemetry-val green" id="studioStatusLed"><span class="pulse-led"></span> ONLINE</span>
              </div>
              <div class="telemetry-cell">
                <span class="telemetry-label">Gate State</span>
                <span class="telemetry-val amber" id="studioGateReadout">CLOSED (-58 dB)</span>
              </div>
              <div class="telemetry-cell">
                <span class="telemetry-label">UDP Latency</span>
                <span class="telemetry-val cyan" id="studioLatencyReadout">3.4 ms</span>
              </div>
              <div class="telemetry-cell">
                <span class="telemetry-label">Stage Engine</span>
                <span class="telemetry-val" id="studioFpsReadout">60.0 FPS</span>
              </div>
            </div>
          </header>

          <!-- 2-Stage Liquid Mode Switcher -->
          <div id="modeControllerMount"></div>

          <!-- Liquid Viewport for morphing decks -->
          <div class="liquid-deck-viewport" id="deckViewport">
            <!-- DECK 1: BEAT SYNC -->
            <div class="liquid-deck-pane active-pane" id="paneBeatSync">
              <div class="studio-card">
                <div class="card-header-bar">
                  <div class="card-title-lockup">
                    <div class="card-icon-frame">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                    </div>
                    <span class="card-title-text">Acoustic Signal &amp; Kinetic Rotary Encoders</span>
                  </div>
                  <span class="card-badge">2D HPSS • TRANSIENT DETECTOR</span>
                </div>

                <!-- Rotary Encoders Mount -->
                <div class="rotary-deck-grid" id="rotaryMount"></div>
              </div>
            </div>

            <!-- DECK 2: IMAX CINEMA -->
            <div class="liquid-deck-pane hidden-pane" id="paneImax">
              <div class="studio-card">
                <div class="card-header-bar">
                  <div class="card-title-lockup">
                    <div class="card-icon-frame" style="color:var(--accent-cyan);">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                    </div>
                    <span class="card-title-text">IMAX 70mm Screen Sync &amp; Ambience Projection</span>
                  </div>
                  <span class="card-badge" style="color:var(--accent-cyan); border-color:rgba(0,240,255,0.3);">24 FPS • 2-FRAME STRIDE</span>
                </div>

                <div style="background:var(--surface-well); border:1px solid var(--border-anodized); border-radius:12px; padding:16px; margin-bottom:14px;">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; flex-direction:column; gap:4px;">
                      <span style="font-size:12px; font-weight:700; color:var(--text-pure);">Screen Edge Color Extraction Profile</span>
                      <span style="font-size:11px; color:var(--text-muted);">Real-time letterbox cropping and ambient spatial color matching</span>
                    </div>
                    <span style="font-family:var(--font-mono); font-size:11px; font-weight:700; color:var(--accent-cyan);">DCI-P3 WIDE COLOR</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Bottom Grid: Precision Faders & 360° Color Wheel -->
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-top:20px;">
            <!-- Left: Precision Hardware Faders -->
            <div class="studio-card">
              <div class="card-header-bar">
                <div class="card-title-lockup">
                  <div class="card-icon-frame">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
                  </div>
                  <span class="card-title-text">Precision Studio Faders &amp; Peak VU</span>
                </div>
                <span class="card-badge">ANALOG HYBRID BUS</span>
              </div>
              <div class="fader-bank-container" id="faderBankMount"></div>
            </div>

            <!-- Right: 360° Color Wheel & Swatch Deck -->
            <div class="studio-card">
              <div class="card-header-bar">
                <div class="card-title-lockup">
                  <div class="card-icon-frame">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 10 10 0 0 0 0-20"/></svg>
                  </div>
                  <span class="card-title-text">Color Matrix &amp; Spectrum Deck</span>
                </div>
                <span class="card-badge">PURE WHITE CORE</span>
              </div>
              <div id="colorWheelMount"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.initSubsystems();
  }

  initSubsystems() {
    // 1. Liquid Mode Controller
    const paneBeatSync = this.container.querySelector('#paneBeatSync');
    const paneImax = this.container.querySelector('#paneImax');
    this.modeController = new LiquidModeController({
      initialMode: this.state.currentMode,
      deckBeatSyncEl: paneBeatSync,
      deckImaxEl: paneImax,
      onModeChange: (mode) => {
        this.state.currentMode = mode;
        if (this.options.onModeChange) this.options.onModeChange(mode);
      }
    });
    this.container.querySelector('#modeControllerMount').appendChild(this.modeController.element);

    // 2. Rotary Encoders (Noise Gate Cutoff & Onset Sensitivity)
    const rotaryMount = this.container.querySelector('#rotaryMount');

    this.gateEncoder = new RotaryEncoder({
      id: 'encNoiseGate',
      label: 'Noise Gate Cutoff (dBFS)',
      min: -65,
      max: -10,
      step: 1,
      value: this.state.noiseGateDb,
      unit: ' dB',
      tooltip: 'Mutes audio below this threshold to prevent ambient room noise from triggering strobes.',
      formatFn: (v) => `${v.toFixed(0)} dBFS`,
      onChange: (val) => {
        this.state.noiseGateDb = val;
        if (this.options.onNoiseGateChange) this.options.onNoiseGateChange(val);
      }
    });

    this.sensEncoder = new RotaryEncoder({
      id: 'encSensitivity',
      label: 'Onset Beat Sensitivity',
      min: 0.20,
      max: 3.00,
      step: 0.05,
      value: this.state.sensitivity,
      unit: 'x',
      tooltip: 'Multiplier for musical transient detection. Higher triggers soft beats.',
      formatFn: (v) => `${v.toFixed(2)}x`,
      onChange: (val) => {
        this.state.sensitivity = val;
        if (this.options.onSensitivityChange) this.options.onSensitivityChange(val);
      }
    });

    rotaryMount.appendChild(this.gateEncoder.element);
    rotaryMount.appendChild(this.sensEncoder.element);

    // 3. Precision Hardware Faders
    const faderMount = this.container.querySelector('#faderBankMount');

    this.brightnessFader = new PrecisionHardwareFader({
      id: 'faderMasterBrightness',
      label: 'Master Bulb Brightness Cap',
      min: 1,
      max: 100,
      step: 1,
      value: this.state.masterBrightness,
      unit: '%',
      tooltip: 'Peak output brightness ceiling cap for all physical Tuya smart bulbs.',
      presets: [25, 50, 75, 100],
      onChange: (val) => {
        this.state.masterBrightness = val;
        if (this.options.onBrightnessChange) this.options.onBrightnessChange(val);
      }
    });

    this.colorTempFader = new PrecisionHardwareFader({
      id: 'faderColorTemp',
      label: 'Ambient Kelvin Temperature',
      min: 2200,
      max: 6500,
      step: 50,
      value: this.state.colorTemp,
      unit: 'K',
      tooltip: 'Warm 2200K Tungsten Filament to Crisp 6500K IMAX Laser Daylight.',
      presets: [2700, 3200, 4500, 6500],
      formatFn: (v) => `${Math.round(v)}K`,
      onChange: (val) => {
        this.state.colorTemp = val;
        if (this.options.onColorTempChange) this.options.onColorTempChange(val);
      }
    });

    faderMount.appendChild(this.brightnessFader.element);
    faderMount.appendChild(this.colorTempFader.element);

    // 4. Interactive 360° Color Wheel & Swatch Deck
    const colorWheelMount = this.container.querySelector('#colorWheelMount');
    this.colorWheel = new ColorWheelSystem({
      onColorChange: (color) => {
        if (this.options.onColorChange) this.options.onColorChange(color);
      },
      onPaletteChange: (pal) => {
        if (this.options.onPaletteChange) this.options.onPaletteChange(pal);
      }
    });
    colorWheelMount.appendChild(this.colorWheel.element);

    // Start simulated peak meters if in preview mode
    this.startMeterLoop();
  }

  startMeterLoop() {
    let t = 0;
    const animateMeters = () => {
      t += 0.05;
      const beatPulse = Math.max(0, Math.sin(t * 3.5) * Math.cos(t * 1.8));
      const rmsLevel = Math.max(0.1, beatPulse * 0.95);

      if (this.brightnessFader) {
        this.brightnessFader.setMeterLevel(rmsLevel);
      }
      if (this.colorTempFader) {
        this.colorTempFader.setMeterLevel(rmsLevel * 0.7);
      }

      requestAnimationFrame(animateMeters);
    };
    requestAnimationFrame(animateMeters);
  }

  updateTelemetry(data) {
    if (!data) return;
    if (data.gate_open !== undefined) {
      const readout = this.container.querySelector('#studioGateReadout');
      if (readout) {
        readout.textContent = data.gate_open
          ? `OPEN (${data.current_db.toFixed(1)} dB)`
          : `CLOSED (${data.current_db.toFixed(1)} dB)`;
        readout.className = data.gate_open ? 'telemetry-val green' : 'telemetry-val amber';
      }
    }
  }
}

// Attach to window for global access and module exports
if (typeof window !== 'undefined') {
  window.StudioConsole = StudioConsole;
  window.RotaryEncoder = RotaryEncoder;
  window.LiquidModeController = LiquidModeController;
  window.PrecisionHardwareFader = PrecisionHardwareFader;
  window.ColorWheelSystem = ColorWheelSystem;
  window.ColorMath = ColorMath;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    StudioConsole,
    RotaryEncoder,
    LiquidModeController,
    PrecisionHardwareFader,
    ColorWheelSystem,
    ColorMath
  };
}
