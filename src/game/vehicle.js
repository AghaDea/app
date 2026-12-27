import * as THREE from '../lib/three.module.js';
import { WORLD } from './config.js';
import { terrainHeight, terrainNormal } from './world.js';
import { createGlowSprite, createLicensePlate } from './textures.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const pacejka = (x, B, C, E) => {
  const bx = B * x;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
};

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(),
      _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3(), _q = new THREE.Quaternion();

// ------------------------------ Visual car builder ------------------------------
// Profile parameters: lower body stops at the beltline so the glass cabin sits on
// top and remains visible from every angle (unlike a single extruded block).
const STYLE_PROFILES = {
  coupe:     { belt: 0.86, deck: 0.80, hood: 0.80, front: 0.64, rear: 0.70, cabR: 0.62, cabF: 0.48, roofR: 0.28, roofF: 0.16, roof: 1.00 },
  supercar:  { belt: 0.74, deck: 0.80, hood: 0.58, front: 0.48, rear: 0.68, cabR: 0.54, cabF: 0.56, roofR: 0.12, roofF: 0.22, roof: 1.00 },
  muscle:    { belt: 0.96, deck: 0.94, hood: 0.92, front: 0.82, rear: 0.86, cabR: 0.54, cabF: 0.32, roofR: 0.38, roofF: 0.10, roof: 1.00 },
  suv:       { belt: 1.18, deck: 1.20, hood: 1.12, front: 1.04, rear: 1.14, cabR: 0.90, cabF: 0.54, roofR: 0.84, roofF: 0.22, roof: 1.00 },
  sedan:     { belt: 0.94, deck: 0.96, hood: 0.86, front: 0.74, rear: 0.84, cabR: 0.72, cabF: 0.50, roofR: 0.40, roofF: 0.16, roof: 1.00 },
  roadster:  { belt: 0.78, deck: 0.76, hood: 0.70, front: 0.54, rear: 0.66, cabR: 0.20, cabF: 0.44, roofR: 0.18, roofF: 0.40, roof: 1.00 },
  classic:   { belt: 0.88, deck: 0.84, hood: 0.86, front: 0.68, rear: 0.74, cabR: 0.38, cabF: 0.32, roofR: 0.28, roofF: 0.10, roof: 1.00 },
  drift:     { belt: 0.84, deck: 0.80, hood: 0.78, front: 0.62, rear: 0.68, cabR: 0.60, cabF: 0.50, roofR: 0.24, roofF: 0.16, roof: 1.00 },
};

function polyShape(pts) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
}

function bodyProfile(style, L, H, g) {
  const p = STYLE_PROFILES[style] || STYLE_PROFILES.coupe;
  const hl = L / 2, y = v => g + v;
  return polyShape([
    [-hl, y(0.18)], [-hl, y(p.rear)], [-hl * 0.84, y(p.deck)],
    [-hl * p.cabR, y(p.belt)], [hl * p.cabF, y(p.belt)],
    [hl * 0.80, y(p.hood)], [hl, y(p.front)], [hl, y(0.18)],
  ]);
}

function greenhouseProfile(style, L, H, g) {
  const p = STYLE_PROFILES[style] || STYLE_PROFILES.coupe;
  const hl = L / 2, y = v => g + v, top = y(H * p.roof);
  return polyShape([
    [-hl * p.cabR, y(p.belt - 0.02)], [-hl * p.roofR, top - 0.03],
    [hl * p.roofF, top - 0.03], [hl * p.cabF, y(p.belt - 0.02)],
  ]);
}

function extrudeAlongX(shape, width, bevel = 0.04) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 3, curveSegments: 8,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function makeWheel(radius, width, rimStyle = 0) {
  const g = new THREE.Group();
  const spinGroup = new THREE.Group();
  g.userData.spinGroup = spinGroup;
  g.add(spinGroup);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.92, metalness: 0.02 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.20, metalness: 0.85, envMapIntensity: 1.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.5, metalness: 0.6 });

  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 22, 1), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  spinGroup.add(tire);

  // rounded sidewalls
  for (const s of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.90, radius * 0.08, 6, 20), tireMat);
    sw.rotation.y = Math.PI / 2;
    sw.position.x = s * width * 0.46;
    spinGroup.add(sw);
  }

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width * 0.82, 16), darkMat);
  rim.rotation.z = Math.PI / 2;
  spinGroup.add(rim);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.60, radius * 0.60, 0.02, 16), rimMat);
  face.rotation.z = Math.PI / 2;
  face.position.x = width * 0.40;
  spinGroup.add(face);
  const face2 = face.clone(); face2.position.x = -width * 0.40; spinGroup.add(face2);

  const spokes = rimStyle === 1 ? 10 : 5;
  for (let i = 0; i < spokes; i++) {
    const a = i * Math.PI * 2 / spokes;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, radius * 0.10, radius * 0.56), rimMat);
    spoke.position.set(0, Math.cos(a) * radius * 0.30, Math.sin(a) * radius * 0.30);
    spoke.rotation.x = -a;
    spinGroup.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.14, radius * 0.14, width * 0.95, 10), rimMat);
  hub.rotation.z = Math.PI / 2;
  spinGroup.add(hub);

  // static brake caliper
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.28, radius * 0.28, radius * 0.22),
    new THREE.MeshStandardMaterial({ color: 0xd92b2b, metalness: 0.5, roughness: 0.35 }));
  caliper.position.set(0, radius * 0.35, -radius * 0.28);
  g.add(caliper);
  return g;
}

