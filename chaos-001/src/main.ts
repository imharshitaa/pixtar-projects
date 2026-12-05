import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================
// 1. LORENZ MATHEMATICAL SYSTEM
// ============================================

const SIGMA = 10;
const RHO = 28;
const BETA = 8 / 3;
const DT = 0.005;

type Point3 = {
  x: number;
  y: number;
  z: number;
};

function derivative(p: Point3): Point3 {
  return {
    x: SIGMA * (p.y - p.x),
    y: p.x * (RHO - p.z) - p.y,
    z: p.x * p.y - BETA * p.z
  };
}

function integrate(p: Point3): Point3 {
  const add = (a: Point3, b: Point3, s: number): Point3 => ({
    x: a.x + b.x * s,
    y: a.y + b.y * s,
    z: a.z + b.z * s
  });

  const k1 = derivative(p);
  const k2 = derivative(add(p, k1, DT / 2));
  const k3 = derivative(add(p, k2, DT / 2));
  const k4 = derivative(add(p, k3, DT));

  return {
    x: p.x + DT / 6 * (k1.x + 2 * k2.x + 2 * k3.x + k4.x),
    y: p.y + DT / 6 * (k1.y + 2 * k2.y + 2 * k3.y + k4.y),
    z: p.z + DT / 6 * (k1.z + 2 * k2.z + 2 * k3.z + k4.z)
  };
}

// ============================================
// 2. INITIAL CONDITIONS
// ============================================

let state: Point3 = {
  x: 0.001,
  y: 0.001,
  z: 0.001
};

const DRAW_DURATION = 23; // seconds of graph drawing
const REVEAL_DURATION = 1.5; // brief reveal; total sequence is about 25 seconds
const MAX_POINTS = 24000;

let pointCount = 1;

// ============================================
// 3. SCENE AND CAMERA
// ============================================

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) throw new Error('App element not found');

// ============================================
// PLAYBACK CONTROLS — START PAUSED
// ============================================

let isPlaying = false;
let timelineElapsed = 0;
let sequenceFinished = false;

const playback = document.createElement('div');
playback.id = 'chaos-playback';
playback.innerHTML = `
  <button type="button" id="play-toggle" aria-label="Play animation">▶ Play</button>
  <button type="button" id="replay-toggle" aria-label="Restart animation">↺ Replay</button>
  <div class="playback-track"><div id="playback-progress"></div></div>
  <span id="playback-time">00:00 / 00:25</span>
`;
Object.assign(playback.style, {
  position: 'fixed', left: '28px', bottom: '26px', zIndex: '99999',
  pointerEvents: 'auto',
  display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px',
  color: '#dce8f5', background: 'rgba(5, 8, 18, 0.78)',
  border: '1px solid rgba(140, 190, 220, 0.22)', borderRadius: '8px',
  backdropFilter: 'blur(12px)',
  font: '11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace',
  letterSpacing: '0.04em'
});
const playbackStyle = document.createElement('style');
playbackStyle.textContent = `
  #chaos-playback button { color:#dce8f5; background:transparent; border:1px solid rgba(140,190,220,.28); border-radius:5px; padding:7px 10px; cursor:pointer; font:inherit; transition:background .2s,border-color .2s; }
  #chaos-playback button:hover { background:rgba(100,210,235,.12); border-color:rgba(100,210,235,.65); }
  #chaos-playback .playback-track { width:100px; height:2px; overflow:hidden; background:rgba(190,210,230,.2); }
  #playback-progress { width:0%; height:100%; background:#72dff0; transition:width .08s linear; }
  #playback-time { color:rgba(220,232,245,.62); min-width:78px; }
  @media (max-width:600px) { #chaos-playback { left:12px !important; bottom:12px !important; gap:6px !important; } #chaos-playback .playback-track { width:54px; } }
`;
document.head.appendChild(playbackStyle);
// Keep controls outside #app so canvas/layout stacking cannot cover them.
document.body.appendChild(playback);

const playButton = playback.querySelector<HTMLButtonElement>('#play-toggle')!;
const replayButton = playback.querySelector<HTMLButtonElement>('#replay-toggle')!;
const progressBar = playback.querySelector<HTMLDivElement>('#playback-progress')!;
const timeLabel = playback.querySelector<HTMLSpanElement>('#playback-time')!;

