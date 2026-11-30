/**
 * Unit & Integration Test Suite for Stage3DEngine
 */

const assert = require('assert');
const path = require('path');

// 1. Mock minimal Three.js r128 environment for Node verification
function createMockThree() {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  }

  class Color {
    constructor(hex = 0) { this.r = 0; this.g = 0; this.b = 0; }
    setHex(hex) { return this; }
    setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
  }

  class Object3D {
    constructor() {
      this.position = new Vector3();
      this.rotation = new Vector3();
      this.children = [];
      this.userData = {};
    }
    add(obj) { this.children.push(obj); }
    remove(obj) {
      const idx = this.children.indexOf(obj);
      if (idx !== -1) this.children.splice(idx, 1);
    }
  }

  class Group extends Object3D {}
  class Mesh extends Object3D {
    constructor(geo, mat) {
      super();
      this.geometry = geo;
      this.material = mat;
    }
  }
  class Points extends Object3D {
    constructor(geo, mat) {
      super();
      this.geometry = geo;
      this.material = mat;
    }
  }

  class PerspectiveCamera extends Object3D {
    constructor(fov, aspect, near, far) {
      super();
      this.fov = fov;
      this.aspect = aspect;
      this.near = near;
      this.far = far;
    }
    updateProjectionMatrix() {}
    lookAt(x, y, z) {}
  }

  class Scene extends Object3D {}

  class WebGLRenderer {
    constructor(opts) {
      this.opts = opts;
      this.info = { render: { calls: 12, triangles: 4800 } };
    }
    setPixelRatio() {}
    setSize() {}
    setClearColor() {}
    render() {}
    dispose() {}
  }

  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
    }
  }

  class BufferGeometry {
    constructor() { this.attributes = {}; }
    setAttribute(name, attr) { this.attributes[name] = attr; }
    translate() {}
    dispose() {}
  }

  class PlaneGeometry extends BufferGeometry {}
  class BoxGeometry extends BufferGeometry {}
  class CylinderGeometry extends BufferGeometry {}
  class SphereGeometry extends BufferGeometry {}
  class RingGeometry extends BufferGeometry {}
  class GridHelper extends Object3D { constructor() { super(); } }
  class AmbientLight extends Object3D { constructor() { super(); } }
  class DirectionalLight extends Object3D { constructor() { super(); } }
  class FogExp2 { constructor() {} }

  class Material {
    constructor(params = {}) {
      this.color = new Color(params.color);
      this.opacity = params.opacity !== undefined ? params.opacity : 1.0;
      this.transparent = !!params.transparent;
      for (const k in params) {
        if (k !== 'color') this[k] = params[k];
      }
    }
    dispose() {}
  }
  class MeshStandardMaterial extends Material {}
  class MeshBasicMaterial extends Material {}
  class ShaderMaterial extends Material {
    constructor(params = {}) {
      super(params);
      this.uniforms = params.uniforms || {};
    }
  }

  class Raycaster {
    constructor() {
      this.ray = { origin: new Vector3(0, 10, 14), direction: new Vector3(0, -0.6, -0.8) };
    }
    setFromCamera() {}
    intersectObjects() { return []; }
  }

  return {
    Vector3,
    Color,
    Object3D,
    Group,
    Mesh,
    Points,
    PerspectiveCamera,
    Scene,
    WebGLRenderer,
    BufferAttribute,
    BufferGeometry,
    PlaneGeometry,
    BoxGeometry,
    CylinderGeometry,
    SphereGeometry,
    RingGeometry,
    GridHelper,
    AmbientLight,
    DirectionalLight,
    FogExp2,
    Material,
    MeshStandardMaterial,
    MeshBasicMaterial,
    ShaderMaterial,
    Raycaster,
    DoubleSide: 2,
    BackSide: 1,
    AdditiveBlending: 2
  };
}

// Mock DOM
class MockCanvas {
  constructor() {
    this.clientWidth = 1200;
    this.clientHeight = 800;
    this.width = 1200;
    this.height = 800;
    this.style = {};
    this.listeners = {};
  }
  addEventListener(event, fn) {
    this.listeners[event] = this.listeners[event] || [];
    this.listeners[event].push(fn);
  }
  removeEventListener(event, fn) {
    if (!this.listeners[event]) return;
    this.listeners[event] = this.listeners[event].filter(cb => cb !== fn);
  }
  getContext(type) {
    if (type === 'webgl' || type === 'experimental-webgl') {
      return {};
    }
    if (type === '2d') {
      return {
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        stroke: () => {},
        arc: () => {},
        fill: () => {},
        fillText: () => {},
        createRadialGradient: () => ({ addColorStop: () => {} })
      };
    }
    return null;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 1200, height: 800 };
  }
}

// Global browser mocks for node
global.window = {
  innerWidth: 1200,
  innerHeight: 800,
  devicePixelRatio: 2,
  WebGLRenderingContext: function() {},
  addEventListener: () => {},
  removeEventListener: () => {}
};
global.document = {
  hidden: false,
  createElement: (tag) => new MockCanvas(),
  addEventListener: () => {},
  removeEventListener: () => {}
};
global.performance = {
  now: () => Date.now()
};
global.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);