export function buildCarVisual(spec, paintHex, isPlayer = false) {
  const root = new THREE.Group();
  const L = spec.dims.length, W = spec.dims.width, H = spec.dims.height;
  const g = -spec.cgHeight + 0.09;
  const paint = new THREE.MeshPhysicalMaterial({
    color: paintHex, metalness: 0.45, roughness: 0.20, clearcoat: 1.0, clearcoatRoughness: 0.06,
    envMapIntensity: 1.6,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x2a455c, metalness: 0.18, roughness: 0.07, transparent: true, opacity: 0.72,
    clearcoat: 1.0, side: THREE.DoubleSide, envMapIntensity: 1.1,
  });
  const trim = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.65, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd0d6dd, roughness: 0.16, metalness: 0.95 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xeef7ff, emissive: 0xdceeff, emissiveIntensity: 0.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x991519, emissive: 0xff1a1a, emissiveIntensity: 0.4 });

  // main body
  const body = new THREE.Mesh(extrudeAlongX(bodyProfile(spec.bodyStyle, L, H, g), W - 0.14, 0.08), paint);
  body.castShadow = true; body.receiveShadow = true;
  root.add(body);

  // glass greenhouse
  const gh = new THREE.Mesh(extrudeAlongX(greenhouseProfile(spec.bodyStyle, L, H, g), W - 0.30, 0.02), glass);
  root.add(gh);

  // roof panel (body color) for closed cars
  if (spec.bodyStyle !== 'roadster') {
    const p = STYLE_PROFILES[spec.bodyStyle] || STYLE_PROFILES.coupe;
    const rz = (p.roofF - p.roofR) * L / 4;
    const rl = (p.roofF + p.roofR) * L / 2 + 0.04;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W - 0.32, 0.055, rl), paint);
    roof.position.set(0, g + H * p.roof, rz);
    roof.castShadow = true;
    root.add(roof);
  }

  // lower skirt / splitter / diffuser
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.12, L * 0.92), trim);
  skirt.position.set(0, g + 0.16, 0);
  root.add(skirt);
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.06, 0.30), trim);
  splitter.position.set(0, g + 0.14, L / 2 - 0.04);
  root.add(splitter);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(W - 0.14, 0.22, 0.26), trim);
  diffuser.position.set(0, g + 0.22, -L / 2 + 0.08);
  root.add(diffuser);

  // grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.46, 0.22, 0.06), trim);
  grille.position.set(0, g + 0.46, L / 2 + 0.055);
  root.add(grille);
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(W * 0.44, 0.02, 0.07), chrome);
    slat.position.set(0, g + 0.40 + i * 0.06, L / 2 + 0.075);
    root.add(slat);
  }

  // headlights & taillights
  const prof = STYLE_PROFILES[spec.bodyStyle] || STYLE_PROFILES.coupe;
  const hlY = g + prof.front - 0.12;
  const tlY = g + prof.rear - 0.12;
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.08), headMat);
    hl.position.set(s * (W / 2 - 0.32), hlY, L / 2 + 0.06);
    root.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.08), tailMat);
    tl.position.set(s * (W / 2 - 0.32), tlY, -L / 2 - 0.06);
    root.add(tl);
    // mirror
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.10, 0.14), paint);
    mirror.position.set(s * (W / 2 + 0.08), g + (spec.bodyStyle === 'suv' ? 1.2 : 0.92), L * 0.12);
    root.add(mirror);
  }
  const glowTex = createGlowSprite('#fff2d0');
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const s of [-1, 1]) {
    const sp = new THREE.Sprite(glowMat);
    sp.position.set(s * (W / 2 - 0.32), hlY, L / 2 + 0.14);
    sp.scale.set(1.6, 1.6, 1);
    root.add(sp);
  }
  const tailGlowMat = new THREE.SpriteMaterial({ map: createGlowSprite('#ff3b30'), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const s of [-1, 1]) {
    const sp = new THREE.Sprite(tailGlowMat);
    sp.position.set(s * (W / 2 - 0.32), tlY, -L / 2 - 0.14);
    sp.scale.set(1.4, 1.4, 1);
    root.add(sp);
  }

  // spoiler
  if (spec.spoiler === 'wing') {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.06, 0.30), trim);
    wing.position.set(0, g + H * 0.82, -L / 2 + 0.22);
    root.add(wing);
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.30, 0.16), trim);
      st.position.set(s * (W * 0.34), g + H * 0.72, -L / 2 + 0.22);
      root.add(st);
    }
  } else if (spec.spoiler === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, 0.07, 0.14), trim);
    lip.position.set(0, g + H * 0.76, -L / 2 + 0.06);
    root.add(lip);
  } else if (spec.spoiler === 'ducktail') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.80, 0.10, 0.20), paint);
    lip.position.set(0, g + H * 0.72, -L / 2 + 0.12);
    lip.rotation.x = -0.22;
    root.add(lip);
  } else if (spec.spoiler === 'roof') {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.06, 1.0), trim);
    rack.position.set(0, g + H + 0.08, -0.2);
    root.add(rack);
  }

  // exhaust tips
  if (spec.exhaust !== 'none') {
    const n = spec.exhaust === 'quad' ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const s = n === 4 ? (i < 2 ? -1 : 1) : (i === 0 ? -1 : 1);
      const off = n === 4 ? (i % 2 ? 0.58 : 0.42) : 0.55;
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 10), chrome);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(s * W * off, g + 0.24, -L / 2 - 0.06);
      root.add(pipe);
    }
  }

  // license plate
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.12),
    new THREE.MeshStandardMaterial({ map: createLicensePlate(spec.brand.slice(0, 3) + ' 01'), roughness: 0.5 }));
  plate.position.set(0, g + 0.40, -L / 2 - 0.08);
  plate.rotation.y = Math.PI;
  root.add(plate);

  // extra body details: rear light bar, door seams, handles, hood vents
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.045, 0.04), tailMat);
  rearBar.position.set(0, tlY, -L / 2 - 0.08);
  root.add(rearBar);
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x0c1015, roughness: 0.85 });
  for (const s of [-1, 1]) {
    // door seam lines
    for (const z of [0.48, -0.62]) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.56, 0.016), seamMat);
      seam.position.set(s * (W / 2 - 0.06), g + 0.55, z);
      root.add(seam);
    }
    const seamH = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 1.10), seamMat);
    seamH.position.set(s * (W / 2 - 0.06), g + 0.28, -0.07);
    root.add(seamH);
    // door handle
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), chrome);
    handle.position.set(s * (W / 2 + 0.015), g + 0.88, -0.32);
    root.add(handle);
    // side intake vent
    if (spec.bodyStyle === 'supercar' || spec.bodyStyle === 'coupe' || spec.bodyStyle === 'drift') {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.30), trim);
      vent.position.set(s * (W / 2 - 0.055), g + 0.50, -0.92);
      root.add(vent);
    }
  }
  for (const s of [-1, 1]) {
    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.38), trim);
    hoodVent.position.set(s * 0.42, g + (spec.bodyStyle === 'suv' ? 1.08 : 0.82), L * 0.30);
    root.add(hoodVent);
  }

  // wheel arches
  const archMat = new THREE.MeshStandardMaterial({ color: 0x0e1013, roughness: 0.9 });
  for (const ax of [-spec.wheelbase / 2, spec.wheelbase / 2]) {
    for (const s of [-1, 1]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(spec.wheelRadius * 1.14, 0.04, 5, 14, Math.PI), archMat);
      arch.rotation.y = Math.PI / 2;
      arch.position.set(s * (spec.track / 2 + 0.02), g + spec.wheelRadius, ax);
      root.add(arch);
    }
  }

  // wheels
  const wheels = [];
  for (let i = 0; i < 4; i++) {
    const w = makeWheel(spec.wheelRadius, spec.wheelWidth, spec.category === 'SUPERCAR' ? 1 : 0);
    root.add(w);
    wheels.push(w);
  }

  // player headlights (SpotLights) & boost flame
  let spots = null, flames = null;
  if (isPlayer) {
    spots = [];
    for (const s of [-1, 1]) {
      const spot = new THREE.SpotLight(0xfff0d0, 0, 120, 0.42, 0.55, 1.2);
      spot.position.set(s * (W / 2 - 0.32), hlY, L / 2 + 0.10);
      spot.target.position.set(s * 2.0, hlY - 2.0, L / 2 + 45);
      spot.castShadow = false;
      root.add(spot, spot.target);
      spots.push(spot);
    }
    flames = [];
    if (spec.exhaust !== 'none') {
      const flameMat = new THREE.MeshBasicMaterial({ color: 0x4cc9ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      for (const s of [-1, 1]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.75, 8), flameMat);
        cone.rotation.x = -Math.PI / 2;
        cone.position.set(s * W * 0.5, g + 0.24, -L / 2 - 0.42);
        cone.visible = false;
        root.add(cone);
        flames.push(cone);
      }
    }
  }

  return { root, body, paint, headMat, tailMat, glowMat, tailGlowMat, spots, flames, wheels };
}

