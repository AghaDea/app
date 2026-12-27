import * as THREE from '../lib/three.module.js';
import { WORLD, DISTRICTS } from './config.js';
import { createCityGroundTexture, createFacadeTextures, createNoiseTexture, createGlowSprite } from './textures.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------- Terrain / coast ----------------------------
export function coastRadius(angle) {
  let r = 515 + 68 * Math.sin(angle * 3 + 0.35) + 42 * Math.cos(angle * 5 - 1.1) + 24 * Math.sin(angle * 7 + 2.2);
  // Bay cut on the south-east side (angle ~ 1.1 rad)
  const bay = Math.exp(-Math.pow((angle - 1.15) / 0.34, 2));
  r -= 155 * bay;
  return r;
}

export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  const d = coastRadius(a) - r; // >0 inland
  if (d > 26 && r < 390) return WORLD.cityGround; // flat city plateau
  const shore = smooth(-22, 26, d);
  const hillMask = smooth(370, 560, r);
  const hills = hillMask * (16 + 12 * Math.sin(x * 0.011 + 0.5) * Math.cos(z * 0.009 - 0.3) + 7 * Math.sin(x * 0.023 + z * 0.017));
  const land = WORLD.cityGround + hills + smooth(26, 55, d) * 1.5;
  return lerp(-5.5, land, shore);
}

export function terrainNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.7;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return out.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
}

export function isOnRoad(x, z, margin = 0) {
  const hw = WORLD.roadWidth / 2 + margin;
  for (const c of WORLD.roadCoords) {
    if (Math.abs(x - c) < hw && Math.abs(z) < WORLD.cityHalf + 20) return true;
    if (Math.abs(z - c) < hw && Math.abs(x) < WORLD.cityHalf + 20) return true;
  }
  return false;
}

export function nearestRoadPoint(x, z) {
  let best = null, bestD = Infinity;
  for (const c of WORLD.roadCoords) {
    const cz = clamp(z, -390, 390);
    let d = Math.hypot(x - c, z - cz);
    if (d < bestD) bestD = d, best = { x: c, z: cz, heading: 0 };
    const cx = clamp(x, -390, 390);
    d = Math.hypot(x - cx, z - c);
    if (d < bestD) bestD = d, best = { x: cx, z: c, heading: Math.PI / 2 };
  }
  return best;
}

export function districtAt(x, z) {
  if (Math.abs(x) < 160 && Math.abs(z) < 160) return 'downtown';
  if (x < -110 && z < -80) return 'oldtown';
  if (x > 80 && z > 110) return 'port';
  if (z > 170 || x < -230) return 'beach';
  return 'suburbs';
}

// ---------------------------- Geometry merge helper ----------------------------
function pushQuad(arr, p0, p1, p2, p3, n, uvs, col = [1, 1, 1]) {
  const tris = [p0, p1, p2, p0, p2, p3];
  const tuv = [uvs[0], uvs[1], uvs[2], uvs[0], uvs[2], uvs[3]];
  for (let i = 0; i < 6; i++) {
    arr.pos.push(tris[i][0], tris[i][1], tris[i][2]);
    arr.norm.push(n[0], n[1], n[2]);
    arr.uv.push(tuv[i][0], tuv[i][1]);
    arr.col.push(col[0], col[1], col[2]);
  }
}

function toGeometry(arr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(arr.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(arr.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(arr.col, 3));
  g.computeBoundingSphere();
  return g;
}

function newArr() { return { pos: [], norm: [], uv: [], col: [] }; }

// Add a box to a facade array with world-scaled UVs (consistent window size)
function addFacadeBox(arr, x, y, z, w, h, d, uvScale = 3.0, col = [1, 1, 1]) {
  const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
  const u0 = 0, u1 = w / uvScale, u2 = d / uvScale, v0 = 0, v1 = h / 3.2;
  pushQuad(arr, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], col);
  pushQuad(arr, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[0, v0], [u2, v0], [u2, v1], [0, v1]], col);
  pushQuad(arr, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[0, v0], [u2, v0], [u2, v1], [0, v1]], col);
  pushQuad(arr, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[0, v0], [u2, v0], [u2, v1], [0, v1]], col);
}

function addRoofBox(arr, x, y, z, w, h, d) {
  const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
  pushQuad(arr, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[0, 0], [w / 4, 0], [w / 4, d / 4], [0, d / 4]]);
  pushQuad(arr, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[0, 0], [d / 4, 0], [d / 4, h / 4], [0, h / 4]]);
  pushQuad(arr, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[0, 0], [d / 4, 0], [d / 4, h / 4], [0, h / 4]]);
  pushQuad(arr, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], [[0, 0], [w / 4, 0], [w / 4, h / 4], [0, h / 4]]);
  pushQuad(arr, [x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [0, 0, 1], [[0, 0], [w / 4, 0], [w / 4, h / 4], [0, h / 4]]);
}

// ---------------------------- Sky shader ----------------------------
const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
}`;

const SKY_FRAG = `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uGround;
uniform float uNight;
uniform float uTime;
uniform float uClouds;
uniform float uSunset;