function setPlaying(value: boolean) {
  if (sequenceFinished && value) return;
  isPlaying = value;
  playButton.textContent = isPlaying ? 'Ⅱ Pause' : '▶ Play';
  playButton.setAttribute('aria-label', isPlaying ? 'Pause animation' : 'Play animation');
}
playButton.addEventListener('click', () => setPlaying(!isPlaying));
replayButton.addEventListener('click', () => window.location.reload());
window.addEventListener('keydown', (event) => {
  if (event.code === 'Space' && !(event.target instanceof HTMLElement && event.target.closest('button, input, textarea'))) {
    event.preventDefault(); setPlaying(!isPlaying);
  }
});

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050711');

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

app.appendChild(renderer.domElement);

// ============================================
// 3.5 CINEMATIC BLOOM PIPELINE
// ============================================

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.42,
  0.35,
  0.22
);

composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ============================================
// 4. SYMMETRICAL XYZ AXES
// ============================================

const technicalGroup = new THREE.Group();
scene.add(technicalGroup);

// Faded out smoothly (not snapped) once the butterfly starts forming.
const technicalMaterials: { material: THREE.Material & { opacity: number }; baseOpacity: number }[] = [];

function createAxis(
  positive: THREE.Vector3,
  negative: THREE.Vector3,
  color: string
) {
  const positiveGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    positive
  ]);

  const positiveMaterial = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.5
  });

  const positiveLine = new THREE.Line(positiveGeometry, positiveMaterial);

  technicalGroup.add(positiveLine);
  technicalMaterials.push({ material: positiveMaterial, baseOpacity: 0.5 });

  const negativeGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    negative
  ]);

  const negativeMaterial = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.2
  });

  const negativeLine = new THREE.Line(negativeGeometry, negativeMaterial);

  technicalGroup.add(negativeLine);
  technicalMaterials.push({ material: negativeMaterial, baseOpacity: 0.2 });
}

const AXIS_LENGTH = 55;

createAxis(
  new THREE.Vector3(AXIS_LENGTH, 0, 0),
  new THREE.Vector3(-AXIS_LENGTH, 0, 0),
  '#ff997c'
);

createAxis(
  new THREE.Vector3(0, AXIS_LENGTH, 0),
  new THREE.Vector3(0, -AXIS_LENGTH, 0),
  '#6de9c0'
);

createAxis(
  new THREE.Vector3(0, 0, AXIS_LENGTH),
  new THREE.Vector3(0, 0, -AXIS_LENGTH),
  '#7daaff'
);

// ============================================
// 5. GRID SURFACE
// ============================================

const grid = new THREE.GridHelper(
  100,
  20,
  '#41ad6a',
  '#59a0a6'
);

grid.material.transparent = true;
grid.material.opacity = 0.13;

technicalGroup.add(grid);
grid.position.set(0, 0, 0);
technicalMaterials.push({ material: grid.material, baseOpacity: 0.13 });

// ============================================
// 6. ATMOSPHERIC BACKGROUND PARTICLES
// ============================================

const nebulaPositions: number[] = [];
const nebulaColors: number[] = [];

for (let i = 0; i < 650; i++) {

  // Distribute particles in every 3D direction
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);

  const radius = 45 + Math.random() * 75;

  const x = radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.sin(phi) * Math.sin(theta);
  const z = radius * Math.cos(phi);

  nebulaPositions.push(x, y, z);

  const color = new THREE.Color().setHSL(
    0.52 + Math.random() * 0.3,
    0.8,
    0.6
  );

  nebulaColors.push(color.r, color.g, color.b);
}

const nebulaGeometry = new THREE.BufferGeometry();

nebulaGeometry.setAttribute(
  'position',
  new THREE.Float32BufferAttribute(nebulaPositions, 3)
);

nebulaGeometry.setAttribute(
  'color',
  new THREE.Float32BufferAttribute(nebulaColors, 3)
);

const nebulaMaterial = new THREE.PointsMaterial({
  size: 0.3,
  vertexColors: true,
  transparent: true,
  opacity: 0.24,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

const nebula = new THREE.Points(
  nebulaGeometry,
  nebulaMaterial
);

scene.add(nebula);

// ============================================
// 7. DYNAMIC TRAJECTORY BUFFER
// ============================================

const positions = new Float32Array(MAX_POINTS * 3);
const colors = new Float32Array(MAX_POINTS * 3);

// First visible vertex starts at the origin.
positions[0] = 0;
positions[1] = 0;
positions[2] = 0;

const colorStops = [
  new THREE.Color('#55eaff'),
  new THREE.Color('#397cff'),
  new THREE.Color('#9565ff'),
  new THREE.Color('#ef68d7'),
  new THREE.Color('#ffae65')
];

function getTrajectoryColor(index: number): THREE.Color {
  const t = Math.min(index / (MAX_POINTS - 1), 1);
  const scaled = t * (colorStops.length - 1);

  const segment = Math.min(
    Math.floor(scaled),
    colorStops.length - 2
  );

  return colorStops[segment].clone().lerp(
    colorStops[segment + 1],
    scaled - segment
  );
}

const geometry = new THREE.BufferGeometry();

const positionAttribute = new THREE.BufferAttribute(
  positions,
  3
);

positionAttribute.setUsage(THREE.DynamicDrawUsage);

const colorAttribute = new THREE.BufferAttribute(
  colors,
  3
);

colorAttribute.setUsage(THREE.DynamicDrawUsage);

geometry.setAttribute('position', positionAttribute);
geometry.setAttribute('color', colorAttribute);

geometry.setDrawRange(0, 1);

const graph = new THREE.Group();
scene.add(graph);

// Main trajectory
const trajectory = new THREE.Line(
  geometry,
  new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1
  })
);