// ------------------------------ Vehicle physics ------------------------------
export class Vehicle {
  constructor(spec, world, paintHex, isPlayer = true) {
    this.spec = spec;
    this.world = world;
    this.visual = buildCarVisual(spec, paintHex, isPlayer);
    this.mesh = this.visual.root;

    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.omega = new THREE.Vector3();

    // inertia tensor diagonal in local frame (+Z forward, +X right, +Y up)
    const m = spec.mass, { length: L, width: W, height: H } = spec.dims;
    this.invInertiaLocal = new THREE.Vector3(
      1 / (m / 12 * (L * L + H * H) * 0.85), // pitch about X
      1 / (m / 12 * (L * L + W * W) * 0.92), // yaw about Y
      1 / (m / 12 * (W * W + H * H) * 0.85), // roll about Z
    );

    this.wheels = [];
    const rest = spec.suspension.rest;
    const attachY = -spec.cgHeight + spec.wheelRadius + rest;
    const hwz = spec.wheelbase / 2, hwx = spec.track / 2;
    const wheelLocals = [
      new THREE.Vector3(-hwx, attachY, hwz),  // FL
      new THREE.Vector3( hwx, attachY, hwz),  // FR
      new THREE.Vector3(-hwx, attachY, -hwz), // RL
      new THREE.Vector3( hwx, attachY, -hwz), // RR
    ];
    for (let i = 0; i < 4; i++) {
      this.wheels.push({
        local: wheelLocals[i],
        isFront: i < 2,
        isLeft: i % 2 === 0,
        compression: 0,
        prevCompression: 0,
        springForce: 0,
        grounded: false,
        spin: 0,
        spinAngle: 0,
        steer: 0,
        slipRatio: 0,
        slipAngle: 0,
        hit: new THREE.Vector3(),
        normal: new THREE.Vector3(0, 1, 0),
        fx: 0, fy: 0,
      });
    }

    this.steerAngle = 0;
    this.gear = 1;
    this.rpm = spec.engine.idle;
    this.shiftTimer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = false;
    this.boost = false;
    this.ignition = true;
    this.lightsOn = false;
    this.abs = true;
    this.tc = false;
    this.transmission = 'auto';
    this.speed = 0;
    this.lateralG = 0;
    this.longitudinalG = 0;
    this.driftScore = 0;
    this.driftCombo = 1;
    this.odometer = 0;
    this.submergedTime = 0;
    this.lastImpact = 0;
    this.impactEvent = null;
    this.wheelInertia = 4.5;
    this.brakeBias = 0.62;
    this.fuel = 100;
  }

