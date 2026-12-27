import * as THREE from '../lib/three.module.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function rand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function grain(ctx, w, h, amount, rnd) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

// Full city ground: sidewalks, distinguished blocks, asphalt roads, markings, crosswalks.
export function createCityGroundTexture(W) {
  const S = 2048;
  const [c, ctx] = makeCanvas(S, S);
  const rnd = rand(1337);
  const span = W.cityHalf + 50; // -450..450
  const px = (m) => (m + span) / (span * 2) * S;

  ctx.fillStyle = '#8a8f8a';
  ctx.fillRect(0, 0, S, S);

  const rc = W.roadCoords;
  const rw = W.roadWidth;
  const edges = [-span, ...rc.map(v => v + rw / 2), ...rc.slice().reverse().map(v => v - rw / 2), span];

  // Draw each block between roads
  for (let ix = 0; ix < rc.length + 1; ix++) {
    for (let iz = 0; iz < rc.length + 1; iz++) {
      const x0 = ix === 0 ? -span : rc[ix - 1] + rw / 2;
      const x1 = ix === rc.length ? span : rc[ix] - rw / 2;
      const z0 = iz === 0 ? -span : rc[iz - 1] + rw / 2;
      const z1 = iz === rc.length ? span : rc[iz] - rw / 2;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const X = px(x0), Y = px(z0), BW = px(x1) - px(x0), BH = px(z1) - px(z0);

      let base = '#9d9e98';
      if (Math.abs(cx) < 160 && Math.abs(cz) < 160) base = '#8d949b';   // downtown plaza concrete
      else if (cx < -120 && cz < -100) base = '#a99986';                // old town warm stone
      else if (cx > 120 && cz > 120) base = '#838782';                  // port
      else if (cz > 180) base = '#b7ac8c';                              // beach sand-adjacent
      else if (cx > 60 && cz < -120) base = '#8ba485';                  // suburbs lawn
      else if (cx < -120 && cz > 80) base = '#8ba485';

      ctx.fillStyle = base;
      ctx.fillRect(X, Y, BW, BH);

      // subtle paving grid
      ctx.strokeStyle = 'rgba(0,0,0,0.055)';
      ctx.lineWidth = 1;
      const st = Math.max(6, BW / 12);
      for (let a = X; a < X + BW; a += st) { ctx.beginPath(); ctx.moveTo(a, Y); ctx.lineTo(a, Y + BH); ctx.stroke(); }
      for (let b = Y; b < Y + BH; b += st) { ctx.beginPath(); ctx.moveTo(X, b); ctx.lineTo(X + BW, b); ctx.stroke(); }

      // curb border
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 3;
      ctx.strokeRect(X + 1.5, Y + 1.5, BW - 3, BH - 3);
    }
  }

  // Central park block (x -50..50, z -50..50) -> grass with paths
  {
    const X = px(-50 + rw / 2), Y = px(-50 + rw / 2), BW = px(50 - rw / 2) - X, BH = BW;
    ctx.fillStyle = '#4f8349'; ctx.fillRect(X, Y, BW, BH);
    ctx.strokeStyle = '#c9c2ad'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(X, Y + BH / 2); ctx.lineTo(X + BW, Y + BH / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X + BW / 2, Y); ctx.lineTo(X + BW / 2, Y + BH); ctx.stroke();
    ctx.fillStyle = '#69a9c9';
    ctx.beginPath(); ctx.ellipse(X + BW * 0.30, Y + BH * 0.30, BW * 0.14, BH * 0.11, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Asphalt roads
  ctx.fillStyle = '#2c2f34';
  for (const v of rc) {
    ctx.fillRect(px(v - rw / 2), px(-span), px(v + rw / 2) - px(v - rw / 2), S);
    ctx.fillRect(px(-span), px(v - rw / 2), S, px(v + rw / 2) - px(v - rw / 2));
  }
  grain(ctx, S, S, 16, rnd);

  // Edge lines
  ctx.strokeStyle = 'rgba(235,238,240,0.72)';
  ctx.lineWidth = 2.5;
  for (const v of rc) {
    for (const off of [-rw / 2 + 1.1, rw / 2 - 1.1]) {
      for (let seg = 0; seg < rc.length; seg++) {
        const a = rc[seg] + rw / 2 + 2, b = rc[seg + 1] - rw / 2 - 2;
        ctx.beginPath(); ctx.moveTo(px(v + off), px(a)); ctx.lineTo(px(v + off), px(b)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px(a), px(v + off)); ctx.lineTo(px(b), px(v + off)); ctx.stroke();
      }
    }
  }

  // Center dashed lines + intersections
  for (const v of rc) {
    const main = (v === -50 || v === 50);
    ctx.strokeStyle = main ? 'rgba(245,195,65,0.9)' : 'rgba(240,240,235,0.8)';
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 16]);
    for (let seg = 0; seg < rc.length; seg++) {
      const a = rc[seg] + rw / 2 + 6, b = rc[seg + 1] - rw / 2 - 6;
      ctx.beginPath(); ctx.moveTo(px(v), px(a)); ctx.lineTo(px(v), px(b)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px(a), px(v)); ctx.lineTo(px(b), px(v)); ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // Crosswalks at intersections
  ctx.fillStyle = 'rgba(238,240,240,0.78)';
  for (const x of rc) for (const z of rc) {
    for (let k = -2; k <= 2; k++) {
      const off = k * 2.4;
      ctx.fillRect(px(x + off - 0.6), px(z - rw / 2 - 4), px(1.2) - px(0), px(3.2) - px(0));
      ctx.fillRect(px(x + off - 0.6), px(z + rw / 2 + 0.8), px(1.2) - px(0), px(3.2) - px(0));
      ctx.fillRect(px(x - rw / 2 - 4), px(z + off - 0.6), px(3.2) - px(0), px(1.2) - px(0));
      ctx.fillRect(px(x + rw / 2 + 0.8), px(z + off - 0.6), px(3.2) - px(0), px(1.2) - px(0));
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Building facade: diffuse + emissive window map (windows light up at night)
export function createFacadeTextures(style, seed) {
  const W = 256, H = 512;
  const [cd, ctx] = makeCanvas(W, H);
  const [ce, ectx] = makeCanvas(W, H);
  const rnd = rand(seed);

  const palettes = {
    glass:   { wall: '#60758a', frame: '#36424f', win: '#527e9e', glow: '#ffe1ad' },
    office:  { wall: '#8d97a0', frame: '#5c646c', win: '#52768c', glow: '#ffe6b8' },
    brick:   { wall: '#b87a62', frame: '#855542', win: '#4a6375', glow: '#ffd79a' },
    cream:   { wall: '#e2d4bb', frame: '#ad9d85', win: '#567186', glow: '#ffe2ad' },
    concrete:{ wall: '#a2a9ad', frame: '#737b80', win: '#4b6475', glow: '#ffe4b8' },
    industrial:{ wall: '#a69f92', frame: '#726c62', win: '#3d525f', glow: '#ffd69a' },
    house:   { wall: '#eadcca', frame: '#a3917a', win: '#4d6c82', glow: '#ffdfa4' },
    resort:  { wall: '#f2eadc', frame: '#c9bda9', win: '#5c829c', glow: '#ffe4b4' },
  };
  const p = palettes[style] || palettes.office;
  ctx.fillStyle = p.wall; ctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000000'; ectx.fillRect(0, 0, W, H);

  const cols = style === 'house' ? 4 : style === 'industrial' ? 5 : 8;
  const rows = style === 'house' ? 8 : 20;
  const cw = W / cols, ch = H / rows;

  // horizontal floor bands
  ctx.fillStyle = p.frame;
  for (let r = 1; r < rows; r++) ctx.fillRect(0, r * ch - 2, W, 3);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + cw * 0.14, y = r * ch + ch * 0.16;
      const w = cw * 0.72, h = ch * 0.66;
      // window frame
      ctx.fillStyle = p.frame;
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      // glass gradient (sky reflection)
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#8fb4d0');
      g.addColorStop(0.45, p.win);
      g.addColorStop(1, '#2e4353');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      // mullion
      ctx.fillStyle = p.frame;
      ctx.fillRect(x + w / 2 - 1, y, 2, h);
      // random lit window
      if (rnd() < (style === 'industrial' ? 0.18 : 0.30)) {
        const lit = rnd() < 0.25 ? '#fff0c2' : p.glow;
        ectx.fillStyle = lit;
        ectx.globalAlpha = 0.55 + rnd() * 0.45;
        ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
        ectx.globalAlpha = 1;
      }
    }
  }
  grain(ctx, W, H, 10, rnd);

  const d = new THREE.CanvasTexture(cd);
  d.colorSpace = THREE.SRGBColorSpace;
  d.wrapS = d.wrapT = THREE.RepeatWrapping;
  d.anisotropy = 4;
  const e = new THREE.CanvasTexture(ce);
  e.colorSpace = THREE.SRGBColorSpace;
  e.wrapS = e.wrapT = THREE.RepeatWrapping;
  return { map: d, emissiveMap: e };
}

export function createNoiseTexture(size = 256, seed = 99) {
  const [c, ctx] = makeCanvas(size, size);
  const rnd = rand(seed);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 60 + rnd() * 140;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createGlowSprite(color = '#ffdca8') {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, color);
  g.addColorStop(0.25, color + 'aa');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createLicensePlate(text = 'PRCH 01') {
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#f2f4f6'; ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#1b2840'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#1b2840';
  ctx.font = 'bold 38px monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