float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.25, 1.0);
  float t = pow(clamp(h, 0.0, 1.0), 0.42);
  vec3 col = mix(uHorizon, uZenith, t);
  if (h < 0.0) col = mix(uHorizon, uGround, clamp(-h / 0.22, 0.0, 1.0));

  float sd = max(dot(d, uSunDir), 0.0);
  // sunset / sunrise glow band
  float glow = pow(sd, 6.0) * (0.55 + 1.5 * uSunset);
  col += uSunColor * glow * (1.0 - uNight * 0.92);
  // sun disc + halo
  float disc = smoothstep(0.99935, 0.99975, sd);
  float halo = pow(sd, 220.0) * 0.75;
  col += uSunColor * (disc * 4.5 + halo) * (1.0 - uNight);

  // moon
  vec3 moonDir = -uSunDir;
  float md = max(dot(d, moonDir), 0.0);
  float moon = smoothstep(0.9992, 0.99955, md);
  col += vec3(0.75, 0.82, 0.95) * moon * uNight * 2.0;
  col += vec3(0.15, 0.2, 0.32) * pow(md, 60.0) * uNight;

  // stars
  if (uNight > 0.02 && d.y > 0.02) {
    vec2 sp = d.xz / (d.y + 0.35) * 90.0;
    float st = hash(floor(sp));
    float star = smoothstep(0.994, 0.9995, st) * (0.65 + 0.35 * sin(uTime * 2.0 + st * 30.0));
    col += vec3(0.85, 0.9, 1.0) * star * uNight * clamp(d.y * 2.0, 0.0, 1.0);
  }

  // layered drifting clouds
  if (d.y > 0.015 && uClouds > 0.01) {
    vec2 cp = d.xz / (d.y + 0.14) * 1.6 + vec2(uTime * 0.008, uTime * 0.003);
    float c = fbm(cp) * 0.7 + fbm(cp * 2.1 + 4.3) * 0.3;
    float cloud = smoothstep(0.52, 0.74, c) * smoothstep(0.015, 0.22, d.y) * uClouds;
    vec3 cc = mix(vec3(0.22, 0.26, 0.38), vec3(1.0, 0.97, 0.93), clamp((1.0 - uNight) * (0.55 + sd * 0.5), 0.0, 1.0));
    cc = mix(cc, uSunColor * 1.1, uSunset * pow(sd, 3.0) * 0.7);
    col = mix(col, cc, cloud * 0.82);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------- Ocean shader ----------------------------
const OCEAN_VERT = `
varying vec3 vWorld;
varying float vShore;
uniform float uTime;
attribute float aShore;
void main() {
  vec3 p = position;
  float w = sin(p.x * 0.055 + uTime * 1.15) * 0.24
          + cos(p.z * 0.042 - uTime * 0.9) * 0.22
          + sin((p.x + p.z) * 0.11 + uTime * 1.7) * 0.09;
  p.y += w * smoothstep(0.0, 35.0, aShore);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vShore = aShore;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const OCEAN_FRAG = `
precision highp float;
varying vec3 vWorld;
varying float vShore;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform float uNight;

float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }

void main() {
  vec2 p = vWorld.xz;
  float n1 = noise(p * 0.11 + vec2(uTime * 0.35, uTime * 0.2));
  float n2 = noise(p * 0.31 - vec2(uTime * 0.45, uTime * 0.28));
  float wave = n1 * 0.65 + n2 * 0.35;
  vec3 n = normalize(vec3((n1 - 0.5) * 0.22, 1.0, (n2 - 0.5) * 0.22));
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);

  float shallow = smoothstep(110.0, 0.0, vShore);
  vec3 base = mix(uDeep, uShallow, shallow * 0.75 + wave * 0.12);
  vec3 col = mix(base, uSkyColor, clamp(fres * 0.85 + 0.06, 0.0, 0.9));

  // sun glitter
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(n, H), 0.0), 180.0) * 2.4 + pow(max(dot(n, H), 0.0), 28.0) * 0.22;
  col += uSunColor * spec * (1.0 - uNight * 0.85);

  // shoreline foam
  float foam = smoothstep(15.0, 0.0, vShore) * smoothstep(0.46, 0.7, wave + sin(vShore * 0.55 - uTime * 2.0) * 0.12);
  col = mix(col, vec3(0.92, 0.96, 0.98), foam * 0.75);

  float dist = length(cameraPosition.xz - p);
  col = mix(col, uSkyColor, smoothstep(900.0, 1800.0, dist) * 0.65);
  gl_FragColor = vec4(col, 1.0);
}`;

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.rnd = mulberry(20261227);
    this.colliders = [];
    this.grid = new Map();
    this.cell = 40;
    this.facadeMats = [];
    this.lampPositions = [];
    this.trafficLights = [];
    this.checkpoints = [];
    this.time = 12.5;
    this.autoCycle = false;
    this.cycleSpeed = 0.12; // hours per real second
    this.weather = 'clear';
    this.rainIntensity = 0;

    this._buildSky();
    this._buildLights();
    this._buildTerrain();
    this._buildOcean();
    this._buildCityGround();
    this._buildBuildings();
    this._buildProps();
    this._buildCheckpoints();
    this._buildRain();
    this.setTime(12.5);
  }

  _buildSky() {
    this.skyUniforms = {
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
      uZenith: { value: new THREE.Color(0x1e5799) },
      uHorizon: { value: new THREE.Color(0x9ec9e8) },
      uSunColor: { value: new THREE.Color(0xfff0d0) },
      uGround: { value: new THREE.Color(0x3a4a55) },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uClouds: { value: 0.7 },
      uSunset: { value: 0 },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(2800, 40, 24),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
        uniforms: this.skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false,
      })
    );
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  _buildLights() {
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 700;
    const s = 140;
    this.sun.shadow.camera.left = -s; this.sun.shadow.camera.right = s;
    this.sun.shadow.camera.top = s; this.sun.shadow.camera.bottom = -s;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0x9ec9ff, 0x5a5145, 0.85);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.18);
    this.scene.add(this.ambient);

    // pool of point lights assigned to nearest street lamps at night
    this.lampLights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffcc88, 0, 42, 1.6);
      this.scene.add(l);
      this.lampLights.push(l);
    }
  }

  _buildTerrain() {
    const N = 110, span = WORLD.size;
    const geo = new THREE.PlaneGeometry(span, span, N, N);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const sand = new THREE.Color(0xd8c9a0), grass = new THREE.Color(0x4f7a48),
          rock = new THREE.Color(0x77746a), dirt = new THREE.Color(0x8b8268);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = terrainHeight(x, z);
      pos.setY(i, y - 0.015);
      const r = Math.hypot(x, z), a = Math.atan2(z, x);
      const d = coastRadius(a) - r;
      const c = new THREE.Color();
      if (d < 20) c.copy(sand);
      else if (r < 420) c.copy(dirt);
      else if (y > 22) c.copy(rock).lerp(grass, 0.35);
      else c.copy(grass).lerp(sand, clamp((35 - d) / 25, 0, 1));
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  _buildOcean() {
    const N = 96, span = 3800;
    const geo = new THREE.PlaneGeometry(span, span, N, N);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const shore = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      shore[i] = Math.hypot(x, z) - coastRadius(Math.atan2(z, x));
    }
    geo.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
      uSunColor: { value: new THREE.Color(0xfff0d0) },
      uSkyColor: { value: new THREE.Color(0x8ec4e8) },
      uDeep: { value: new THREE.Color(0x093b5c) },
      uShallow: { value: new THREE.Color(0x1c8fa3) },
      uNight: { value: 0 },
    };
    this.ocean = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG,
      uniforms: this.oceanUniforms, fog: false,
    }));
    this.ocean.position.y = WORLD.seaLevel;
    this.scene.add(this.ocean);
  }

  _buildCityGround() {
    const span = WORLD.cityHalf + 50;
    const tex = createCityGroundTexture(WORLD);
    const geo = new THREE.PlaneGeometry(span * 2, span * 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0.02 });
    this.cityGroundMat = mat;
    const m = new THREE.Mesh(geo, mat);
    m.position.y = WORLD.cityGround + 0.005;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  _addCollider(minX, maxX, minZ, maxZ, minY, maxY, tag = 'building') {
    const c = { minX, maxX, minZ, maxZ, minY, maxY, tag };
    this.colliders.push(c);
    const x0 = Math.floor(minX / this.cell), x1 = Math.floor(maxX / this.cell);
    const z0 = Math.floor(minZ / this.cell), z1 = Math.floor(maxZ / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const key = ix + ',' + iz;
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, list = []);
      list.push(c);
    }
  }

  getCollidersNear(x, z, radius) {
    const out = [];
    const x0 = Math.floor((x - radius) / this.cell), x1 = Math.floor((x + radius) / this.cell);
    const z0 = Math.floor((z - radius) / this.cell), z1 = Math.floor((z + radius) / this.cell);
    const seen = new Set();
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const list = this.grid.get(ix + ',' + iz);
      if (list) for (const c of list) if (!seen.has(c)) { seen.add(c); out.push(c); }
    }
    return out;
  }

  _buildBuildings() {
    const rnd = this.rnd;
    const styles = ['glass', 'office', 'brick', 'cream', 'concrete', 'industrial', 'house', 'resort'];
    const arrays = {}; for (const s of styles) arrays[s] = newArr();
    const roofs = newArr();
    const details = newArr();
    const baseY = WORLD.cityGround;
    const rc = WORLD.roadCoords;
    const rw = WORLD.roadWidth;

    const addColliderForBuilding = (x, z, w, d, h) => {
      this._addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2, baseY, baseY + h);
    };
    const tint = () => {
      const h = 0.88 + rnd() * 0.22, w = 0.94 + rnd() * 0.12;
      return [h * w, h, h / w];
    };

    // Iterate all city blocks
    for (let ix = 0; ix <= rc.length; ix++) {
      for (let iz = 0; iz <= rc.length; iz++) {
        const bx0 = ix === 0 ? -395 : rc[ix - 1] + rw / 2 + 3;
        const bx1 = ix === rc.length ? 395 : rc[ix] - rw / 2 - 3;
        const bz0 = iz === 0 ? -395 : rc[iz - 1] + rw / 2 + 3;
        const bz1 = iz === rc.length ? 395 : rc[iz] - rw / 2 - 3;
        const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
        const bw = bx1 - bx0, bd = bz1 - bz0;
        if (bw < 14 || bd < 14) continue;
        if (Math.hypot(cx, cz) > 420) continue;
        if (terrainHeight(cx, cz) < baseY - 0.5) continue;
        const dist = districtAt(cx, cz);

        // Central park: leave open, add trees + fountain later
        if (cx === 0 && cz === 0) continue;
        // plaza block near downtown center
        if (cx === 100 && cz === -100) continue;

        // Park / open space in a few blocks
        if (rnd() < 0.10 && dist !== 'downtown') continue;

        if (dist === 'downtown') {
          // 1-3 towers per block
          const count = rnd() < 0.45 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const w = count === 1 ? lerp(24, Math.min(bw - 6, 44), rnd()) : lerp(16, 26, rnd());
            const d = count === 1 ? lerp(24, Math.min(bd - 6, 44), rnd()) : lerp(16, 26, rnd());
            const x = count === 1 ? cx + (rnd() - 0.5) * (bw - w - 6) : cx + (k === 0 ? -1 : 1) * bw * 0.23;
            const z = count === 1 ? cz + (rnd() - 0.5) * (bd - d - 6) : cz + (rnd() - 0.5) * 10;
            const h = lerp(38, 132, Math.pow(rnd(), 0.75));
            const r = rnd();
            const style = r < 0.45 ? 'glass' : r < 0.80 ? 'office' : r < 0.92 ? 'cream' : 'brick';
            addFacadeBox(arrays[style], x, baseY, z, w, h, d, 3.2, tint());
            addRoofBox(roofs, x, baseY + h, z, w + 0.3, 1.2, d + 0.3);
            // setback tier
            if (h > 70 && rnd() < 0.6) {
              const h2 = lerp(10, 26, rnd());
              addFacadeBox(arrays[style], x, baseY + h + 1.2, z, w * 0.62, h2, d * 0.62, 3.2, tint());
              addRoofBox(roofs, x, baseY + h + 1.2 + h2, z, w * 0.62 + 0.2, 0.8, d * 0.62 + 0.2);
              // antenna
              if (rnd() < 0.5) addRoofBox(details, x, baseY + h + h2 + 1, z, 0.35, lerp(8, 22, rnd()), 0.35);
            }
            addColliderForBuilding(x, z, w, d, h);
          }
        } else if (dist === 'oldtown') {
          const nx = bw > 42 ? 2 : 1, nz = bd > 42 ? 2 : 1;
          for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
            const w = bw / nx - 4 - rnd() * 3, d = bd / nz - 4 - rnd() * 3;
            const x = bx0 + (a + 0.5) * (bw / nx), z = bz0 + (b + 0.5) * (bd / nz);
            const h = lerp(11, 26, rnd());
            const style = rnd() < 0.6 ? 'brick' : 'cream';
            addFacadeBox(arrays[style], x, baseY, z, w, h, d, 2.6, tint());
            addRoofBox(roofs, x, baseY + h, z, w + 0.5, 0.7, d + 0.5);
            // pitched roof detail
            addRoofBox(details, x, baseY + h + 0.7, z, w * 0.7, 1.6, d * 0.7);
            addColliderForBuilding(x, z, w, d, h);
          }
        } else if (dist === 'port') {
          const w = Math.min(bw - 8, lerp(28, 52, rnd()));
          const d = Math.min(bd - 8, lerp(24, 48, rnd()));
          const x = cx + (rnd() - 0.5) * 6, z = cz + (rnd() - 0.5) * 6;
          const h = lerp(9, 20, rnd());
          addFacadeBox(arrays.industrial, x, baseY, z, w, h, d, 4.0, tint());
          addRoofBox(roofs, x, baseY + h, z, w + 0.4, 0.9, d + 0.4);
          addColliderForBuilding(x, z, w, d, h);
        } else if (dist === 'beach') {
          const count = rnd() < 0.5 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const w = lerp(16, Math.min(bw - 8, 34), rnd()), d = lerp(14, Math.min(bd - 8, 30), rnd());
            const x = cx + (count === 1 ? 0 : (k ? 1 : -1) * bw * 0.22), z = cz + (rnd() - 0.5) * 8;
            const h = lerp(9, 24, rnd());
            addFacadeBox(arrays.resort, x, baseY, z, w, h, d, 2.8, tint());
            addRoofBox(roofs, x, baseY + h, z, w + 0.4, 0.7, d + 0.4);
            addColliderForBuilding(x, z, w, d, h);
          }
        } else {
          // suburbs: 2-4 houses with yards
          const nx = bw > 55 ? 2 : 1, nz = bd > 55 ? 2 : 1;
          for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
            if (rnd() < 0.25) continue;
            const w = lerp(9, 14, rnd()), d = lerp(9, 14, rnd()), h = lerp(5.5, 9.5, rnd());
            const x = bx0 + (a + 0.5) * (bw / nx) + (rnd() - 0.5) * 6;
            const z = bz0 + (b + 0.5) * (bd / nz) + (rnd() - 0.5) * 6;
            const style = rnd() < 0.5 ? 'house' : 'cream';
            addFacadeBox(arrays[style], x, baseY, z, w, h, d, 2.4, tint());
            addRoofBox(roofs, x, baseY + h, z, w + 0.8, 1.1, d + 0.8);
            addColliderForBuilding(x, z, w, d, h);
          }
        }
      }
    }

    for (const style of styles) {
      const g = toGeometry(arrays[style]);
      if (g.attributes.position.count === 0) continue;
      const t = createFacadeTextures(style, style.length * 977 + 13);
      const mat = new THREE.MeshStandardMaterial({
        map: t.map, emissiveMap: t.emissiveMap, emissive: new THREE.Color(0xffdca8),
        emissiveIntensity: 0, roughness: style === 'glass' ? 0.26 : 0.76,
        metalness: style === 'glass' ? 0.38 : 0.04,
        vertexColors: true, envMapIntensity: 0.45,
      });
      this.facadeMats.push(mat);
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
    }
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5056, roughness: 0.9 });
    const roofMesh = new THREE.Mesh(toGeometry(roofs), roofMat);
    roofMesh.castShadow = true; roofMesh.receiveShadow = true;
    this.scene.add(roofMesh);
    const detMat = new THREE.MeshStandardMaterial({ color: 0x6b7075, roughness: 0.85 });
    const detMesh = new THREE.Mesh(toGeometry(details), detMat);
    detMesh.castShadow = true;
    this.scene.add(detMesh);
  }

  _buildProps() {
    const rnd = this.rnd;
    const baseY = WORLD.cityGround;
    const dummy = new THREE.Object3D();

    // ---- Street lamps ----
    const lampCoords = [];
    for (const c of WORLD.roadCoords) {
      for (let p = -390; p <= 390; p += 50) {
        if (Math.abs(p) < 12 && WORLD.roadCoords.some(v => Math.abs(v - c) < 12)) continue;
        lampCoords.push({ x: c + WORLD.roadWidth / 2 + 1.8, z: p, rot: 0 });
        lampCoords.push({ x: c - WORLD.roadWidth / 2 - 1.8, z: p + 25, rot: Math.PI });
        lampCoords.push({ x: p, z: c + WORLD.roadWidth / 2 + 1.8, rot: Math.PI / 2 });
      }
    }
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 7.5, 6);
    poleGeo.translate(0, 3.75, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3d444c, metalness: 0.6, roughness: 0.45 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCoords.length);
    const bulbGeo = new THREE.BoxGeometry(0.8, 0.16, 0.34);
    this.bulbMat = new THREE.MeshStandardMaterial({ color: 0xffe0a8, emissive: 0xffc978, emissiveIntensity: 0, roughness: 0.3 });
    const bulbs = new THREE.InstancedMesh(bulbGeo, this.bulbMat, lampCoords.length);
    const glowTex = createGlowSprite('#ffd28c');
    this.lampGlowMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffcf8a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < lampCoords.length; i++) {
      const l = lampCoords[i];
      dummy.position.set(l.x, baseY, l.z); dummy.rotation.set(0, l.rot, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      const dir = new THREE.Vector3(Math.sin(l.rot), 0, Math.cos(l.rot));
      dummy.position.set(l.x - dir.x * 0.9, baseY + 7.35, l.z - dir.z * 0.9);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
      this.lampPositions.push(new THREE.Vector3(l.x - dir.x * 0.9, baseY + 7.1, l.z - dir.z * 0.9));
    }
    poles.castShadow = false;
    this.scene.add(poles, bulbs);

    // ---- Trees (deciduous) ----
    const treePos = [];
    // park
    for (let i = 0; i < 55; i++) {
      const x = (rnd() - 0.5) * 72, z = (rnd() - 0.5) * 72;
      if (Math.abs(x) < 6 || Math.abs(z) < 6) continue;
      treePos.push({ x, z, s: 0.8 + rnd() * 0.7 });
    }
    // streets & yards
    for (let i = 0; i < 260; i++) {
      const x = (rnd() - 0.5) * 820, z = (rnd() - 0.5) * 820;
      if (Math.hypot(x, z) > 440 || terrainHeight(x, z) < baseY - 0.5) continue;
      if (isOnRoad(x, z, 3.5)) continue;
      const d = districtAt(x, z);
      if (d === 'downtown' || d === 'port') continue;
      treePos.push({ x, z, s: 0.75 + rnd() * 0.8 });
    }
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 3.2, 5);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 0.95 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePos.length);
    const crownGeo = new THREE.IcosahedronGeometry(2.0, 1);
    crownGeo.translate(0, 4.6, 0);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true, envMapIntensity: 0.3 });
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePos.length * 2);
    crowns.castShadow = true;
    const cc = new THREE.Color();
    for (let i = 0; i < treePos.length; i++) {
      const t = treePos[i];
      dummy.position.set(t.x, baseY, t.z); dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.scale.set(t.s, t.s * (0.9 + rnd() * 0.3), t.s); dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      crowns.setMatrixAt(i * 2, dummy.matrix);
      dummy.position.set(t.x + (rnd() - 0.5) * 1.4, baseY + 1.3, t.z + (rnd() - 0.5) * 1.4);
      dummy.scale.setScalar(t.s * 0.72); dummy.updateMatrix();
      crowns.setMatrixAt(i * 2 + 1, dummy.matrix);
      cc.setHSL(0.25 + (rnd() - 0.5) * 0.06, 0.32 + rnd() * 0.16, 0.26 + rnd() * 0.12);
      crowns.setColorAt(i * 2, cc);
      crowns.setColorAt(i * 2 + 1, cc.clone().offsetHSL(0, 0, 0.04));
    }
    this.scene.add(trunks, crowns);

    // ---- Palm trees along coast ----
    const palms = [];
    for (let i = 0; i < 90; i++) {
      const a = rnd() * Math.PI * 2;
      const r = coastRadius(a) - 8 - rnd() * 16;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (terrainHeight(x, z) < 1.0) continue;
      palms.push({ x, z, y: terrainHeight(x, z), s: 0.85 + rnd() * 0.5, rot: rnd() * 6.28 });
    }
    const palmTrunk = new THREE.CylinderGeometry(0.14, 0.28, 7.5, 6);
    palmTrunk.translate(0, 3.75, 0);
    const palmTrunks = new THREE.InstancedMesh(palmTrunk, new THREE.MeshStandardMaterial({ color: 0x7a6244, roughness: 0.95 }), palms.length);
    // fronds as crossed tapered planes
    const frondGeo = new THREE.ConeGeometry(0.55, 4.6, 4);
    frondGeo.rotateZ(1.95);
    frondGeo.translate(2.1, 6.6, 0);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x3e7c43, roughness: 0.78, side: THREE.DoubleSide });
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palms.length * 7);
    let fi = 0;
    for (let i = 0; i < palms.length; i++) {
      const p = palms[i];
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.rot, 0); dummy.scale.setScalar(p.s); dummy.updateMatrix();
      palmTrunks.setMatrixAt(i, dummy.matrix);
      for (let k = 0; k < 7; k++) {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.rot + k * Math.PI * 2 / 7, (k % 2) * 0.25);
        dummy.scale.setScalar(p.s); dummy.updateMatrix();
        fronds.setMatrixAt(fi++, dummy.matrix);
      }
    }
    this.scene.add(palmTrunks, fronds);

    // ---- Traffic signal lights at intersections ----
    const signalCoords = [];
    for (const x of WORLD.roadCoords) for (const z of WORLD.roadCoords) {
      if ((WORLD.roadCoords.indexOf(x) + WORLD.roadCoords.indexOf(z)) % 2 === 0) {
        signalCoords.push({ x: x + 9.5, z: z + 9.5, phase: (x + z) % 3 });
      }
    }
    const sigPole = new THREE.CylinderGeometry(0.10, 0.12, 5.4, 5);
    sigPole.translate(0, 2.7, 0);
    const sigBox = new THREE.BoxGeometry(0.42, 1.15, 0.36);
    sigBox.translate(0, 5.1, 0);
    const sigMat = new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.6 });
    const signalPoles = new THREE.InstancedMesh(sigPole, sigMat, signalCoords.length);
    const signalBoxes = new THREE.InstancedMesh(sigBox, sigMat, signalCoords.length);
    for (let i = 0; i < signalCoords.length; i++) {
      const s = signalCoords[i];
      dummy.position.set(s.x, baseY, s.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      signalPoles.setMatrixAt(i, dummy.matrix);
      signalBoxes.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(signalPoles, signalBoxes);
    this.signalLamps = [];
    for (let i = 0; i < Math.min(24, signalCoords.length); i++) {
      const s = signalCoords[i];
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5),
          new THREE.MeshBasicMaterial({ color: 0x222222 }));
        m.position.set(s.x, baseY + 5.45 - k * 0.34, s.z + 0.20);
        this.scene.add(m);
        this.signalLamps.push({ mesh: m, phase: s.phase, idx: k });
      }
    }

    // ---- Park pond & fountain ----
    const pond = new THREE.Mesh(new THREE.CircleGeometry(9, 32),
      new THREE.MeshStandardMaterial({ color: 0x1d7a9e, roughness: 0.12, metalness: 0.35 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(-15, baseY + 0.02, -15);
    this.scene.add(pond);
    const fountain = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 0.8, 16),
      new THREE.MeshStandardMaterial({ color: 0xb4b1a8, roughness: 0.8 }));
    fountain.position.set(15, baseY + 0.4, 15);
    this.scene.add(fountain);

    // ---- Port containers & cranes ----
    const contColors = [0xc0392b, 0x2471a3, 0xd4ac0d, 0x1e8449, 0xe67e22, 0x5d6d7e];
    const contGeo = new THREE.BoxGeometry(6, 2.6, 2.5);
    const contMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.25 });
    const contPositions = [];
    for (let i = 0; i < 70; i++) {
      const x = 175 + (i % 10) * 7, z = 175 + Math.floor(i / 10) * 4.2;
      if (Math.hypot(x, z) > 400) continue;
      const stack = Math.floor(rnd() * 2);
      contPositions.push({ x, y: baseY + 1.3 + stack * 2.65, z, c: contColors[Math.floor(rnd() * contColors.length)] });
    }
    const containers = new THREE.InstancedMesh(contGeo, contMat, contPositions.length);
    containers.castShadow = true; containers.receiveShadow = true;
    for (let i = 0; i < contPositions.length; i++) {
      const p = contPositions[i];
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      containers.setMatrixAt(i, dummy.matrix);
      containers.setColorAt(i, new THREE.Color(p.c));
    }
    this.scene.add(containers);
    for (let i = 0; i < 2; i++) {
      const cx = 210 + i * 70, cz = 290;
      const craneMat = new THREE.MeshStandardMaterial({ color: 0xe8a326, roughness: 0.6, metalness: 0.3 });
      const leg1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 34, 1.4), craneMat);
      leg1.position.set(cx - 7, baseY + 17, cz);
      const leg2 = leg1.clone(); leg2.position.x = cx + 7;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(44, 1.4, 1.6), craneMat);
      beam.position.set(cx + 8, baseY + 34, cz);
      this.scene.add(leg1, leg2, beam);
      this._addCollider(cx - 8, cx + 8, cz - 2, cz + 2, baseY, baseY + 34, 'crane');
    }

    // ---- Parked cars along curbs ----
    const pCarBody = new THREE.BoxGeometry(1.85, 0.72, 4.2);
    const pCarCabin = new THREE.BoxGeometry(1.6, 0.55, 2.1);
    const carMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1c2833, roughness: 0.15, metalness: 0.3 });
    const spots = [];
    for (let i = 0; i < 90; i++) {
      const road = WORLD.roadCoords[Math.floor(rnd() * WORLD.roadCoords.length)];
      const along = (rnd() - 0.5) * 760;
      const side = rnd() < 0.5 ? 1 : -1;
      const vertical = rnd() < 0.5;
      const x = vertical ? road + side * 6.2 : along;
      const z = vertical ? along : road + side * 6.2;
      if (WORLD.roadCoords.some(v => Math.abs(along - v) < 14)) continue;
      if (Math.hypot(x, z) > 410) continue;
      spots.push({ x, z, rot: vertical ? 0 : Math.PI / 2, c: contColors[Math.floor(rnd() * contColors.length)] });
    }
    const parkedBody = new THREE.InstancedMesh(pCarBody, carMat, spots.length);
    const parkedCabin = new THREE.InstancedMesh(pCarCabin, glassMat, spots.length);
    parkedBody.castShadow = true;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      dummy.position.set(s.x, baseY + 0.55, s.z); dummy.rotation.set(0, s.rot, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      parkedBody.setMatrixAt(i, dummy.matrix);
      dummy.position.set(s.x, baseY + 1.15, s.z - 0.2); dummy.updateMatrix();
      parkedCabin.setMatrixAt(i, dummy.matrix);
      parkedBody.setColorAt(i, new THREE.Color(s.c));
      this._addCollider(s.x - 2.4, s.x + 2.4, s.z - 2.4, s.z + 2.4, baseY, baseY + 1.5, 'parked');
    }
    this.scene.add(parkedBody, parkedCabin);

    // ---- Billboards ----
    const bbCanvas = document.createElement('canvas');
    bbCanvas.width = 512; bbCanvas.height = 256;
    const bctx = bbCanvas.getContext('2d');
    const gr = bctx.createLinearGradient(0, 0, 512, 256);
    gr.addColorStop(0, '#0f172a'); gr.addColorStop(1, '#1e3a5f');
    bctx.fillStyle = gr; bctx.fillRect(0, 0, 512, 256);
    bctx.fillStyle = '#38bdf8'; bctx.font = 'bold 64px sans-serif'; bctx.textAlign = 'center';
    bctx.fillText('COASTAL', 256, 100);
    bctx.fillStyle = '#f8fafc'; bctx.font = 'bold 44px sans-serif';
    bctx.fillText('GRAND PRIX', 256, 165);
    bctx.fillStyle = '#f59e0b'; bctx.font = '24px sans-serif';
    bctx.fillText('OPEN WORLD  •  DRIVE FREE', 256, 215);
    const bbTex = new THREE.CanvasTexture(bbCanvas);
    bbTex.colorSpace = THREE.SRGBColorSpace;
    const bbMat = new THREE.MeshStandardMaterial({ map: bbTex, emissiveMap: bbTex, emissive: 0xffffff, emissiveIntensity: 0.2, side: THREE.DoubleSide });
    for (const [bx, bz, rot] of [[-50, -205, 0], [150, 50, Math.PI / 2], [-250, 150, 0]]) {
      const board = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), bbMat);
      board.position.set(bx, baseY + 11, bz);
      board.rotation.y = rot;
      this.scene.add(board);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), new THREE.MeshStandardMaterial({ color: 0x555b60 }));
      post.position.set(bx, baseY + 4, bz);
      this.scene.add(post);
      this._addCollider(bx - 1, bx + 1, bz - 1, bz + 1, baseY, baseY + 8, 'pole');
    }
  }

  _buildCheckpoints() {
    // Scenic route through downtown, beach, port, suburbs
    const route = [
      [50, 150, Math.PI], [50, 50, Math.PI], [-50, 50, Math.PI / 2], [-150, 50, Math.PI / 2],
      [-250, -50, 0], [-150, -150, -Math.PI / 2], [-50, -250, 0], [50, -150, Math.PI],
      [150, -50, -Math.PI / 2], [250, 50, 0], [250, 150, Math.PI], [150, 250, -Math.PI / 2],
    ];
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.2, roughness: 0.25, metalness: 0.4,
      transparent: true, opacity: 0.85,
    });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.35 });
    for (let i = 0; i < route.length; i++) {
      const [x, z, rot] = route[i];
      const g = new THREE.Group();
      g.position.set(x, WORLD.cityGround, z);
      g.rotation.y = rot;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.22, 8, 28, Math.PI), archMat);
      ring.position.y = 1.0;
      g.add(ring);
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.4, 8), pillarMat);
        p.position.set(s * 7.2, 0.7, 0);
        g.add(p);
      }
      g.visible = false;
      this.scene.add(g);
      this.checkpoints.push({ x, z, rot, group: g, idx: i });
    }
    this.activeCheckpoint = 0;
    this.checkpoints[0].group.visible = true;
  }

  showCheckpoint(idx) {
    for (const c of this.checkpoints) c.group.visible = false;
    this.activeCheckpoint = idx % this.checkpoints.length;
    this.checkpoints[this.activeCheckpoint].group.visible = true;
  }

  _buildRain() {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 90;
      positions[i * 3 + 1] = Math.random() * 50;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xcfe8ff, size: 0.22, transparent: true, opacity: 0.55, depthWrite: false });
    this.rain = new THREE.Points(geo, mat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  setTime(hour) {
    this.time = ((hour % 24) + 24) % 24;
    const h = this.time;
    // sun elevation: sunrise ~6, noon 12, sunset ~18
    const ang = (h - 6) / 12 * Math.PI;
    const elev = Math.sin(ang);
    const azim = (h - 6) / 12 * Math.PI - Math.PI / 2;
    const sunDir = new THREE.Vector3(Math.cos(azim) * Math.cos(ang * 0.5), elev, Math.sin(azim) * Math.cos(ang * 0.5)).normalize();
    if (Math.abs(sunDir.y) < 0.02) sunDir.y = sunDir.y >= 0 ? 0.02 : -0.02;
    sunDir.normalize();
    this.skyUniforms.uSunDir.value.copy(sunDir);
    this.oceanUniforms.uSunDir.value.copy(sunDir);

    const day = smooth(-0.08, 0.20, elev);
    const sunset = Math.exp(-Math.pow((elev - 0.02) / 0.17, 2));
    const night = 1 - smooth(-0.16, 0.06, elev);
    this.skyUniforms.uNight.value = night;
    this.skyUniforms.uSunset.value = sunset;
    this.oceanUniforms.uNight.value = night;

    const zenithDay = new THREE.Color(0x1a5fa8), zenithNight = new THREE.Color(0x050a1c), zenithSet = new THREE.Color(0x28406e);
    const horizDay = new THREE.Color(0xa6d2f0), horizNight = new THREE.Color(0x101a33), horizSet = new THREE.Color(0xf08954);
    const zenith = zenithNight.clone().lerp(zenithDay, day).lerp(zenithSet, sunset * 0.5);
    const horizon = horizNight.clone().lerp(horizDay, day).lerp(horizSet, sunset * 0.85);
    const sunCol = new THREE.Color(0xfff1d2).lerp(new THREE.Color(0xff7b3a), sunset * 0.85);
    this.skyUniforms.uZenith.value.copy(zenith);
    this.skyUniforms.uHorizon.value.copy(horizon);
    this.skyUniforms.uSunColor.value.copy(sunCol);
    this.skyUniforms.uGround.value.copy(horizon).multiplyScalar(0.42);
    this.oceanUniforms.uSunColor.value.copy(sunCol);
    this.oceanUniforms.uSkyColor.value.copy(horizon).lerp(zenith, 0.25);
    this.oceanUniforms.uDeep.value.setHex(0x082a44).lerp(new THREE.Color(0x030a18), night);
    this.oceanUniforms.uShallow.value.setHex(0x1a8aa0).lerp(new THREE.Color(0x0a2638), night);

    const overcast = this.weather === 'rain' ? 0.45 : this.weather === 'fog' ? 0.65 : 0;
    this.skyUniforms.uClouds.value = 0.62 + overcast;
    const sunIntensity = (3.1 * day + 0.55 * sunset) * (1 - overcast * 0.7);
    this.sun.intensity = sunIntensity;
    this.sun.color.copy(sunCol);
    this.sun.position.copy(sunDir).multiplyScalar(260);
    this.hemi.intensity = (1.05 * day + 0.28 + sunset * 0.35) * (1 - overcast * 0.25);
    this.hemi.color.copy(horizon).lerp(new THREE.Color(0xffffff), 0.3);
    this.ambient.intensity = 0.22 + night * 0.14 + sunset * 0.12;

    // fog matches horizon
    const fogCol = horizon.clone().multiplyScalar(1 - overcast * 0.18);
    this.scene.fog = new THREE.FogExp2(fogCol, 0.00055 + overcast * 0.0016 + night * 0.00035);

    // night emissives
    const glow = smooth(0.05, 0.55, night);
    for (const m of this.facadeMats) m.emissiveIntensity = glow * 0.95;
    this.bulbMat.emissiveIntensity = glow * 3.0;
    this.lampGlowMat.opacity = glow * 0.75;
    for (const l of this.lampLights) l.intensity = glow * 28;

    const wet = this.weather === 'rain' ? 0.45 : 1.0;
    this.cityGroundMat.roughness = 0.88 * wet;
    this.cityGroundMat.metalness = this.weather === 'rain' ? 0.22 : 0.02;
  }

  setWeather(w) {
    this.weather = w;
    this.rain.visible = w === 'rain';
    this.setTime(this.time);
  }

  update(dt, elapsed, focus) {
    this.skyUniforms.uTime.value = elapsed;
    this.oceanUniforms.uTime.value = elapsed;
    if (this.autoCycle) this.setTime(this.time + dt * this.cycleSpeed);

    // keep sky centered on camera focus
    this.sky.position.set(focus.x, 0, focus.z);
    this.ocean.position.x = 0; this.ocean.position.z = 0;

    // shadow frustum follows car
    const sx = Math.round(focus.x / 4) * 4, sz = Math.round(focus.z / 4) * 4;
    this.sun.target.position.set(sx, WORLD.cityGround, sz);
    this.sun.position.set(sx + this.skyUniforms.uSunDir.value.x * 260,
      Math.max(35, this.skyUniforms.uSunDir.value.y * 260),
      sz + this.skyUniforms.uSunDir.value.z * 260);

    // nearest street lamps get point lights
    const nearest = [];
    if (this.skyUniforms.uNight.value > 0.25) {
      for (let i = 0; i < this.lampPositions.length; i++) {
        const p = this.lampPositions[i];
        const d2 = (p.x - focus.x) ** 2 + (p.z - focus.z) ** 2;
        if (d2 < 3200) nearest.push({ d2, p });
      }
      nearest.sort((a, b) => a.d2 - b.d2);
    }
    for (let i = 0; i < this.lampLights.length; i++) {
      const l = this.lampLights[i];
      if (nearest[i]) l.position.copy(nearest[i].p);
      else l.position.set(0, -100, 0);
    }

    // traffic lights cycle
    const phase = Math.floor(elapsed / 8) % 3;
    for (const s of this.signalLamps) {
      const on = (s.phase + phase) % 3 === s.idx;
      const col = s.idx === 0 ? 0xff3b30 : s.idx === 1 ? 0xffcc00 : 0x22c55e;
      s.mesh.material.color.setHex(on ? col : 0x1b2026);
    }

    // animated checkpoint ring
    const cp = this.checkpoints[this.activeCheckpoint];
    if (cp) cp.group.position.y = WORLD.cityGround + Math.sin(elapsed * 2.5) * 0.25;

    // rain follows focus
    if (this.rain.visible) {
      this.rain.position.set(focus.x, 0, focus.z);
      const pos = this.rain.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 38;
        if (y < 0) y += 50;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
  }
}