  placeAt(x, z, heading = 0) {
    const staticComp = this.spec.mass * WORLD.gravity / (4 * this.spec.suspension.stiffness);
    const y = terrainHeight(x, z) + this.spec.cgHeight - staticComp;
    this.pos.set(x, y, z);
    this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.steerAngle = 0;
    this.gear = 1;
    this.rpm = this.spec.engine.idle;
    this.speed = 0;
    this.lateralG = 0;
    this.longitudinalG = 0;
    this.submergedTime = 0;
    for (const w of this.wheels) { w.spin = 0; w.compression = 0; w.grounded = false; }
    this.syncVisual();
  }

  resetToRoad() {
    const p = this.world.nearestRoadPoint ? this.world.nearestRoadPoint(this.pos.x, this.pos.z) : null;
    let x = this.pos.x, z = this.pos.z, heading = 0;
    if (p) { x = p.x; z = p.z; heading = p.heading; }
    else {
      const rc = WORLD.roadCoords;
      x = rc[Math.floor(rc.length / 2)]; z = rc[Math.floor(rc.length / 2)];
    }
    this.placeAt(x, z, heading);
  }

  engineTorque(rpm) {
    const e = this.spec.engine;
    const r = clamp(rpm / e.redline, 0, 1);
    let t;
    if (e.ev) {
      t = e.maxTorque * (r < 0.62 ? 1 : Math.max(0.22, 1 - (r - 0.62) / 0.38));
    } else {
      // broad torque curve peak around 55-70% redline
      t = e.maxTorque * (0.42 + 0.58 * Math.pow(Math.sin(Math.PI * r * 0.92), 0.7));
      if (e.turbo > 0) t *= 1 + e.turbo * 0.22 * smooth(0.28, 0.52, r);
    }
    return t;
  }