graph.add(trajectory);

// Luminous trajectory layer
const glowMaterial = new THREE.LineBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.22,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

const glow = new THREE.Line(geometry, glowMaterial);

graph.add(glow);

// Two concentric duplicates of the same (morphing) geometry, scaled slightly
// up/down around the body, give the finished butterfly "multiple overlapping
// luminous outlines" without any extra geometry to compute.
const outlineLayerOuterMaterial = new THREE.LineBasicMaterial({
  color: '#ffb3ec',
  transparent: true,
  opacity: 0,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

const outlineLayerOuter = new THREE.Line(geometry, outlineLayerOuterMaterial);
outlineLayerOuter.scale.set(1.045, 1.045, 1);
graph.add(outlineLayerOuter);

const outlineLayerInnerMaterial = new THREE.LineBasicMaterial({
  color: '#8fd9ff',
  transparent: true,
  opacity: 0,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

const outlineLayerInner = new THREE.Line(geometry, outlineLayerInnerMaterial);
outlineLayerInner.scale.set(0.965, 0.965, 1);
graph.add(outlineLayerInner);

// ============================================
// 8. GLOWING PARTICLE
// ============================================

const particle = new THREE.Group();
scene.add(particle);

const ball = new THREE.Mesh(
  new THREE.SphereGeometry(0.3, 32, 32),
  new THREE.MeshBasicMaterial({
    color: '#ffffff'
  })
);

particle.add(ball);

// Radial glow texture
const glowCanvas = document.createElement('canvas');

glowCanvas.width = 128;
glowCanvas.height = 128;

const glowCtx = glowCanvas.getContext('2d')!;

const radial = glowCtx.createRadialGradient(
  64, 64, 1,
  64, 64, 64
);

radial.addColorStop(0, 'rgba(255,255,255,1)');
radial.addColorStop(0.15, 'rgba(90,230,255,0.85)');
radial.addColorStop(0.4, 'rgba(80,100,255,0.3)');
radial.addColorStop(1, 'rgba(80,100,255,0)');

glowCtx.fillStyle = radial;
glowCtx.fillRect(0, 0, 128, 128);

const glowTexture = new THREE.CanvasTexture(glowCanvas);

// Inner halo
const particleHalo = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: glowTexture,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
);

particleHalo.scale.set(7, 7, 1);
particle.add(particleHalo);

// Outer violet halo
const outerHalo = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#a36bff',
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
);

outerHalo.scale.set(12, 12, 1);
particle.add(outerHalo);

particle.position.set(0, 0, 0);

// ============================================
// 9. MOVING PARTICLE TRAIL
// ============================================

const TRAIL_LENGTH = 180;

const trailPositions = new Float32Array(TRAIL_LENGTH * 3);
const trailColors = new Float32Array(TRAIL_LENGTH * 3);

const trailGeometry = new THREE.BufferGeometry();

const trailPositionAttribute = new THREE.BufferAttribute(
  trailPositions,
  3
);

trailPositionAttribute.setUsage(THREE.DynamicDrawUsage);

const trailColorAttribute = new THREE.BufferAttribute(
  trailColors,
  3
);

trailColorAttribute.setUsage(THREE.DynamicDrawUsage);

trailGeometry.setAttribute('position', trailPositionAttribute);
trailGeometry.setAttribute('color', trailColorAttribute);
trailGeometry.setDrawRange(0, 0);

const trailMaterial = new THREE.LineBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.48,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

const trail = new THREE.Line(trailGeometry, trailMaterial);

scene.add(trail);

const trailHistory: THREE.Vector3[] = [];

function updateParticleTrail() {
  trailHistory.push(particle.position.clone());

  if (trailHistory.length > TRAIL_LENGTH) {
    trailHistory.shift();
  }

  for (let i = 0; i < trailHistory.length; i++) {
    const p = trailHistory[i];
    const index = i * 3;

    trailPositions[index] = p.x;
    trailPositions[index + 1] = p.y;
    trailPositions[index + 2] = p.z;

    // Older trail sections are violet.
    // The newest section is cyan.
    const progress = i / Math.max(1, trailHistory.length - 1);

    const color = new THREE.Color().lerpColors(
      new THREE.Color('#8c58ff'),
      new THREE.Color('#65efff'),
      progress
    );

    trailColors[index] = color.r;
    trailColors[index + 1] = color.g;
    trailColors[index + 2] = color.b;
  }

  trailPositionAttribute.needsUpdate = true;
  trailColorAttribute.needsUpdate = true;

  trailPositionAttribute.clearUpdateRanges();
  trailPositionAttribute.addUpdateRange(
    0,
    trailHistory.length * 3
  );

  trailColorAttribute.clearUpdateRanges();
  trailColorAttribute.addUpdateRange(
    0,
    trailHistory.length * 3
  );

  trailGeometry.setDrawRange(0, trailHistory.length);
}

// ============================================
// 10. CAMERA — NO AUTOMATIC ROTATION
// ============================================

const target = new THREE.Vector3(0, 0, 20);

function positionCamera() {
  const aspect = window.innerWidth / window.innerHeight;

  const distance = aspect < 1
    ? 190 / aspect * 0.65
    : 190;

  camera.position.set(
    target.x + distance * 0.38,
    target.y + distance * 0.3,
    target.z + distance
  );

  camera.lookAt(target);
  camera.updateProjectionMatrix();
}

positionCamera();

const controls = new OrbitControls(
  camera,
  renderer.domElement
);

controls.target.copy(target);
controls.enableDamping = true;
controls.dampingFactor = 0.045;
controls.autoRotate = false;
controls.enableZoom = true;
controls.enablePan = false;
controls.minDistance = 65;
controls.maxDistance = 350;

controls.update();

// ============================================
// 11. STORY TEXT
// ============================================

const chapter = document.querySelector<HTMLElement>('#chapter');
const subtitle = document.querySelector<HTMLElement>('#subtitle');

const chapters = [
  {
    time: 0,
    title: 'Every journey begins somewhere.',
    subtitle: 'A single point. An initial condition.'
  },
  {
    time: 5,
    title: 'Then comes the first direction.',
    subtitle: 'A small movement begins to shape a path.'
  },
  {
    time: 11,
    title: 'The path starts to unfold.',
    subtitle: 'Simple rules. Unexpected movement.'
  },
  {
    time: 17,
    title: 'Not every turn is predictable.',
    subtitle: 'Tiny differences can change the future.'
  }
];

let activeChapter = -1;

function updateStory(seconds: number) {
  let next = 0;

  for (let i = 0; i < chapters.length; i++) {
    if (seconds >= chapters[i].time) next = i;
  }

  if (next === activeChapter) return;

  activeChapter = next;

  if (!chapter || !subtitle) return;

  chapter.classList.add('changing');

  window.setTimeout(() => {
    chapter.textContent = chapters[next].title;
    subtitle.textContent = chapters[next].subtitle;
    chapter.classList.remove('changing');
  }, 450);
}

// ============================================
// 12. LIVE MATHEMATICAL ANIMATION
// ============================================

const clock = new THREE.Clock();

// ============================================
// 12. ENDING SEQUENCE: LORENZ TO BUTTERFLY
// ============================================

let endingStarted = false;
let endingElapsed = 0;
let butterflyTargets: Float32Array | null = null;
let originalPositions: Float32Array | null = null;
let originalColors: Float32Array | null = null;

const butterflyPalette = [
  new THREE.Color('#ff72b7'),
  new THREE.Color('#ffad66'),
  new THREE.Color('#ffe69a'),
  new THREE.Color('#a77cff'),
  new THREE.Color('#66eaff'),
  new THREE.Color('#f28bff')
];

// A butterfly silhouette authored as four cubic-bezier wing outlines
// (pointed, scalloped forewings and rounded, tailed hindwings) instead of
// ellipses, so the morph target is a genuine hand-drawn wing shape.
type Vec2 = [number, number];

function cubicBezierPoint(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, u: number): Vec2 {
  const mu = 1 - u;
  const a = mu * mu * mu;
  const b = 3 * mu * mu * u;
  const c = 3 * mu * u * u;
  const d = u * u * u;

  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]
  ];
}