async function runTests() {
  console.log('🧪 Starting Stage3DEngine Test Suite...');

  const mockTHREE = createMockThree();
  const Stage3DEngine = require('./stage_3d_engine.js');
  assert.strictEqual(typeof Stage3DEngine, 'function', 'Stage3DEngine should export a constructor function');

  // Test 1: Instantiation with WebGL Mock
  const canvas = new MockCanvas();
  let selectedBulb = null;
  let movedBulb = null;

  const engine = new Stage3DEngine({
    canvas: canvas,
    THREE: mockTHREE,
    onSelectBulb: (bulb) => { selectedBulb = bulb; },
    onBulbMove: (id, pos) => { movedBulb = { id, pos }; }
  });

  assert(engine.isInitialized, 'Engine should initialize successfully');
  assert(engine.isWebGLAvailable, 'Engine should detect WebGL capability');
  console.log('✓ Test 1 Passed: Engine initialization & WebGL setup');

  // Test 2: Fleet Bulb Loading & 3D Fixture Generation
  const testBulbs = [
    { id: 'b1', name: 'Stage Left Spot', power: true, sync_excluded: false, x: -4, z: 0 },
    { id: 'b2', name: 'Stage Center Lead', power: true, sync_excluded: false, x: 0, z: 0 },
    { id: 'b3', name: 'Stage Right Fill', power: false, sync_excluded: true, x: 4, z: 0 }
  ];

  engine.setBulbs(testBulbs);
  assert.strictEqual(engine.fixtures.size, 3, 'Engine should instantiate 3 fixtures');
  const b1Fixture = engine.fixtures.get('b1');
  assert(b1Fixture, 'b1 fixture exists');
  assert.strictEqual(b1Fixture.group.position.x, -4, 'Fixture position X matches input');
  assert.strictEqual(engine.metrics.activeFixtures, 3, 'Metrics reports 3 active fixtures');
  console.log('✓ Test 2 Passed: Fleet bulb fixture instantiation');

  // Test 3: Telemetry Real-time Binding
  engine.updateTelemetry({
    active_rgb: [0, 240, 255],
    active_brightness: 920,
    is_kick: true,
    bass_intensity: 0.88,
    overall_energy: 0.75,
    engine_mode: 'BeatSync'
  });

  assert.strictEqual(engine.telemetry.active_brightness, 920);
  assert.deepStrictEqual(engine.telemetry.active_rgb, [0, 240, 255]);
  assert(engine.kickSpring.velocity > 1.0, 'Kick transient impulse triggered');
  // b1 and b2 should have updated target RGB, b3 is excluded
  assert.deepStrictEqual(b1Fixture.targetRgb, [0, 240, 255]);
  console.log('✓ Test 3 Passed: Live WebSocket telemetry binding');

  // Test 4: Strobe Burst Trigger
  engine.triggerStrobe(1.0, 100);
  assert.strictEqual(engine.strobeSpring.value, 1.0, 'Strobe burst snapped to 1.0');
  assert.strictEqual(engine.strobeSpring.target, 0.0, 'Strobe target decays to 0.0');
  console.log('✓ Test 4 Passed: Strobe trigger impulse');

  // Test 5: Camera Preset Transitions
  engine.setCameraPreset('top');
  assert.strictEqual(engine.cameraOrbit.targetPitch, 1.54, 'Top camera preset pitch set to ~90 deg');
  engine.setCameraPreset('perspective');
  assert.strictEqual(engine.cameraOrbit.targetDistance, 14.5, 'Perspective distance matches spec');
  console.log('✓ Test 5 Passed: Camera preset switching');

  // Test 6: Stage Mode Morphing (BeatSync <-> Imax)
  engine.setMode('Imax');
  assert.strictEqual(engine.stageMode, 'Imax');
  assert.strictEqual(engine.imaxModeSpring.target, 1.0);
  engine.setMode('BeatSync');
  assert.strictEqual(engine.stageMode, 'BeatSync');
  assert.strictEqual(engine.imaxModeSpring.target, 0.0);
  console.log('✓ Test 6 Passed: Mode morphing state');

  // Test 7: Selection & Dragging API
  engine.selectFixture('b2');
  assert.strictEqual(engine.selectedFixtureId, 'b2');
  assert.strictEqual(selectedBulb.id, 'b2', 'onSelectBulb callback fired with bulb data');

  // Test 8: Performance Metrics
  const metrics = engine.getMetrics();
  assert(typeof metrics.fps === 'number');
  assert(typeof metrics.frameTimeMs === 'number');
  assert.strictEqual(metrics.activeFixtures, 3);
  assert.strictEqual(metrics.isWebGL, true);
  console.log('✓ Test 8 Passed: Metrics query reports:', metrics);

  // Test 9: 2D Fallback Mode
  const fallbackCanvas = new MockCanvas();
  // Disable WebGL context
  fallbackCanvas.getContext = (type) => (type === '2d' ? {
    fillRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    arc: () => {},
    fill: () => {},
    fillText: () => {},
    createRadialGradient: () => ({ addColorStop: () => {} })
  } : null);

  const fallbackEngine = new Stage3DEngine({
    canvas: fallbackCanvas,
    THREE: null
  });
  fallbackEngine.setBulbs(testBulbs);
  assert.strictEqual(fallbackEngine.isFallback2D, true, 'Gracefully entered 2D Canvas Fallback mode');
  fallbackEngine.destroy();
  console.log('✓ Test 9 Passed: 2D Canvas fallback initialization');

  // Clean up
  engine.destroy();
  assert(engine.isDestroyed, 'Engine destroyed cleanly');
  console.log('✓ Test 10 Passed: Engine cleanup & teardown');

  console.log('\n🎉 ALL 10 TESTS PASSED SUCCESSFULLY! 🚀');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