  step(dt, input) {
    const spec = this.spec, e = spec.engine, sus = spec.suspension, tires = spec.tires;
    this.throttle = clamp(input.throttle || 0, 0, 1);
    this.brake = clamp(input.brake || 0, 0, 1);
    this.handbrake = !!input.handbrake;
    this.boost = !!input.boost && this.ignition && this.throttle > 0.2;
    this.abs = input.abs !== false;
    this.tc = !!input.tc;
    this.transmission = input.transmission || 'auto';

    const up = _v1.set(0, 1, 0).applyQuaternion(this.quat); // body up
    const down = _v2.copy(up).negate();
    const rayDir = up.y > 0.25 ? down : new THREE.Vector3(0, -1, 0); // fallback when rolled over
    const forward = _v3.set(0, 0, 1).applyQuaternion(this.quat);
    const speed = this.vel.length();
    this.speed = speed * 3.6;

    // --- Steering (speed sensitive, smooth) ---
    const maxSteer = lerp(spec.steerMax, spec.steerMax * 0.24, smooth(2, 62, speed));
    const targetSteer = clamp(input.steer || 0, -1, 1) * maxSteer;
    const rate = spec.steerSpeed * (0.45 + 0.55 * (1 - smooth(0, 45, speed)));
    this.steerAngle += clamp(targetSteer - this.steerAngle, -rate * dt, rate * dt);

    // --- Transmission & engine RPM ---
    const drivenWheels = this.wheels.filter(w =>
      spec.drivetrain === 'awd' || (spec.drivetrain === 'rwd' && !w.isFront) || (spec.drivetrain === 'fwd' && w.isFront));
    const avgDrivenSpin = drivenWheels.reduce((s, w) => s + w.spin, 0) / drivenWheels.length;
    const gearRatios = spec.gears;
    const gearRatio = this.gear === -1 ? gearRatios[0] * 1.05 : gearRatios[this.gear - 1];
    const totalRatio = gearRatio * spec.finalDrive;
    const wheelRPM = Math.abs(avgDrivenSpin) * 60 / (Math.PI * 2);
    const coupledRPM = wheelRPM * totalRatio;

    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (this.ignition) {
      // automatic shifting
      if (this.transmission === 'auto' && this.shiftTimer <= 0) {
        if (this.gear === 1 && this.brake > 0.25 && speed < 2.0 && input.reverse) {
          this.gear = -1; this.shiftTimer = 0.3;
        } else if (this.gear === -1 && this.throttle > 0.25 && speed < 2.0) {
          this.gear = 1; this.shiftTimer = 0.3;
        } else if (this.gear > 0) {
          if (this.gear < gearRatios.length && this.rpm > e.redline * 0.91 && this.throttle > 0.15) {
            this.gear++; this.shiftTimer = 0.22;
          } else if (this.gear > 1 && this.rpm < e.redline * (this.throttle > 0.7 ? 0.30 : 0.42)) {
            this.gear--; this.shiftTimer = 0.18;
          }
        }
      } else if (this.transmission === 'manual' && input.shiftUp) {
        if (this.gear < gearRatios.length) { this.gear++; this.shiftTimer = 0.14; }
      } else if (this.transmission === 'manual' && input.shiftDown) {
        if (this.gear > -1) { this.gear--; this.shiftTimer = 0.14; }
      }
    }

    const clutch = smooth(0, 3.5, speed);
    const throttleEff = this.gear === -1 ? Math.max(this.throttle, this.brake) : this.throttle;
    const launchRPM = e.idle + (e.redline * 0.36 - e.idle) * throttleEff;
    const targetRPM = this.ignition
      ? Math.max(e.ev ? 0 : e.idle, lerp(launchRPM, coupledRPM, clutch))
      : coupledRPM * 0.3;
    this.rpm += (targetRPM - this.rpm) * Math.min(1, dt * 14);
    this.rpm = clamp(this.rpm, 0, e.redline * 1.03);

    const boostMul = this.boost ? 1.28 : 1.0;
    const engineT = this.ignition && this.shiftTimer <= 0
      ? this.engineTorque(this.rpm) * throttleEff * boostMul
      : 0;

    // brake torque per wheel (N*m)
    const totalBrake = spec.brakeForce * spec.wheelRadius;
    const frontBrake = totalBrake * this.brakeBias * this.brake;
    const rearBrake = totalBrake * (1 - this.brakeBias) * this.brake;
    const hbTorque = this.handbrake ? spec.handbrakeForce * spec.wheelRadius * 0.55 : 0;

    // traction management: smooth torque limiter prevents endless wheelspin
    const drivenSlip = drivenWheels.reduce((s, w) => s + Math.abs(w.slipRatio), 0) / drivenWheels.length;
    const slipLimit = this.tc
      ? clamp(1 - (drivenSlip - 0.11) * 3.5, 0.30, 1)
      : clamp(1 - (drivenSlip - 0.17) * 2.6, 0.35, 1);

    // --- Accumulate forces/torques ---
    const force = new THREE.Vector3();
    const torque = new THREE.Vector3();
    const applyAt = (F, r) => {
      force.add(F);
      torque.add(_v4.copy(r).cross(F));
    };

    // gravity
    force.y -= spec.mass * WORLD.gravity;

    // aero drag + downforce
    const vnorm = speed > 0.001 ? _v4.copy(this.vel).divideScalar(speed) : _v4.set(0, 0, 0);
    const dragMag = spec.aero.drag * speed * speed;
    applyAt(_v5.copy(vnorm).multiplyScalar(-dragMag), _v4.set(0, 0, 0));
    const downforce = spec.aero.downforce * speed * speed;
    applyAt(_v5.copy(up).multiplyScalar(-downforce), _v4.set(0, 0, 0));

    // --- Suspension & tire forces ---
    let sumLongForce = 0, sumLatForce = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const attach = _v4.copy(w.local).applyQuaternion(this.quat).add(this.pos);
      // raycast along body down against terrain (3 fixed-point iterations)
      let t = (attach.y - terrainHeight(attach.x, attach.z)) / Math.max(0.25, -rayDir.y);
      t = clamp(t, 0, sus.rest + spec.wheelRadius + 0.12);
      for (let k = 0; k < 3; k++) {
        const hx = attach.x + rayDir.x * t, hz = attach.z + rayDir.z * t;
        const hy = terrainHeight(hx, hz);
        t = clamp((attach.y - hy) / Math.max(0.25, -rayDir.y), 0, sus.rest + spec.wheelRadius + 0.12);
      }
      const maxLen = sus.rest + spec.wheelRadius;
      w.grounded = t < maxLen;
      w.prevCompression = w.compression;
      w.compression = w.grounded ? clamp(sus.rest - (t - spec.wheelRadius), 0, sus.rest * 0.92) : 0;

      const rAttach = _v5.copy(attach).sub(this.pos);
      const vAttach = _v3.copy(this.omega).cross(rAttach).add(this.vel);
      const compRate = -vAttach.dot(up);
      const comp = w.compression;
      const springF = sus.stiffness * comp + (comp > 0.25 ? 35000 * (comp - 0.25) : 0);
      const dampF = clamp(sus.damping * 1.4 * Math.max(-6, Math.min(6, compRate)),
        -springF * 0.80, springF * 1.5);
      let Fs = w.grounded ? clamp(springF + dampF,
        0, sus.stiffness * sus.rest * 1.8) : 0;
      w.springForce = Fs;
      w.hit.copy(attach).addScaledVector(rayDir, t);
      if (w.grounded) terrainNormal(w.hit.x, w.hit.z, w.normal);
      else w.normal.set(0, 1, 0);
      // store for visual
      w.attachPos = attach.clone();
      w.suspLen = t - spec.wheelRadius;
    }