// A closed chain of 4 cubic-bezier segments (13 shared-endpoint points).
function sampleWingOutline(points: Vec2[], t: number): Vec2 {
  const segmentCount = (points.length - 1) / 3;
  const scaled = THREE.MathUtils.clamp(t, 0, 1) * segmentCount;
  const segmentIndex = Math.min(Math.floor(scaled), segmentCount - 1);
  const localU = scaled - segmentIndex;
  const base = segmentIndex * 3;

  return cubicBezierPoint(
    points[base],
    points[base + 1],
    points[base + 2],
    points[base + 3],
    localU
  );
}

const FOREWING_RIGHT: Vec2[] = [
  [0.4, 0.6], [2.0, 3.0], [4.6, 5.0], [8.6, 5.3],
  [9.6, 3.6], [9.3, 1.3], [7.4, 0.7],
  [7.9, 0.0], [7.7, -1.8], [6.0, -2.6],
  [3.8, -2.1], [1.6, -1.0], [0.4, 0.6]
];

const HINDWING_RIGHT: Vec2[] = [
  [0.3, -0.5], [2.0, -1.0], [4.2, -1.2], [6.2, -2.2],
  [6.9, -3.2], [6.3, -4.6], [4.9, -5.3],
  [4.0, -4.6], [3.3, -3.6], [2.4, -3.0],
  [1.3, -2.0], [0.5, -1.0], [0.3, -0.5]
];

function mirrorWing(points: Vec2[]): Vec2[] {
  return points.map(([x, y]) => [-x, y] as Vec2);
}

const WING_SCALE = 1.3;

// Forewing-right, hindwing-right, hindwing-left, forewing-left: one
// continuous path around both wing pairs, each loop starting near the body.
const wingOutlines: Vec2[][] = [
  FOREWING_RIGHT,
  HINDWING_RIGHT,
  mirrorWing(HINDWING_RIGHT),
  mirrorWing(FOREWING_RIGHT)
];

function buildButterflyTargets() {
  butterflyTargets = new Float32Array(pointCount * 3);
  originalPositions = positions.slice(0, pointCount * 3);
  originalColors = colors.slice(0, pointCount * 3);

  for (let i = 0; i < pointCount; i++) {
    const normalized = i / Math.max(1, pointCount - 1);
    const wingPosition = normalized * wingOutlines.length;
    const wingIndex = Math.min(Math.floor(wingPosition), wingOutlines.length - 1);
    const localT = wingPosition - wingIndex;

    const [wx, wy] = sampleWingOutline(wingOutlines[wingIndex], localT);
    const isForewing = wingIndex === 0 || wingIndex === 3;
    const foldBase = isForewing ? 0.32 : 0.1;
    const z = foldBase + 0.16 * Math.sin(localT * Math.PI * 6 + wingIndex);

    const index = i * 3;
    butterflyTargets[index] = wx * WING_SCALE;
    butterflyTargets[index + 1] = wy * WING_SCALE;
    butterflyTargets[index + 2] = z;
  }
}

// Fine decorative veins are revealed over the morph, like illuminated
// filigree inside the wings. Each stroke keeps its own color attribute so a
// traveling highlight can sweep along it later.
type ButterflyStroke = {
  core: THREE.Line;
  halo: THREE.Line;
  count: number;
  colorAttribute: THREE.BufferAttribute;
  baseColor: THREE.Color;
};

const butterflyDetailGroup = new THREE.Group();
graph.add(butterflyDetailGroup);
butterflyDetailGroup.visible = false;
const butterflyDetailStrokes: ButterflyStroke[] = [];

function addButterflyDetail(points: THREE.Vector3[], color: string) {
  const detailGeometry = new THREE.BufferGeometry().setFromPoints(points);
  detailGeometry.setDrawRange(0, 0);

  const baseColor = new THREE.Color(color);
  const strokeColors = new Float32Array(points.length * 3);

  for (let i = 0; i < points.length; i++) {
    strokeColors[i * 3] = baseColor.r;
    strokeColors[i * 3 + 1] = baseColor.g;
    strokeColors[i * 3 + 2] = baseColor.b;
  }

  const colorAttribute = new THREE.BufferAttribute(strokeColors, 3);
  colorAttribute.setUsage(THREE.DynamicDrawUsage);
  detailGeometry.setAttribute('color', colorAttribute);

  const halo = new THREE.Line(
    detailGeometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );

  const core = new THREE.Line(
    detailGeometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );

  halo.frustumCulled = false;
  core.frustumCulled = false;
  butterflyDetailGroup.add(halo, core);
  butterflyDetailStrokes.push({ core, halo, count: points.length, colorAttribute, baseColor });
}