    // anti-roll bars (front pair 0/1, rear pair 2/3)
    for (const pair of [[0, 1], [2, 3]]) {
      const a = this.wheels[pair[0]], b = this.wheels[pair[1]];
      if (a.grounded && b.grounded) {
        const transfer = sus.antiRoll * (a.compression - b.compression);
        a.springForce = Math.max(0, a.springForce - transfer);
        b.springForce = Math.max(0, b.springForce + transfer);
      }
    }

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w.grounded) { w.fx = 0; w.fy = 0; w.slipRatio = 0; w.slipAngle = 0; continue; }
      const Fs = w.springForce;
      const r = _v4.copy(w.hit).sub(this.pos);
      const n = w.normal;
      const vContact = _v3.copy(this.omega).cross(r).add(this.vel);

      // wheel heading projected on ground plane
      const steer = w.isFront ? this.steerAngle * (w.isLeft ? 1.04 : 0.96) : 0;
      const qSteer = _q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), steer);
      const wf = _v5.set(0, 0, 1).applyQuaternion(this.quat).applyQuaternion(qSteer);
      wf.addScaledVector(n, -wf.dot(n)).normalize();
      const wr = _v2.copy(n).cross(wf).normalize();

      const vLong = vContact.dot(wf);
      const vLat = vContact.dot(wr);
      const sr = clamp((w.spin * spec.wheelRadius - vLong) / Math.max(1.2, Math.abs(vLong)), -3, 3);
      const sa = Math.atan2(vLat, Math.abs(vLong) + 0.9);
      w.slipRatio = sr; w.slipAngle = sa;

      // load sensitivity
      const mu = tires.mu * clamp(1 - 0.00010 * (Fs - 3500), 0.74, 1.16);
      let Fx = Fs * mu * pacejka(sr, tires.bLong, tires.cLong, tires.eLong);
      let Fy = -Fs * mu * pacejka(sa, tires.bLat, tires.cLat, tires.eLat);
      if (this.handbrake && !w.isFront) Fy *= 0.46;
      if (this.weatherWet) Fx *= 0.82, Fy *= 0.82;

      // friction circle
      const mag = Math.hypot(Fx, Fy), maxF = Fs * mu * 1.02;
      if (mag > maxF) { const sc = maxF / mag; Fx *= sc; Fy *= sc; }
      // rolling resistance
      Fx -= Fs * tires.rr * Math.tanh(vLong * 2);

      // low-speed damping to prevent creep/jitter
      if (speed < 0.35 && this.throttle < 0.02) {
        Fx -= vLong * 900;
        Fy -= vLat * 900;
      }

      w.fx = Fx; w.fy = Fy;
      sumLongForce += Fx * wf.dot(_v3.set(0, 0, 1).applyQuaternion(this.quat));
      sumLatForce += Fy * wr.dot(_v3.set(1, 0, 0).applyQuaternion(this.quat));
      const Ft = _v1.copy(wf).multiplyScalar(Fx).addScaledVector(wr, Fy);
      const Ftotal = _v2.copy(Ft).addScaledVector(n, Fs);
      applyAt(Ftotal, r); // suspension + tire forces at contact patch -> real weight transfer

      // --- wheel spin dynamics ---
      const driven = spec.drivetrain === 'awd' || (spec.drivetrain === 'rwd' && !w.isFront) || (spec.drivetrain === 'fwd' && w.isFront);
      let driveT = 0;
      if (driven && this.gear !== 0) {
        const ratio = this.gear === -1 ? gearRatios[0] * 1.05 : gearRatios[this.gear - 1];
        const dir = this.gear === -1 ? -1 : 1;
        const lsd = (spec.drivetrain !== 'rwd' || !w.isLeft) ? 1 : 1;
        driveT = dir * engineT * ratio * spec.finalDrive * 0.88 / drivenWheels.length * lsd * slipLimit;
      }

      let brakeT = (w.isFront ? frontBrake : rearBrake) + (!w.isFront ? hbTorque : 0);
      if (this.abs && this.brake > 0.2 && Math.abs(sr) > 0.22 && speed > 4 && !this.handbrake) brakeT *= 0.45;
      const signSpin = Math.abs(w.spin) < 0.05 ? 0 : Math.sign(w.spin);
      const netBrake = brakeT * signSpin;
      const spinAcc = (driveT - netBrake - Fx * spec.wheelRadius - w.spin * 0.12) / this.wheelInertia;
      w.spin = clamp(w.spin + spinAcc * dt, -260, 260);
      if (brakeT > 0 && Math.abs(w.spin) < 0.15 && Math.abs(driveT) < brakeT) w.spin = 0;
      w.spinAngle += w.spin * dt;
    }

    // Anti-squat / anti-dive / anti-roll geometry cancels the load-dependent
    // pitch/roll feedback loop; small throttle/steer-linked moments give realistic
    // squat, dive and body roll without runaway oscillation.
    const hCG = spec.cgHeight;
    let groundedCount = 0, hSum = 0;
    for (const w of this.wheels) if (w.grounded) { groundedCount++; hSum += this.pos.y - w.hit.y; }
    const hEff = groundedCount ? hSum / groundedCount : hCG;
    torque.add(new THREE.Vector3(
      1.0 * hEff * sumLongForce,
      0,
      -1.0 * hEff * sumLatForce,
    ).applyQuaternion(this.quat));
    // subtle visual squat under power (bounded, independent of suspension load)
    const squat = clamp(engineT * totalRatio / spec.wheelRadius, 0, spec.mass * 11) * 0.055 * hCG;
    torque.add(new THREE.Vector3(-squat, 0, 0).applyQuaternion(this.quat));

    // --- Water / buoyancy ---
    const gHeight = terrainHeight(this.pos.x, this.pos.z);
    const depth = WORLD.seaLevel - gHeight;
    if (depth > 0.3 && this.pos.y < WORLD.seaLevel + 0.8) {
      const sub = clamp(WORLD.seaLevel + 0.35 - this.pos.y, 0, 3);
      force.y += 1450 * sub * depth * 0.45;
      force.x -= this.vel.x * depth * 900;
      force.z -= this.vel.z * depth * 900;
      this.omega.multiplyScalar(1 - 2.5 * dt);
      if (sub > 0.6) this.submergedTime += dt; else this.submergedTime = 0;
    } else this.submergedTime = 0;

    // --- Integrate rigid body ---
    const R = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(this.quat));
    const e_inv = this.invInertiaLocal;
    const tLocal = torque.clone().applyMatrix3(R.clone().transpose());
    tLocal.set(tLocal.x * e_inv.x, tLocal.y * e_inv.y, tLocal.z * e_inv.z);
    const alpha = tLocal.applyMatrix3(R);
    this.vel.addScaledVector(force, dt / spec.mass);
    this.omega.addScaledVector(alpha, dt);
    // suspension damping on pitch/roll only (yaw stays tire-driven)
    const wLocal = new THREE.Vector3(this.omega.x, this.omega.y, this.omega.z).applyQuaternion(_q.copy(this.quat).invert());
    wLocal.x *= 1 - 3.4 * dt;
    wLocal.z *= 1 - 3.4 * dt;
    this.omega.copy(wLocal.applyQuaternion(this.quat));
    this.omega.multiplyScalar(1 - 0.10 * dt);
    this.pos.addScaledVector(this.vel, dt);

    const wq = new THREE.Quaternion(this.omega.x, this.omega.y, this.omega.z, 0).multiply(this.quat);
    this.quat.x += wq.x * 0.5 * dt;
    this.quat.y += wq.y * 0.5 * dt;
    this.quat.z += wq.z * 0.5 * dt;
    this.quat.w += wq.w * 0.5 * dt;
    this.quat.normalize();

    // --- Collisions ---
    this._collide(dt);

    // --- Telemetry ---
    const fDir = _v1.set(0, 0, 1).applyQuaternion(this.quat);
    const rDir = _v2.set(1, 0, 0).applyQuaternion(this.quat);
    this.longitudinalG = this.vel.dot(fDir) / 9.81;
    this.lateralG = this.vel.dot(rDir) / 9.81;
    this.odometer += speed * dt / 1000;
    if (speed > 8 && Math.abs(this.lateralG) > 0.28) {
      this.driftScore += Math.abs(this.lateralG) * speed * dt * 0.6 * this.driftCombo;
    }
  }

  _collide(dt) {
    const spec = this.spec;
    const hw = spec.dims.width / 2, hl = spec.dims.length / 2;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.quat);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quat);
    const yBot = -spec.cgHeight + 0.30;

    // chassis corners vs ground (handles rollover/bottoming)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const p = new THREE.Vector3().copy(this.pos).addScaledVector(right, sx * hw * 0.82)
        .addScaledVector(fwd, sz * hl * 0.82).addScaledVector(up, yBot);
      const gh = terrainHeight(p.x, p.z);
      if (p.y < gh + 0.03 && up.y < 0.88) {
        const pen = gh + 0.03 - p.y;
        const r = new THREE.Vector3().copy(p).sub(this.pos);
        const vp = new THREE.Vector3().copy(this.omega).cross(r).add(this.vel);
        const vn = vp.y;
        if (vn < 0) {
          const j = -vn * spec.mass * 0.45;
          this.vel.y += j / spec.mass;
          this.omega.addScaledVector(new THREE.Vector3().copy(r).cross(new THREE.Vector3(0, j, 0)), 0.00012);
        }
        this.pos.y += pen * 0.35;
        this.vel.x *= 1 - 1.5 * dt; this.vel.z *= 1 - 1.5 * dt;
      }
    }

    // building / obstacle AABB collisions
    const nearby = this.world.getCollidersNear(this.pos.x, this.pos.z, 8);
    const samplePts = [
      _v4.copy(this.pos),
      ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sz]) =>
        new THREE.Vector3().copy(this.pos).addScaledVector(right, sx * hw * 0.9).addScaledVector(fwd, sz * hl * 0.9))
    ];
    for (const c of nearby) {
      for (const p of samplePts) {
        if (p.y < c.minY || p.y > c.maxY) continue;
        const cx = clamp(p.x, c.minX, c.maxX), cz = clamp(p.z, c.minZ, c.maxZ);
        let nx = 0, nz = 0, pen = 0;
        const dx = p.x - cx, dz = p.z - cz, dist = Math.hypot(dx, dz);
        if (dist > 0.35) continue;
        if (dist > 1e-5) {
          nx = dx / dist; nz = dz / dist; pen = 0.35 - dist;
        } else {
          const dl = p.x - c.minX, dr = c.maxX - p.x, db = p.z - c.minZ, dt = c.maxZ - p.z;
          const m = Math.min(dl, dr, db, dt);
          if (m === dl) { nx = -1; pen = dl + 0.35; }
          else if (m === dr) { nx = 1; pen = dr + 0.35; }
          else if (m === db) { nz = -1; pen = db + 0.35; }
          else { nz = 1; pen = dt + 0.35; }
        }
        pen = Math.min(pen, 1.5);

        const impactSpeed = -(this.vel.x * nx + this.vel.z * nz);
        this.pos.x += nx * pen * 0.65;
        this.pos.z += nz * pen * 0.65;
        if (impactSpeed > 0) {
          const j = impactSpeed * 1.18 * spec.mass;
          this.vel.x += nx * j / spec.mass;
          this.vel.z += nz * j / spec.mass;
          this.vel.x *= 0.90; this.vel.z *= 0.90;
          const r = new THREE.Vector3().copy(p).sub(this.pos);
          const imp = new THREE.Vector3(nx * j, 0, nz * j);
          this.omega.addScaledVector(new THREE.Vector3().copy(r).cross(imp), 0.00035);
          if (impactSpeed > 2.5 && impactSpeed > this.lastImpact) {
            this.lastImpact = impactSpeed;
            this.impactEvent = { strength: clamp(impactSpeed / 25, 0, 1), tag: c.tag };
          }
        }
      }
    }
    this.lastImpact *= 0.96;
  }

  syncVisual() {
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.copy(this.quat);
    this.mesh.updateMatrixWorld();
    const wheelMeshes = this.visual.wheels;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const center = w.attachPos
        ? _v4.copy(w.attachPos).addScaledVector(_v3.set(0, -1, 0).applyQuaternion(this.quat), w.suspLen)
        : new THREE.Vector3().copy(w.local).applyQuaternion(this.quat).add(this.pos);
      // convert world wheel center into car-local space
      this.mesh.worldToLocal(center);
      wheelMeshes[i].position.copy(center);
      wheelMeshes[i].rotation.order = 'YXZ';
      wheelMeshes[i].rotation.y = w.isFront ? this.steerAngle : 0;
      wheelMeshes[i].rotation.z = 0;
      if (wheelMeshes[i].userData.spinGroup) wheelMeshes[i].userData.spinGroup.rotation.x = w.spinAngle;
    }
    // lights glow
    const on = this.lightsOn;
    this.visual.headMat.emissiveIntensity = on ? 3.2 : 0.45;
    this.visual.glowMat.opacity = on ? 0.75 : 0.06;
    this.visual.tailMat.emissiveIntensity = this.brake > 0.1 ? 3.5 : (on ? 1.6 : 0.35);
    this.visual.tailGlowMat.opacity = this.brake > 0.1 ? 0.85 : (on ? 0.35 : 0.10);
    if (this.visual.spots) for (const s of this.visual.spots) s.intensity = on ? 16 : 0;
    if (this.visual.flames) for (const f of this.visual.flames) f.visible = this.boost;
  }

  setPaint(hex) {
    this.visual.paint.color.setHex(hex);
  }
}