function makeVein(
  start: THREE.Vector3,
  control: THREE.Vector3,
  end: THREE.Vector3,
  color: string
) {
  const curve = new THREE.QuadraticBezierCurve3(start, control, end);
  addButterflyDetail(curve.getPoints(90), color);
}

// Glowing body: a soft capsule thorax/abdomen with a small head. Bloom turns
// it into a luminous core that the wings seem to have grown from.
const BODY_TOP_Y = 1.0;

const bodyMaterial = new THREE.MeshBasicMaterial({
  color: '#fdf3ff',
  transparent: true,
  opacity: 0
});

const butterflyBody = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.42, 1.5, 6, 12),
  bodyMaterial
);
butterflyBody.position.set(0, 0.05, 0.55);
graph.add(butterflyBody);

const butterflyHead = new THREE.Mesh(
  new THREE.SphereGeometry(0.34, 16, 16),
  bodyMaterial
);
butterflyHead.position.set(0, BODY_TOP_Y, 0.55);
graph.add(butterflyHead);

// Veins fan out from the body to points sampled along each wing's own
// outline above, so they always match the silhouette exactly.
const veinColors = ['#ff83d1', '#c18cff', '#78eaff', '#fff0bd', '#8ef4ff'];
const VEINS_PER_WING = 6;

wingOutlines.forEach((outline, wingIndex) => {
  const root = outline[0];

  for (let i = 0; i < VEINS_PER_WING; i++) {
    const t = 0.1 + (i / (VEINS_PER_WING - 1)) * 0.72;
    const tip = sampleWingOutline(outline, t);
    const mid: Vec2 = [
      THREE.MathUtils.lerp(root[0], tip[0], 0.55),
      THREE.MathUtils.lerp(root[1], tip[1], 0.5)
    ];

    makeVein(
      new THREE.Vector3(root[0] * WING_SCALE, root[1] * WING_SCALE, 0.5),
      new THREE.Vector3(mid[0] * WING_SCALE, mid[1] * WING_SCALE, 0.38),
      new THREE.Vector3(tip[0] * WING_SCALE, tip[1] * WING_SCALE, 0.2),
      veinColors[(i + wingIndex) % veinColors.length]
    );
  }
});

// Curled antennae rising from the head.
for (const side of [-1, 1]) {
  const antenna = new THREE.CubicBezierCurve3(
    new THREE.Vector3(side * 0.15, BODY_TOP_Y, 0.58),
    new THREE.Vector3(side * 0.55, BODY_TOP_Y + 1.8, 0.58),
    new THREE.Vector3(side * 1.5, BODY_TOP_Y + 3.3, 0.58),
    new THREE.Vector3(side * 2.2, BODY_TOP_Y + 2.5, 0.58)
  );
  addButterflyDetail(antenna.getPoints(100), '#f7baff');
}

// Soft central light, layered over the transformed trajectory.
const butterflyAura = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#e8aaff',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
);
butterflyAura.position.set(0, 0, 0.6);
butterflyAura.scale.set(12, 12, 1);
graph.add(butterflyAura);

// Tiny points create a fairy-dust shimmer: some trace the drawn outline,
// the rest are scattered across each wing's interior for full coverage.
function pointInPolygon(x: number, y: number, polygon: Vec2[]): boolean {
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }

  return inside;
}

const sparkleVertexShader = `
  attribute vec3 color;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vPhase;
  uniform float uTime;
  void main() {
    vColor = color;
    vPhase = aPhase;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float twinkle = 0.55 + 0.45 * sin(uTime * 2.4 + aPhase * 6.2831);
    gl_PointSize = 90.0 * twinkle / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const sparkleFragmentShader = `
  varying vec3 vColor;
  varying float vPhase;
  uniform float uTime;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float falloff = smoothstep(0.5, 0.0, length(uv));
    float twinkle = 0.45 + 0.55 * sin(uTime * 3.1 + vPhase * 6.2831);
    gl_FragColor = vec4(vColor, falloff * uOpacity * twinkle);
  }
`;

let butterflySparkles: THREE.Points | null = null;
let sparkleUniforms: { uTime: { value: number }; uOpacity: { value: number } } | null = null;

function buildButterflySparkles() {
  if (!butterflyTargets) return;

  const sparklePositions: number[] = [];
  const sparkleColors: number[] = [];
  const sparklePhases: number[] = [];

  for (let i = 0; i < pointCount; i += 9) {
    const index = i * 3;
    sparklePositions.push(
      butterflyTargets[index],
      butterflyTargets[index + 1],
      butterflyTargets[index + 2] + 0.3
    );

    const color = butterflyPalette[Math.floor((i / pointCount) * butterflyPalette.length) % butterflyPalette.length];
    sparkleColors.push(color.r, color.g, color.b);
    sparklePhases.push(Math.random());
  }

  for (const outline of wingOutlines) {
    const polygon: Vec2[] = [];

    for (let s = 0; s <= 48; s++) {
      const [px, py] = sampleWingOutline(outline, s / 48);
      polygon.push([px * WING_SCALE, py * WING_SCALE]);
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

    for (const [px, py] of polygon) {
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }

    let placed = 0;
    let attempts = 0;

    while (placed < 85 && attempts < 1200) {
      attempts++;

      const x = THREE.MathUtils.lerp(minX, maxX, Math.random());
      const y = THREE.MathUtils.lerp(minY, maxY, Math.random());
      if (!pointInPolygon(x, y, polygon)) continue;

      sparklePositions.push(x, y, 0.25 + Math.random() * 0.2);

      const color = butterflyPalette[Math.floor(Math.random() * butterflyPalette.length)];
      sparkleColors.push(color.r, color.g, color.b);
      sparklePhases.push(Math.random());
      placed++;
    }
  }

  const sparkleGeometry = new THREE.BufferGeometry();
  sparkleGeometry.setAttribute('position', new THREE.Float32BufferAttribute(sparklePositions, 3));
  sparkleGeometry.setAttribute('color', new THREE.Float32BufferAttribute(sparkleColors, 3));
  sparkleGeometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(sparklePhases, 1));

  sparkleUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 }
  };

  butterflySparkles = new THREE.Points(
    sparkleGeometry,
    new THREE.ShaderMaterial({
      uniforms: sparkleUniforms,
      vertexShader: sparkleVertexShader,
      fragmentShader: sparkleFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  butterflySparkles.frustumCulled = false;
  graph.add(butterflySparkles);
}

function startEndingSequence() {
  if (endingStarted) return;

  endingStarted = true;
  endingElapsed = 0;
  buildButterflyTargets();
  butterflyDetailGroup.visible = true;
  buildButterflySparkles();

  // Remove the moving marker and its short trail.
  particle.visible = false;
  trail.visible = false;

  // The scientific coordinate system fades out gradually in
  // updateEndingSequence rather than snapping away instantly.

  // Fade away the introductory copy and legend.
  const storyElement = document.querySelector<HTMLElement>('.story');
  const legendElement = document.querySelector<HTMLElement>('.legend');

  [storyElement, legendElement].forEach((element) => {
    if (!element) return;
    element.style.transition = 'opacity 0.8s ease';
    element.style.opacity = '0';
  });

  // Reframe the camera to look straight at the final butterfly.
  controls.enabled = false;
}

function updateEndingSequence(delta: number) {
  if (!endingStarted) return;
  endingElapsed += delta;
  const reveal = THREE.MathUtils.clamp(endingElapsed / REVEAL_DURATION, 0, 1);

  // Replace the completed Lorenz graph with the finished butterfly in one
  // clean reveal. There is no interpolation/morph between the two shapes.
  if (butterflyTargets && originalColors && endingElapsed <= delta + 0.001) {
    positions.set(butterflyTargets);
    for (let i = 0; i < pointCount; i++) {
      const index = i * 3;
      const palettePosition = (i / Math.max(1, pointCount - 1)) * butterflyPalette.length;
      const paletteIndex = Math.floor(palettePosition) % butterflyPalette.length;
      const nextIndex = (paletteIndex + 1) % butterflyPalette.length;
      const blend = palettePosition - Math.floor(palettePosition);
      const c = butterflyPalette[paletteIndex].clone().lerp(butterflyPalette[nextIndex], blend);
      colors[index] = c.r; colors[index + 1] = c.g; colors[index + 2] = c.b;
    }
    positionAttribute.needsUpdate = true;
    colorAttribute.needsUpdate = true;
    geometry.setDrawRange(0, pointCount);
    (trajectory.material as THREE.LineBasicMaterial).opacity = 0.92;
    glowMaterial.opacity = 0.24;
    outlineLayerOuterMaterial.opacity = 0.14;
    outlineLayerInnerMaterial.opacity = 0.1;
    for (const stroke of butterflyDetailStrokes) {
      stroke.core.geometry.setDrawRange(0, stroke.count);
      stroke.halo.geometry.setDrawRange(0, stroke.count);
    }
    bodyMaterial.opacity = 0.82;
    butterflyDetailGroup.visible = true;
    butterflyAura.material.opacity = 0.18;
    if (butterflySparkles && sparkleUniforms) sparkleUniforms.uOpacity.value = 0.45;
  }

  // Fade out axes/grid quickly, leaving only the butterfly in space.
  const axisFade = 1 - THREE.MathUtils.clamp(endingElapsed / 0.9, 0, 1);
  for (const entry of technicalMaterials) entry.material.opacity = entry.baseOpacity * axisFade;
  if (axisFade <= 0) technicalGroup.visible = false;

  // A short camera reframe, not a shape transformation.
  const cameraProgress = THREE.MathUtils.clamp(endingElapsed / 1.35, 0, 1);
  const cameraEase = cameraProgress * cameraProgress * (3 - 2 * cameraProgress);
  camera.position.lerpVectors(
    new THREE.Vector3(target.x + 190 * 0.38, target.y + 190 * 0.3, target.z + 190),
    new THREE.Vector3(0, 0, 78), cameraEase
  );
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const pulse = 1 + Math.sin(endingElapsed * 1.7) * 0.008;
  graph.scale.set(pulse, pulse, 1);
  butterflyAura.material.opacity = 0.16 + Math.sin(endingElapsed * 1.8) * 0.035;
  if (butterflySparkles && sparkleUniforms) {
    sparkleUniforms.uTime.value = endingElapsed;
    sparkleUniforms.uOpacity.value = 0.42 + Math.sin(endingElapsed * 1.4) * 0.05;
  }
  nebulaMaterial.opacity = 0.12;

  if (reveal >= 1) {
    sequenceFinished = true;
    setPlaying(false);
    progressBar.style.width = '100%';
    timeLabel.textContent = '00:25 / 00:25';
  }
}

function addNewPoint(p: Point3) {
  const i = pointCount;

  if (i >= MAX_POINTS) return;

  positions[i * 3] = p.x;
  positions[i * 3 + 1] = p.y;
  positions[i * 3 + 2] = p.z;

  const color = getTrajectoryColor(i);

  colors[i * 3] = color.r;
  colors[i * 3 + 1] = color.g;
  colors[i * 3 + 2] = color.b;

  pointCount++;

  positionAttribute.needsUpdate = true;
  colorAttribute.needsUpdate = true;

  geometry.setDrawRange(0, pointCount);

  positionAttribute.clearUpdateRanges();
  positionAttribute.addUpdateRange(0, pointCount * 3);

  colorAttribute.clearUpdateRanges();
  colorAttribute.addUpdateRange(0, pointCount * 3);
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);

  // Refresh starts paused. Only Play advances the timeline and integrator.
  if (isPlaying && !sequenceFinished) timelineElapsed += delta;

  if (isPlaying && !endingStarted) {
    const progress = THREE.MathUtils.clamp(timelineElapsed / DRAW_DURATION, 0, 1);
    const targetPointCount = 1 + Math.floor(progress * (MAX_POINTS - 1));
    while (pointCount < targetPointCount) {
      state = integrate(state);
      addNewPoint(state);
    }
  }

  if (isPlaying && pointCount >= MAX_POINTS && !endingStarted) startEndingSequence();
  if (endingStarted && isPlaying) updateEndingSequence(delta);

  if (!endingStarted) {
    particle.position.set(state.x, state.y, state.z);
    if (isPlaying) updateParticleTrail();
  }

  const pulse = 1 + Math.sin(timelineElapsed * 1.8) * 0.035;
  ball.scale.setScalar(pulse);
  particleHalo.scale.setScalar(7 * pulse);
  outerHalo.scale.setScalar(12 * pulse);

  if (!endingStarted) {
    glowMaterial.opacity = 0.22 + Math.sin(timelineElapsed * 1.2) * 0.025;
    nebulaMaterial.opacity = 0.16 + Math.sin(timelineElapsed * 0.5) * 0.02;
    updateStory(timelineElapsed);
  }

  const totalDuration = DRAW_DURATION + REVEAL_DURATION;
  const progress = Math.min(timelineElapsed / totalDuration, 1);
  progressBar.style.width = `${progress * 100}%`;
  const seconds = Math.floor(Math.min(timelineElapsed, totalDuration));
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  timeLabel.textContent = `${mm}:${ss} / 00:25`;

  controls.update();
  composer.render();
}

animate();

// ============================================
// 13. RESPONSIVE SCREEN
// ============================================

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;

  positionCamera();

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 2)
  );

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );

  composer.setSize(window.innerWidth, window.innerHeight);

  controls.update();
});