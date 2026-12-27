// ふたりの部屋：3D表示だけを受け持つ。だれが何をしているかは index.html 側が決めて setState で渡す。
// キャラクター・部屋・家具はすべてこのファイルのコードで作ったオリジナル。外部のモデルや画像は使わない。
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const X0 = -4, X1 = 4, Z0 = -3.5, Z1 = 3.5, WALL = 2.9;
const C = h => new THREE.Color(h);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = s => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296);

// 居場所。p=立つ/座る位置 [x,y,z]、f=向き、via=そこへ入る手前の床の位置
export const SPOTS = {
  desk:    { label: "つくえ", p: [[-3.42, .4, 1.5], [-3.42, .4, 1.5]], f: Math.PI / 2, via: [-3.42, 2.75], pose: "type" },
  sofa:    { label: "ソファ", p: [[-.52, .43, -1.42], [.52, .43, -1.42]], f: 0, via: [[-1.5, -.75], [1.45, -.75]], pose: "read" },
  kitchen: { label: "キッチン", p: [[-2.8, 0, -2.05], [-1.95, 0, -2.3]], f: .35, pose: "coffee" },
  window:  { label: "窓ぎわ", p: [[-.42, 0, -2.75], [.42, 0, -2.75]], f: Math.PI, pose: "window" },
  kotatsu: { label: "こたつ", p: [[-.4, .06, -.02], [.4, .06, -.02]], f: 0, via: [[-1.5, -.35], [1.45, -.35]], pose: "table" },
  bed:     { label: "ベッド", p: [[2.28, .62, -2.35], [3.2, .62, -2.35]], f: 0, via: [[1.45, -1.4], [2.9, -.5]], pose: "sleep" },
  boxes:   { label: "段ボール", p: [[1.75, 0, 2.5], [2.2, 0, 1.35]], f: .5, pose: "box" },
  front:   { label: "手前", p: [[-1.45, 0, 2.95], [-.45, 0, 2.05]], f: .78, pose: "wave" },
  door:    { label: "玄関", p: [[-3.7, 0, -1.2], [-3.7, 0, -1.2]], f: -Math.PI / 2, pose: "stand" },
};
const BLOCK = [ // 家具の床面 [x0,x1,z0,z1]
  [-4, -1.45, -3.5, -2.65], [-1.15, 1.15, -2.05, -1.05], [1.72, 4, -3.5, -.95], [-.82, .82, .22, 1.3],
  [-3.15, -2.35, .65, 2.35], [-4, -3.1, .9, 2.1], [2.55, 4, 1.7, 3.5], [-1.6, -1.2, -2.05, -1.65], [3.1, 4, -.6, .35], [-4, -3.1, 2.95, 3.5],
];

/* ---------- テクスチャ ---------- */
function canvasTex(w, h, draw, rep) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); } return t;
}
function woodTex() {
  return canvasTex(1024, 1024, (g, w, h) => {
    const r = rnd(7), rows = 14, rh = h / rows, tone = ["#c99a6b", "#d2a577", "#bf8f61", "#d8ae82", "#c69468"];
    for (let i = 0; i < rows; i++) {
      let x = -r() * 300;
      while (x < w) {
        const len = 260 + r() * 260; g.fillStyle = tone[Math.floor(r() * 5)]; g.fillRect(x, i * rh, len, rh);
        g.globalAlpha = .16; g.strokeStyle = "#6d4424"; g.lineWidth = 1.2;
        for (let k = 0; k < 9; k++) { const y = i * rh + r() * rh; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + len * .3, y + r() * 6 - 3, x + len * .6, y + r() * 8 - 4, x + len, y); g.stroke(); }
        g.globalAlpha = .5; g.fillStyle = "#5e3a20"; g.fillRect(x, i * rh, 2, rh); g.globalAlpha = 1; x += len;
      }
      g.globalAlpha = .55; g.fillStyle = "#5e3a20"; g.fillRect(0, i * rh, w, 2); g.globalAlpha = 1;
    }
  });
}
function rugTex() {
  return canvasTex(768, 640, (g, w, h) => {
    g.fillStyle = "#efe3d0"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#c97b63"; g.lineWidth = 14; g.strokeRect(26, 26, w - 52, h - 52);
    g.strokeStyle = "#7f9c8c"; g.lineWidth = 5; g.strokeRect(50, 50, w - 100, h - 100);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) { // 花もよう
      const cx = 102 + x * 81, cy = 102 + y * 87; g.fillStyle = (x + y) % 2 ? "#e2b8a4" : "#a9bfae";
      for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(cx + Math.cos(k * 1.047) * 13, cy + Math.sin(k * 1.047) * 13, 9, 6, k * 1.047, 0, 7); g.fill(); }
      g.fillStyle = "#d99b4e"; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill();
    }
    g.globalAlpha = .08; for (let i = 0; i < 5000; i++) { g.fillStyle = i % 2 ? "#000" : "#fff"; g.fillRect(Math.random() * w, Math.random() * h, 3, 1); } g.globalAlpha = 1;
  });
}
function quiltTex() {
  return canvasTex(512, 512, (g, w) => {
    const n = 8, s = w / n, p = ["#b5524a", "#e9d8bd", "#4d6a77", "#d79a4a"];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = p[(x * 3 + y * 5) % 4]; g.fillRect(x * s, y * s, s, s);
      g.fillStyle = p[(x * 3 + y * 5 + 2) % 4]; g.beginPath(); g.moveTo(x * s + s / 2, y * s + 8); g.lineTo(x * s + s - 8, y * s + s / 2); g.lineTo(x * s + s / 2, y * s + s - 8); g.lineTo(x * s + 8, y * s + s / 2); g.fill();
      g.strokeStyle = "#fff6"; g.setLineDash([4, 4]); g.strokeRect(x * s + 3, y * s + 3, s - 6, s - 6);
    }
  });
}
function blanketTex() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = "#dfe5e6"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#9db4bd"; for (let i = 0; i < 8; i++) g.fillRect(0, i * 64 + 18, w, 10);
    g.fillStyle = "#e9b9a6"; for (let i = 0; i < 8; i++) g.fillRect(0, i * 64 + 36, w, 4);
  });
}
const blobTex = () => canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, "rgba(40,22,12,.75)"); r.addColorStop(.55, "rgba(40,22,12,.32)"); r.addColorStop(1, "rgba(40,22,12,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });

/* ---------- 時刻ごとの光 ---------- */
const KEY = [ // 時, 背景, 空の上, 空の下, 太陽色, 太陽強さ, 環境光, あかり
  [0, "#141625", "#0c1230", "#1f2b52", "#8fa4e8", .55, .42, 1],
  [5, "#1d2036", "#1a2350", "#4b4a78", "#8fa4e8", .5, .45, 1],
  [6.3, "#e9c9b4", "#7f9fd0", "#f6c79a", "#ffc490", 1.7, .75, .45],
  [8, "#efe6d8", "#69aee6", "#cfe9f7", "#fff0d8", 2.7, 1, 0],
  [15, "#efe6d8", "#5fa9e6", "#cfe9f7", "#fff4e2", 2.8, 1, 0],
  [16.8, "#efc9a8", "#6b7fc0", "#ffb36b", "#ffab63", 2.3, .8, .3],
  [18.2, "#3b3350", "#2b2f66", "#b8648a", "#b58ad0", .8, .52, .95],
  [19.5, "#171a2b", "#0e1535", "#27335f", "#8fa4e8", .55, .42, 1],
  [24, "#141625", "#0c1230", "#1f2b52", "#8fa4e8", .55, .42, 1],
];
function lightAt(h, wx) {
  let i = 0; while (i < KEY.length - 2 && KEY[i + 1][0] <= h) i++;
  const a = KEY[i], b = KEY[i + 1], t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1), m = k => C(a[k]).lerp(C(b[k]), t), n = k => lerp(a[k], b[k], t);
  const o = { bg: m(1), top: m(2), bot: m(3), sun: m(4), si: n(5), hi: n(6), lamp: n(7) };
  if (wx !== "sun") { const g = wx === "cloud" ? .35 : .6, day = o.si > 1 ? 1 : .4; o.si *= 1 - g * .9; o.hi *= 1 - g * .12; o.lamp = Math.max(o.lamp, wx === "cloud" ? .15 : .5);
    const gray = C(h > 6 && h < 18 ? "#aab3bd" : "#20253a"); o.top.lerp(gray, .75 * day + .15); o.bot.lerp(gray, .6 * day + .15); o.bg.lerp(C(h > 6 && h < 17.5 ? "#c9ccd0" : "#171a2b"), .5 * day); o.sun.lerp(C("#dfe7f2"), .6); }
  return o;
}

/* ---------- ふわふわの毛 ---------- */
// 同じ形を少しずつふくらませて重ね、外側ほどまばらにする。1部位1回の描画で済む
function furMesh(geo, color, tip, len, layers, freq) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 1 });
  mat.onBeforeCompile = s => {
    s.uniforms.uTip = { value: C(tip) };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aL;varying float vL;varying vec3 vP;")
      .replace("#include <begin_vertex>", `vec3 transformed=position+normal*aL*${len.toFixed(4)};transformed.y-=aL*aL*${(len * .5).toFixed(4)};vL=aL;vP=position;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying float vL;varying vec3 vP;uniform vec3 uTip;
float hs(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
vec3 q=vP*${freq.toFixed(1)};float n=hs(floor(q));vec3 f=fract(q)-.5;
if(vL>.01&&(n<vL*.92||length(f)>.72-.45*vL))discard;
diffuseColor.rgb=mix(diffuseColor.rgb*.8,uTip,clamp(vL*1.05+.12,0.,1.));`);
  };
  mat.customProgramCacheKey = () => "fur" + len + freq;
  const g = geo.clone(), m = new THREE.InstancedMesh(g, mat, layers), I = new THREE.Matrix4();
  g.setAttribute("aL", new THREE.InstancedBufferAttribute(Float32Array.from({ length: layers }, (_, i) => i / (layers - 1)), 1));
  for (let i = 0; i < layers; i++) m.setMatrixAt(i, I);
  m.receiveShadow = true; m.frustumCulled = false;
  const sh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); sh.castShadow = true; m.add(sh); // 影は芯だけ
  return m;
}
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .8, ...o });
const mesh = (g, m, p = [0, 0, 0], sh = true) => { const o = new THREE.Mesh(g, m); o.position.set(...p); o.castShadow = sh; o.receiveShadow = true; return o; };

/* ---------- キャラクター：a=ねこ、b=うさぎ ---------- */
function makeChar(w, hq) {
  const cat = w === "a", L = hq ? 12 : 7;
  const fur = cat ? ["#8d97a8", "#c2cad6"] : ["#f0d9cc", "#fffaf5"], pale = "#fbf6ee", acc = cat ? "#3b82f6" : "#ec5f8b";
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(); root.add(body);
  const prof = [[0, 0], [.2, .01], [.31, .08], [.345, .2], [.325, .34], [.26, .47], [.17, .56], [0, .6]].map(p => new THREE.Vector2(...p));
  const bg = new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(18).map(v => new THREE.Vector2(Math.max(0, v.x), v.y)), 28); bg.computeVertexNormals();
  body.add(furMesh(bg, fur[0], fur[1], .045, L, 58));
  const belly = furMesh(new THREE.SphereGeometry(.24, 20, 16).scale(.86, 1, .4), pale, "#fff", .03, Math.max(5, L - 5), 60); belly.position.set(0, .25, .235); body.add(belly);
  // 頭
  head.position.y = .72; body.add(head);
  head.add(furMesh(new THREE.SphereGeometry(.34, 30, 24).scale(1.1, .93, 1), fur[0], fur[1], .045, L, 58));
  const muz = furMesh(new THREE.SphereGeometry(.15, 18, 14).scale(1.2, .8, .7), pale, "#fff", .02, 5, 64); muz.position.set(0, -.085, .275); head.add(muz);
  const inner = std(cat ? "#e8b9b4" : "#f4b9bd", { roughness: 1 }), ears = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * (cat ? .22 : .13), cat ? .2 : .25, -.02);
    if (cat) { const g = new THREE.ConeGeometry(.125, .23, 4, 4).rotateY(Math.PI / 4).scale(1, 1, .55).translate(0, .1, 0); g.computeVertexNormals(); e.add(furMesh(g, fur[0], fur[1], .025, 6, 60)); e.add(mesh(new THREE.ConeGeometry(.07, .14, 3).scale(1, 1, .35).translate(0, .085, .055), inner, [0, 0, 0], false)); e.rotation.z = -s * .32; }
    else { const g = new THREE.CapsuleGeometry(.075, .36, 6, 14).scale(1, 1, .6).translate(0, .25, 0); e.add(furMesh(g, fur[0], fur[1], .025, 6, 60)); e.add(mesh(new THREE.CapsuleGeometry(.036, .27, 4, 10).scale(1, 1, .4).translate(0, .25, .05), inner, [0, 0, 0], false)); e.rotation.z = -s * .16; }
    head.add(e); ears.push(e);
  }
  const dark = std("#2a2430", { roughness: .25 }), eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * .145, .035, .325); e.add(mesh(new THREE.SphereGeometry(.043, 14, 12).scale(.9, 1.12, .55), dark, [0, 0, 0], false)); e.add(mesh(new THREE.SphereGeometry(.013, 8, 8), new THREE.MeshBasicMaterial({ color: "#fff" }), [.013, .02, .02], false)); head.add(e);
    const z = mesh(new THREE.TorusGeometry(.042, .009, 6, 14, Math.PI).rotateZ(Math.PI), dark, [s * .145, .045, .345], false); z.visible = false; head.add(z); eyes.push([e, z]);
    const ck = mesh(new THREE.CircleGeometry(.05, 18), new THREE.MeshBasicMaterial({ color: "#f29a9a", transparent: true, opacity: .55, depthWrite: false }), [s * .245, -.055, .305], false); ck.rotation.y = s * .62; ck.receiveShadow = false; head.add(ck);
  }
  head.add(mesh(new THREE.SphereGeometry(.026, 12, 10).scale(1.25, .85, .7), std(cat ? "#5a4450" : "#e58a92", { roughness: .4 }), [0, -.04, .395], false));
  for (const s of [-1, 1]) head.add(mesh(new THREE.TorusGeometry(.025, .006, 5, 10, Math.PI).rotateZ(Math.PI), dark, [s * .024, -.08, .392], false));
  if (cat) for (const s of [-1, 1]) for (const k of [0, 1]) { const m = mesh(new THREE.CylinderGeometry(.0035, .0035, .17, 4).rotateZ(Math.PI / 2 + s * (k * .22 - .1)), std("#f5f1ea"), [s * .23, -.07 - k * .035, .32], false); m.rotation.y = -s * .5; head.add(m); }
  // マフラー（担当の色）
  const sc = std(acc, { roughness: .95 }), scarf = mesh(new THREE.TorusGeometry(.235, .062, 10, 26).rotateX(Math.PI / 2).scale(1, .85, 1), sc, [0, .5, .01]); body.add(scarf);
  const tail = mesh(new RoundedBoxGeometry(.11, .22, .05, 3, .02), sc, [.13, .4, .27]); tail.rotation.set(-.12, .2, .12); body.add(tail);
  // しっぽ
  if (cat) { const c = new THREE.CatmullRomCurve3([[0, .1, -.27], [0, .08, -.45], [.05, .2, -.56], [.03, .38, -.55]].map(p => new THREE.Vector3(...p))); body.add(root.tailM = furMesh(new THREE.TubeGeometry(c, 16, .05, 10), fur[0], fur[1], .025, 6, 60)); }
  else { const t = furMesh(new THREE.SphereGeometry(.09, 14, 12), pale, "#fff", .04, 8, 50); t.position.set(0, .15, -.34); body.add(t); }
  // 手足
  const limb = (len, r) => furMesh(new THREE.CapsuleGeometry(r, len, 6, 14).translate(0, -len / 2, 0), fur[0], fur[1], .028, Math.max(5, L - 4), 60);
  const arms = [], legs = [];
  for (const s of [-1, 1]) {
    const a = new THREE.Group(); a.position.set(s * .27, .43, .03); a.add(limb(.2, .072)); const pw = furMesh(new THREE.SphereGeometry(.07, 12, 10), pale, "#fff", .02, 5, 60); pw.position.y = -.22; a.add(pw); body.add(a); arms.push(a);
    const l = new THREE.Group(); l.position.set(s * .155, .07, .02); l.add(limb(.07, .098)); const ft = furMesh(new THREE.SphereGeometry(.1, 14, 10).scale(1, .62, 1.35), pale, "#fff", .02, 5, 60); ft.position.set(0, -.12, .045); l.add(ft); root.add(l); legs.push(l);
  }
  // 持ちもの
  const props = {};
  const mug = new THREE.Group(); mug.add(mesh(new THREE.CylinderGeometry(.062, .055, .12, 18), std(acc, { roughness: .35 }))); mug.add(mesh(new THREE.CircleGeometry(.054, 16).rotateX(-Math.PI / 2), std("#4a2c1c"), [0, .0605, 0], false)); mug.add(mesh(new THREE.TorusGeometry(.035, .011, 6, 12), std(acc, { roughness: .35 }), [.075, 0, 0], false)); mug.position.set(0, .33, .4); body.add(props.mug = mug);
  const book = new THREE.Group(); for (const s of [-1, 1]) { const p = mesh(new RoundedBoxGeometry(.19, .012, .25, 2, .005), std("#fdf8ec"), [s * .088, .012, 0]); p.rotation.z = s * .2; const v = mesh(new RoundedBoxGeometry(.2, .012, .27, 2, .005), std(cat ? "#c97b63" : "#5f8f86"), [s * .09, -.004, 0]); v.rotation.z = s * .2; book.add(p, v); } book.position.set(0, .3, .42); book.rotation.x = .75; body.add(props.book = book);
  const bx = new THREE.Group(); bx.add(mesh(new RoundedBoxGeometry(.4, .28, .3, 2, .012), std("#c79a66"))); bx.add(mesh(new THREE.BoxGeometry(.06, .285, .305), std("#e6cfa2"), [0, 0, 0], false)); bx.position.set(0, .27, .46); body.add(props.box = bx);
  Object.values(props).forEach(p => p.visible = false);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: makeChar.blob ||= blobTex(), transparent: true, depthWrite: false, opacity: .7 })); root.add(blob);
  root.scale.setScalar(1.16);
  const o = { w, root, body, head, ears, eyes, arms, legs, props, blob, pos: new THREE.Vector3(), yaw: 0, path: [], spot: null, pose: "stand", t: Math.random() * 9, v: {}, vis: 0, act: null };
  return o;
}
// 姿勢：腕(前後x,開きz)×2、脚x、頭x、体の傾きx、上下
const POSE = {
  stand: { ax: .05, az: .28, lx: 0, hx: 0, bx: 0, y: .16 }, walk: { ax: .05, az: .25, lx: 0, hx: 0, bx: .06, y: .16 },
  type: { ax: -1.15, az: -.12, lx: -1.45, hx: .16, bx: .05, y: 0 }, read: { ax: -1.0, az: -.3, lx: -1.45, hx: .3, bx: -.08, y: 0, prop: "book" },
  coffee: { ax: -1.05, az: -.38, lx: 0, hx: .02, bx: 0, y: .16, prop: "mug" }, window: { ax: .15, az: .12, lx: 0, hx: -.12, bx: 0, y: .16 },
  table: { ax: -.95, az: -.2, lx: -1.5, hx: .06, bx: .05, y: 0, prop: "mug" }, relax: { ax: -.2, az: .4, lx: -1.45, hx: -.05, bx: -.16, y: 0 },
  sleep: { ax: -.1, az: .2, lx: 0, hx: 0, bx: 0, y: .1 }, wave: { ax: .05, az: .28, lx: 0, hx: -.1, bx: 0, y: .16 },
  cheer: { ax: -.25, az: 2.35, lx: 0, hx: -.16, bx: 0, y: .16 }, box: { ax: -1.1, az: -.12, lx: 0, hx: .04, bx: -.06, y: .16, prop: "box" },
};

/* ---------- 部屋 ---------- */
function buildRoom(scene, hq) {
  const buckets = new Map(), R = { hits: [], bulbs: [], boxes: [] };
  const put = (g, col, p = [0, 0, 0], r = [0, 0, 0], key = "matte") => { // 同じ質感は1つの形にまとめ、描画回数を減らす
    g = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(g.attributes)) if (!["position", "normal"].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)));
    const c = C(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    (buckets.get(key) || buckets.set(key, []).get(key)).push(g);
  };
  const box = (w, h, d, col, p, r, rad = .02, key) => put(new RoundedBoxGeometry(w, h, d, 3, Math.min(rad, w / 2.01, h / 2.01, d / 2.01)), col, p, r, key);
  const cyl = (a, b, h, col, p, r, key, seg = 20) => put(new THREE.CylinderGeometry(a, b, h, seg), col, p, r, key);
  const ball = (r, col, p, s = [1, 1, 1], key) => put(new THREE.SphereGeometry(r, 18, 14).scale(...s), col, p, undefined, key);
  const OAK = "#d9b288", OAKD = "#b98a5e", WAL = "#7a5238", WHITE = "#f7f2ea", IRON = "#3b3a40";
  // 床・壁
  const floor = mesh(new THREE.BoxGeometry(8, .06, 7), std("#fff", { map: woodTex(), roughness: .62 }), [0, -.03, 0], false); scene.add(floor);
  box(8.36, .34, 7.36, "#cbb59b", [-.0, -.235, 0], undefined, .05);
  const BW = "#b7c4b1", LW = "#efe2d0", win = [-1.15, 1.15, .98, 2.42];
  for (const [a, b, c, d] of [[X0 - .18, win[0], 0, WALL], [win[1], X1, 0, WALL], [win[0], win[1], 0, win[2]], [win[0], win[1], win[3], WALL]]) put(new THREE.BoxGeometry(b - a, d - c, .18), BW, [(a + b) / 2, (c + d) / 2, Z0 - .09]);
  const dz = [-1.72, -.72];
  for (const [a, b, c, d] of [[Z0, dz[0], 0, WALL], [dz[1], Z1, 0, WALL], [dz[0], dz[1], 2.12, WALL]]) put(new THREE.BoxGeometry(.18, d - c, b - a), LW, [X0 - .09, (c + d) / 2, (a + b) / 2]);
  box(8.2, .07, .2, WHITE, [-.09, WALL + .03, Z0 - .09]); box(.2, .07, 7, WHITE, [X0 - .09, WALL + .03, 0]);
  box(8, .13, .04, WHITE, [0, .065, Z0 + .02]); box(.04, .13, 1.78, WHITE, [X0 + .02, .065, -2.61]); box(.04, .13, 4.22, WHITE, [X0 + .02, .065, 1.39]);
  // 窓
  const vt = document.createElement("canvas"); vt.width = 320; vt.height = 200; R.view = vt; R.viewTex = new THREE.CanvasTexture(vt); R.viewTex.colorSpace = THREE.SRGBColorSpace;
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.44), new THREE.MeshBasicMaterial({ map: R.viewTex, toneMapped: false })); pane.position.set(0, 1.7, Z0 - .15); scene.add(pane); R.pane = pane;
  for (const x of [win[0], 0, win[1]]) box(x ? .09 : .05, 1.5, .12, WHITE, [x, 1.7, Z0 - .04]); for (const y of [win[2], win[3]]) box(2.4, .09, .12, WHITE, [0, y, Z0 - .04]); box(2.3, .04, .06, WHITE, [0, 1.95, Z0 - .06]);
  box(2.6, .06, .26, OAK, [0, .93, Z0 + .1]);
  cyl(.018, .018, 3.0, IRON, [0, 2.62, Z0 + .13], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(.5, 1.85, 30, 1), P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, Math.sin((P.getX(i) + .25) * 50) * .035); g.computeVertexNormals(); put(g, "#e8c7ae", [s * 1.36, 1.68, Z0 + .13], undefined, "cloth"); }
  // 玄関ドア
  box(.08, 2.12, .07, WHITE, [X0 + .0, 1.06, dz[0]]); box(.08, 2.12, .07, WHITE, [X0, 1.06, dz[1]]); box(.08, .08, 1.07, WHITE, [X0, 2.13, -1.22]);
  const door = new THREE.Group(); door.position.set(X0 - .04, 0, dz[0] + .03); door.add(mesh(new RoundedBoxGeometry(.07, 2.08, .94, 2, .015), std("#6f8f86", { roughness: .6 }), [0, 1.04, .47])); for (const y of [.5, 1.45]) door.add(mesh(new RoundedBoxGeometry(.02, y > 1 ? .85 : .6, .62, 2, .01), std("#83a298", { roughness: .6 }), [.035, y, .47], false)); door.add(mesh(new THREE.SphereGeometry(.04, 12, 10), std("#d9b45f", { metalness: .7, roughness: .3 }), [.07, 1.0, .85], false)); scene.add(door); R.door = door;
  put(new RoundedBoxGeometry(.75, .03, .95, 2, .012), "#a9785a", [-3.5, .016, -1.22], undefined, "cloth");
  // キッチン
  box(.82, 1.78, .74, "#eef0ee", [-3.56, .89, -3.1], undefined, .05, "gloss"); box(.76, .012, .02, "#b9bfbf", [-3.56, 1.12, -2.725]); for (const y of [.95, 1.3]) box(.025, .2, .03, "#a7adad", [-3.24, y, -2.71], undefined, .01, "gloss");
  box(1.62, .84, .7, WHITE, [-2.32, .42, -3.14], undefined, .015); box(1.7, .06, .78, OAK, [-2.32, .87, -3.11], undefined, .015);
  for (let i = 0; i < 3; i++) { box(.5, .72, .02, "#e4dccf", [-2.86 + i * .54, .44, -2.785], undefined, .01); box(.16, .02, .03, OAKD, [-2.86 + i * .54, .72, -2.765], undefined, .008); }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 11; j++) box(.143, .11, .015, (i * 7 + j * 5) % 9 === 0 ? "#cfe0dc" : "#f4f3ee", [-3.05 + j * .15, .97 + i * .118, Z0 + .012], undefined, .006, "gloss");
  box(.4, .02, .34, "#2f3136", [-2.9, .91, -3.12], undefined, .008, "gloss"); cyl(.13, .12, .13, "#c65b4b", [-2.9, .985, -3.12], undefined, "gloss"); cyl(.135, .135, .02, "#b54e40", [-2.9, 1.06, -3.12], undefined, "gloss"); ball(.022, "#f3e2c6", [-2.9, 1.09, -3.12]); box(.44, .025, .05, "#c65b4b", [-2.9, 1.02, -3.12], undefined, .01, "gloss");
  box(.24, .34, .26, "#4d6a77", [-1.82, 1.07, -3.16], undefined, .04, "gloss"); box(.2, .03, .2, "#2f3136", [-1.82, .915, -2.99], undefined, .01); cyl(.05, .045, .09, WHITE, [-1.82, .965, -2.98]); // コーヒーメーカー
  box(1.5, .05, .24, OAK, [-2.32, 1.78, Z0 + .13]); for (let i = 0; i < 5; i++) cyl(.05, .045, .1 + (i % 2) * .05, ["#e2b8a4", "#f7f2ea", "#7f9c8c", "#d99b4e", "#f7f2ea"][i], [-2.9 + i * .2, 1.86 + (i % 2) * .025, Z0 + .13], undefined, "gloss"); cyl(.07, .055, .1, "#c97b63", [-1.75, 1.855, Z0 + .13]); ball(.1, "#6f9a5f", [-1.75, 1.97, Z0 + .13], [1, .8, 1]);
  // ソファ
  const SF = "#c8795f", SF2 = "#d68d72";
  box(2.2, .26, .86, SF, [0, .25, -1.56], undefined, .08, "cloth"); box(2.2, .62, .24, SF, [0, .62, -1.93], [-.1, 0, 0], .1, "cloth"); for (const s of [-1, 1]) { box(.22, .44, .88, SF, [s * 1.06, .43, -1.56], undefined, .1, "cloth"); box(.93, .17, .7, SF2, [s * .475, .43, -1.47], undefined, .07, "cloth"); box(.9, .42, .17, SF2, [s * .47, .7, -1.78], [-.16, 0, 0], .08, "cloth"); for (const z of [-1.9, -1.22]) cyl(.03, .022, .13, WAL, [s * .98, .065, z]); }
  box(.36, .34, .13, "#f0dcb4", [-.86, .67, -1.52], [-.25, .35, .12], .06, "cloth"); box(.34, .32, .13, "#8fae9f", [.88, .66, -1.5], [-.25, -.35, -.1], .06, "cloth");
  // ラグとこたつ
  const rug = mesh(new RoundedBoxGeometry(3.3, .025, 2.7, 2, .01), std("#fff", { map: rugTex(), roughness: 1 }), [0, .013, .55], false); { const P = rug.geometry.attributes.position, U = rug.geometry.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, P.getX(i) / 3.3 + .5, .5 - P.getZ(i) / 2.7); } scene.add(rug);
  const kt = new THREE.Group(); kt.position.set(0, 0, .76); scene.add(kt); R.quilt = new THREE.Group(); kt.add(R.quilt);
  const qg = new THREE.PlaneGeometry(2.15, 1.75, 56, 46).rotateX(-Math.PI / 2), QP = qg.attributes.position; for (let i = 0; i < QP.count; i++) { const x = QP.getX(i), z = QP.getZ(i), d = Math.max(Math.abs(x) - .62, Math.abs(z) - .42, 0) / .42, a = Math.atan2(z, x); QP.setY(i, d <= 0 ? .4 : Math.max(.035, .4 - .37 * Math.pow(Math.min(d, 1), .75) + Math.sin(a * 22) * .022 * d)); } qg.computeVertexNormals();
  R.quilt.add(mesh(qg, std("#fff", { map: quiltTex(), roughness: 1, side: 2 })));
  kt.add(mesh(new RoundedBoxGeometry(1.36, .06, .96, 3, .025), std(WAL, { roughness: .45 }), [0, .45, 0])); for (const x of [-1, 1]) for (const z of [-1, 1]) kt.add(mesh(new THREE.CylinderGeometry(.035, .03, .42, 10), std(WAL), [x * .56, .21, z * .37]));
  const bowl = new THREE.Group(); bowl.position.set(.02, .48, .1); bowl.add(mesh(new THREE.CylinderGeometry(.17, .09, .08, 22), std("#6b4a35"), [0, .04, 0])); [[0, .1, 0], [.09, .09, .02], [-.08, .09, .04], [.01, .09, -.09], [.01, .165, 0]].forEach(p => { bowl.add(mesh(new THREE.SphereGeometry(.058, 14, 12).scale(1, .82, 1), std("#f0912d", { roughness: .55 }), p)); }); kt.add(bowl); // みかん
  // ベッド
  box(2.08, .22, 2.4, OAK, [2.74, .2, -2.2], undefined, .03); box(2.12, 1.05, .1, OAK, [2.74, .55, -3.42], undefined, .04); for (let i = 1; i < 6; i++) box(.02, .55, .02, OAKD, [1.74 + i * .34, .76, -3.36]);
  box(1.96, .26, 2.28, WHITE, [2.74, .42, -2.2], undefined, .09, "cloth"); for (const s of [-1, 1]) box(.78, .17, .44, s < 0 ? "#dbe5ea" : "#f6dcd6", [2.74 + s * .46, .6, -3.02], [.2, 0, 0], .08, "cloth");
  const bk = new THREE.PlaneGeometry(2.24, 1.62, 40, 30).rotateX(-Math.PI / 2), BP = bk.attributes.position; R.blanket = mesh(bk, std("#fff", { map: blanketTex(), roughness: 1, side: 2 }), [2.74, 0, -1.83]); scene.add(R.blanket);
  R.shapeBlanket = (l, r) => { for (let i = 0; i < BP.count; i++) { const x = BP.getX(i), z = BP.getZ(i), e = Math.max(Math.abs(x) - .97, 0) / .15, f = Math.max(z - .74, 0) / .1; const hump = (c, k) => k * .54 * Math.exp(-Math.pow((x - c) / .37, 4)) * clamp((.5 - z) * 1.7, 0, 1); BP.setY(i, .585 + hump(-.46, l) + hump(.46, r) + Math.sin(x * 9 + z * 5) * .008 - Math.min(1, e) * .3 - Math.min(1, f) * .3); } BP.needsUpdate = true; bk.computeVertexNormals(); }; R.shapeBlanket(0, 0);
  // つくえ
  box(.74, .05, 1.72, OAK, [-2.75, .74, 1.5], undefined, .02); for (const z of [.72, 2.28]) for (const x of [-3.05, -2.45]) cyl(.025, .02, .72, IRON, [x, .36, z]); box(.6, .42, .4, WHITE, [-2.75, .5, .92], undefined, .02); box(.02, .02, .2, OAKD, [-2.44, .55, .92]);
  box(.27, .018, .4, "#c9ccd2", [-2.86, .775, 1.5], undefined, .008, "gloss"); box(.02, .28, .42, "#c9ccd2", [-2.68, .91, 1.5], [0, 0, -.22], .008, "gloss");
  R.screen = mesh(new THREE.PlaneGeometry(.38, .24), new THREE.MeshBasicMaterial({ color: "#bfe3ff" }), [-2.693, .913, 1.5], false); R.screen.rotation.set(0, -Math.PI / 2, 0); R.screen.rotateX(-.22); scene.add(R.screen);
  box(.36, .4, .2, "#2f3136", [-2.75, .965, 2.16], undefined, .02, "gloss"); R.rgb = mesh(new THREE.TorusGeometry(.075, .012, 8, 24), new THREE.MeshBasicMaterial({ color: "#6ad1ff" }), [-2.565, .97, 2.16], false); R.rgb.rotation.y = Math.PI / 2; scene.add(R.rgb); // ゲーミングPC
  cyl(.045, .04, .1, "#ec5f8b", [-2.6, .815, 1.12], undefined, "gloss"); cyl(.04, .04, .1, "#7f9c8c", [-2.95, .815, .84]); for (let i = 0; i < 3; i++) cyl(.006, .006, .17, ["#d99b4e", "#c65b4b", "#4d6a77"][i], [-2.95 + (i - 1) * .015, .9, .84], [0, 0, (i - 1) * .16], undefined, 6);
  cyl(.24, .24, .07, "#7f9c8c", [-3.42, .4, 1.5], undefined, "cloth"); cyl(.03, .03, .32, IRON, [-3.42, .22, 1.5]); cyl(.2, .22, .03, IRON, [-3.42, .03, 1.5]); box(.07, .42, .42, "#7f9c8c", [-3.72, .72, 1.5], [0, 0, .08], .03, "cloth");
  // 左の壁：棚・カレンダー
  box(.24, .045, 1.5, OAK, [X0 + .13, 1.62, 1.6]); let z = 1.0; const bc = ["#c65b4b", "#4d6a77", "#e9d8bd", "#7f9c8c", "#d99b4e", "#5b5a78", "#e2b8a4"]; for (let i = 0; i < 9; i++) { const t = .045 + (i * 7 % 4) * .012, h = .2 + (i * 5 % 4) * .025; box(.16, h, t, bc[i % 7], [X0 + .12, 1.645 + h / 2, z + t / 2], undefined, .006); z += t + .004; }
  cyl(.075, .06, .11, WHITE, [X0 + .13, 1.7, 2.1]); for (let i = 0; i < 6; i++) ball(.055, i % 2 ? "#7ba36a" : "#5f8d55", [X0 + .16 + Math.sin(i) * .05, 1.78 - i * .05, 2.1 + Math.cos(i * 2) * .06], [.7, 1, .8]);
  R.cal = document.createElement("canvas"); R.cal.width = 256; R.cal.height = 320; R.calTex = new THREE.CanvasTexture(R.cal); R.calTex.colorSpace = THREE.SRGBColorSpace; const cp = mesh(new THREE.PlaneGeometry(.5, .62), std("#fff", { map: R.calTex, roughness: .9 }), [X0 + .012, 1.72, .15], false); cp.rotation.y = Math.PI / 2; scene.add(cp);
  // 額（ふたりの絵）
  box(.03, .5, .66, OAKD, [X0 + .02, 1.75, 2.85], undefined, .01); const fr = mesh(new THREE.PlaneGeometry(.58, .42), std("#fff", { map: canvasTex(232, 168, (g, w, h) => { g.fillStyle = "#f6e6cf"; g.fillRect(0, 0, w, h); g.fillStyle = "#a9bfae"; g.beginPath(); g.ellipse(116, 190, 170, 70, 0, 0, 7); g.fill(); g.fillStyle = "#f3b562"; g.beginPath(); g.arc(178, 44, 18, 0, 7); g.fill(); for (const [x, c, e] of [[88, "#9aa5b8", 0], [144, "#fff6ee", 1]]) { g.fillStyle = c; if (e) { g.beginPath(); g.ellipse(x - 9, 64, 6, 22, -.1, 0, 7); g.ellipse(x + 9, 64, 6, 22, .1, 0, 7); g.fill(); } else { g.beginPath(); g.moveTo(x - 24, 92); g.lineTo(x - 18, 60); g.lineTo(x - 2, 80); g.moveTo(x + 24, 92); g.lineTo(x + 18, 60); g.lineTo(x + 2, 80); g.fill(); } g.beginPath(); g.ellipse(x, 98, 26, 23, 0, 0, 7); g.ellipse(x, 140, 23, 28, 0, 0, 7); g.fill(); g.fillStyle = "#2a2430"; g.beginPath(); g.arc(x - 9, 97, 2.6, 0, 7); g.arc(x + 9, 97, 2.6, 0, 7); g.fill(); } }) }), [X0 + .037, 1.75, 2.85], false); fr.rotation.y = Math.PI / 2; scene.add(fr);
  // フロアランプ
  cyl(.15, .16, .03, IRON, [-1.4, .015, -1.85]); cyl(.016, .016, 1.5, IRON, [-1.4, .77, -1.85]); R.shade = mesh(new THREE.CylinderGeometry(.13, .22, .26, 26, 1, true), std("#f6e2bd", { side: 2, emissive: "#ffb75e", emissiveIntensity: 0, roughness: 1 }), [-1.4, 1.6, -1.85], false); scene.add(R.shade);
  // 観葉植物
  const plant = (x, z, s, seed) => { const r = rnd(seed); cyl(.21 * s, .16 * s, .32 * s, "#e9dfcf", [x, .16 * s, z]); cyl(.19 * s, .19 * s, .02, "#4f3a2a", [x, .315 * s, z]); for (let i = 0; i < 13; i++) { const a = i * 2.4, up = .5 + r() * .75, L = (.32 + r() * .22) * s, g = new THREE.SphereGeometry(1, 10, 8).scale(L * .42, .012, L); const px = x + Math.sin(a) * L * .85, pz = z + Math.cos(a) * L * .85, py = (.4 + up * .75) * s; put(g, ["#5f8d55", "#6f9a5f", "#4f7d4c"][i % 3], [px, py, pz], [-.35 + r() * .4, a, 0], "leaf"); const st = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, .3 * s, z), new THREE.Vector3(x, py, z), new THREE.Vector3(px, py, pz)), 6, .009 * s, 5); put(st, "#6b8f57"); } };
  plant(3.55, -.15, 1.05, 3); plant(-3.55, 3.12, .8, 11);
  // 電飾
  const wire = (a, b, n) => { const pts = []; for (let i = 0; i <= n * 6; i++) { const t = i / (n * 6), k = (t * 3) % 1; pts.push(new THREE.Vector3(lerp(a[0], b[0], t), 2.74 - Math.sin(k * Math.PI) * .22, lerp(a[2], b[2], t))); } put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 6, .006, 4), IRON); for (let i = 1; i < n * 2; i++) R.bulbs.push(pts[i * 3].clone().add(new THREE.Vector3(0, -.05, 0))); };
  wire([X0 + .1, 0, Z0 + .1], [X1 - .05, 0, Z0 + .1], 9); wire([X0 + .1, 0, Z0 + .1], [X0 + .1, 0, Z1 - .1], 8);
  R.bulbM = new THREE.MeshStandardMaterial({ color: "#fff3d6", emissive: "#ffc46b", emissiveIntensity: 0, roughness: .4 }); const bi = new THREE.InstancedMesh(new THREE.SphereGeometry(.035, 10, 8), R.bulbM, R.bulbs.length), M = new THREE.Matrix4(); R.bulbs.forEach((p, i) => bi.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z))); scene.add(bi);
  // 段ボール（引っ越しタスクの残り）
  [[3.35, 0, 2.95, .72, .5, .6], [2.85, 0, 2.1, .5, .4, .5], [3.55, 0, 2.15, .62, .44, .56], [3.3, .5, 2.95, .56, .4, .5], [3.55, .44, 2.15, .5, .36, .46], [2.85, .4, 2.1, .4, .3, .4], [3.3, .9, 2.95, .42, .3, .4], [3.55, .8, 2.15, .36, .28, .36]].forEach(([x, y, z, w, h, d], i) => { const g = new THREE.Group(); g.position.set(x, y + h / 2, z); g.rotation.y = (i * 37 % 11 - 5) * .025; g.add(mesh(new RoundedBoxGeometry(w, h, d, 2, .012), std(i % 2 ? "#c79a66" : "#d0a675", { roughness: .95 }))); g.add(mesh(new THREE.BoxGeometry(.07, h + .006, d + .006), std("#ead6ad", { roughness: .5 }), [0, 0, 0], false)); g.visible = false; scene.add(g); R.boxes.push(g); });
  // 鏡もち（年末年始だけ）
  R.mochi = new THREE.Group(); R.mochi.position.set(0, .96, Z0 + .11); R.mochi.add(mesh(new RoundedBoxGeometry(.24, .05, .18, 2, .01), std(OAKD), [0, .025, 0])); R.mochi.add(mesh(new THREE.SphereGeometry(.095, 18, 14).scale(1, .55, .9), std("#fffaf0"), [0, .095, 0])); R.mochi.add(mesh(new THREE.SphereGeometry(.07, 18, 14).scale(1, .55, .9), std("#fffaf0"), [0, .165, 0])); R.mochi.add(mesh(new THREE.SphereGeometry(.036, 14, 12).scale(1, .85, 1), std("#f0912d"), [0, .215, 0])); scene.add(R.mochi);
  const mats = { matte: std("#fff", { vertexColors: true, roughness: .85 }), cloth: std("#fff", { vertexColors: true, roughness: 1, side: 2 }), gloss: std("#fff", { vertexColors: true, roughness: .32 }), leaf: std("#fff", { vertexColors: true, roughness: .55, side: 2 }) };
  for (const [k, gs] of buckets) scene.add(mesh(mergeGeometries(gs), mats[k]));
  // 家具の足もとの影
  const bt = makeChar.blob ||= blobTex(); const bm = new THREE.MeshBasicMaterial({ map: bt, transparent: true, depthWrite: false, opacity: .5 }); for (const [x, z, w, d] of [[0, -1.55, 3, 1.5], [2.74, -2.15, 3, 3.2], [-2.75, 1.5, 1.4, 2.4], [-2.6, -3, 3.4, 1.4], [3.55, -.15, .9, .9], [-3.55, 3.12, .8, .8]]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), bm); b.position.set(x, .006, z); scene.add(b); }
  // タップ用の見えない箱
  const hit = (spot, w, h, d, p) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false })); m.position.set(...p); m.userData.spot = spot; scene.add(m); R.hits.push(m); };
  hit("bed", 2.2, .9, 2.5, [2.74, .45, -2.2]); hit("sofa", 2.4, .95, 1, [0, .48, -1.6]); hit("kotatsu", 1.7, .55, 1.3, [0, .28, .76]); hit("desk", 1.4, 1.3, 1.9, [-3, .65, 1.5]); hit("kitchen", 2.5, 1.9, .9, [-2.8, .95, -3.1]); hit("window", 2.4, 1.5, .3, [0, 1.7, -3.4]); hit("boxes", 1.5, 1.2, 1.7, [3.25, .6, 2.55]);
  return R;
}
function drawView(R, L, h, wx, t) { // 窓の外：低い山と町
  const c = R.view, g = c.getContext("2d"), w = c.width, H = c.height, s = o => "#" + o.getHexString(), night = h < 6 || h > 18.3, r = rnd(5);
  const gr = g.createLinearGradient(0, 0, 0, H * .8); gr.addColorStop(0, s(L.top)); gr.addColorStop(1, s(L.bot)); g.fillStyle = gr; g.fillRect(0, 0, w, H);
  if (night && wx === "sun") { g.fillStyle = "#fff"; for (let i = 0; i < 46; i++) { g.globalAlpha = .3 + r() * .7; g.fillRect(r() * w, r() * H * .55, 1.6, 1.6); } g.globalAlpha = 1; g.fillStyle = "#fdf3d0"; g.beginPath(); g.arc(238, 46, 13, 0, 7); g.fill(); g.fillStyle = s(L.top); g.beginPath(); g.arc(232, 42, 11.5, 0, 7); g.fill(); }
  if (!night && wx === "sun") { const k = clamp((h - 6) / 12, 0, 1), x = 30 + k * 260, y = 130 - Math.sin(k * Math.PI) * 100; const q = g.createRadialGradient(x, y, 4, x, y, 50); q.addColorStop(0, "#fffbe6"); q.addColorStop(.25, "#fff3c4cc"); q.addColorStop(1, "#fff3c400"); g.fillStyle = q; g.fillRect(0, 0, w, H); }
  if (wx !== "sun" || !night) { g.fillStyle = night ? "#39405a" : wx === "sun" ? "#ffffffcc" : "#dfe4e9cc"; const n = wx === "sun" ? 3 : 8; for (let i = 0; i < n; i++) { const x = (i * 97 + t * 3) % (w + 90) - 45, y = 26 + (i * 41) % 52; for (const [a, b, q] of [[0, 0, 15], [16, -6, 19], [35, 0, 14]]) { g.beginPath(); g.arc(x + a, y + b, q, 0, 7); g.fill(); } } }
  const mix = (a, k) => s(C(a).lerp(L.bot, k).multiplyScalar(night ? .4 : 1));
  g.fillStyle = mix("#6f93a0", .45); g.beginPath(); g.moveTo(0, 140); for (let x = 0; x <= w; x += 8) g.lineTo(x, 122 - Math.sin(x * .017 + 1) * 20 - Math.sin(x * .05) * 5); g.lineTo(w, H); g.lineTo(0, H); g.fill();
  g.fillStyle = mix("#6f9a6a", .2); g.beginPath(); g.moveTo(0, 150); for (let x = 0; x <= w; x += 8) g.lineTo(x, 146 - Math.sin(x * .03 + 2) * 7); g.lineTo(w, H); g.lineTo(0, H); g.fill();
  for (let i = 0; i < 17; i++) { const x = i * 20 - 6 + r() * 6, bh = 22 + r() * 40, bw = 15 + r() * 9; g.fillStyle = mix(["#d8c3a8", "#c9d2d6", "#e2cfc0", "#b8c4c9"][i % 4], .12); g.fillRect(x, H - bh, bw, bh); if (bh < 36) { g.fillStyle = mix("#9b5b4a", .1); g.beginPath(); g.moveTo(x - 3, H - bh); g.lineTo(x + bw / 2, H - bh - 10); g.lineTo(x + bw + 3, H - bh); g.fill(); } for (let y = H - bh + 6; y < H - 4; y += 9) for (let k = 0; k < 2; k++) { g.fillStyle = L.lamp > .4 && r() > .35 ? "#ffd98a" : mix("#6d7f8a", .2); g.fillRect(x + 3 + k * (bw / 2), y, 4, 4.5); } }
  if (wx === "rain") { g.strokeStyle = "#dbe8f5aa"; g.lineWidth = 1.2; g.beginPath(); for (let i = 0; i < 90; i++) { const x = (i * 53.7) % w, y = (i * 71.3 + t * 420) % (H + 20) - 10; g.moveTo(x, y); g.lineTo(x - 3, y + 13); } g.stroke(); }
  if (wx === "snow") { g.fillStyle = "#fff"; for (let i = 0; i < 80; i++) { const x = (i * 53.7 + Math.sin(t + i) * 8) % w, y = (i * 71.3 + t * 26) % (H + 6) - 3; g.beginPath(); g.arc(x, y, 1.4 + i % 3 * .6, 0, 7); g.fill(); } }
  R.viewTex.needsUpdate = true;
}

/* ---------- 経路（床の升目） ---------- */
const GS = .2, GW = 40, GH = 35, walk = (() => { const a = new Uint8Array(GW * GH); for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const x = X0 + (i + .5) * GS, z = Z0 + (j + .5) * GS, m = .2; a[j * GW + i] = x < X0 + .3 || x > X1 - .3 || z < Z0 + .3 || z > Z1 - .3 || BLOCK.some(b => x > b[0] - m && x < b[1] + m && z > b[2] - m && z < b[3] + m) ? 0 : 1; } return a; })();
function near(x, z) { let b = -1, bd = 1e9; for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (walk[j * GW + i]) { const d = (X0 + (i + .5) * GS - x) ** 2 + (Z0 + (j + .5) * GS - z) ** 2; if (d < bd) bd = d, b = j * GW + i; } return b; }
export function route(ax, az, bx, bz) {
  const s = near(ax, az), e = near(bx, bz), prev = new Int32Array(GW * GH).fill(-1), q = [s]; prev[s] = s;
  for (let h = 0; h < q.length && prev[e] < 0; h++) { const c = q[h], i = c % GW, j = (c / GW) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const ni = i + di, nj = j + dj, n = nj * GW + ni; if (ni < 0 || nj < 0 || ni >= GW || nj >= GH || !walk[n] || prev[n] >= 0 || (di && dj && !(walk[j * GW + ni] && walk[nj * GW + i]))) continue; prev[n] = c; q.push(n); } }
  if (prev[e] < 0) return [[bx, bz]]; const p = []; for (let c = e; c !== s; c = prev[c]) p.push([X0 + (c % GW + .5) * GS, Z0 + (((c / GW) | 0) + .5) * GS]); p.reverse();
  const free = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .08); for (let k = 1; k < n; k++) { const x = lerp(a[0], b[0], k / n), z = lerp(a[1], b[1], k / n); if (!walk[clamp(((z - Z0) / GS) | 0, 0, GH - 1) * GW + clamp(((x - X0) / GS) | 0, 0, GW - 1)]) return false; } return true; };
  const o = []; let c = [ax, az]; for (let k = 0; k < p.length; k++) if (k === p.length - 1 || !free(c, p[k + 1])) { o.push(p[k]); c = p[k]; } return o;
}

/* ---------- 本体 ---------- */
export function create(canvas, hooks = {}) {
  const hq = !(hooks.low), rn = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  let pr = Math.min(devicePixelRatio || 1, 1.75); rn.setPixelRatio(pr); rn.shadowMap.enabled = true; rn.shadowMap.type = THREE.PCFShadowMap; rn.toneMapping = THREE.ACESFilmicToneMapping; rn.toneMappingExposure = 1.05;
  const scene = new THREE.Scene(); scene.background = C("#efe6d8"); const pm = new THREE.PMREMGenerator(rn); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
  const cam = new THREE.PerspectiveCamera(26, 1, 1, 90), hemi = new THREE.HemisphereLight("#fff6e8", "#b58d6b", 1), sun = new THREE.DirectionalLight("#fff", 2.5); sun.castShadow = true; sun.shadow.mapSize.setScalar(hq ? 2048 : 1024); Object.assign(sun.shadow.camera, { left: -6.5, right: 6.5, top: 6, bottom: -6, near: 1, far: 30 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; sun.shadow.radius = 5; scene.add(hemi, sun);
  const lamp = new THREE.PointLight("#ffb765", 0, 7, 1.6); lamp.position.set(-1.35, 1.5, -1.5); const lamp2 = new THREE.PointLight("#ffc987", 0, 9, 1.4); lamp2.position.set(.8, 2.5, .8); const pcl = new THREE.PointLight("#9fd4ff", 0, 2.2, 2); pcl.position.set(-2.95, 1.05, 1.5); scene.add(lamp, lamp2, pcl);
  const R = buildRoom(scene, hq), ch = { a: makeChar("a", hq), b: makeChar("b", hq) }; for (const k in ch) { scene.add(ch[k].root); ch[k].root.visible = false; }
  let S = { hour: 12, wx: "sun", boxes: 0, quilt: true, mochi: false, date: null, a: null, b: null }, first = true;
  const V = { az: .78, el: .58, d: 0, zoom: 1, tx: 0, ty: -.05, tz: .1, follow: null }; let fit = 26, raf = 0, last = 0, on = false, clock = 0, hump = [0, 0], fps = [], viewT = -9;
  const idx = w => w === "a" ? 0 : 1, at = (sp, k, w) => { const v = SPOTS[sp][k]; return Array.isArray(v?.[0]) ? v[idx(w)] : v; };
  function place(c, sp) { const p = at(sp, "p", c.w); c.pos.set(...p); c.yaw = SPOTS[sp].f; c.path = []; c.spot = sp; c.arr = true; }
  function goTo(c, sp, pose) {
    if (c.spot === sp) { c.want = pose || SPOTS[sp].pose; return; }
    const from = c.spot && c.arr ? (at(c.spot, "via", c.w) || [c.pos.x, c.pos.z]) : [c.pos.x, c.pos.z], to = at(sp, "via", c.w) || [at(sp, "p", c.w)[0], at(sp, "p", c.w)[2]];
    c.path = [...(c.spot && c.arr && at(c.spot, "via", c.w) ? [from] : []), ...route(from[0], from[1], to[0], to[1]), to]; c.spot = sp; c.arr = false; c.want = pose || SPOTS[sp].pose;
  }
  // st: {spot,pose,out}
  function apply(w, st) { const c = ch[w]; if (!st) return; c.st = st;
    if (first) { c.home = !st.out; if (!st.out) { place(c, st.spot); c.want = st.pose || SPOTS[st.spot].pose; c.vis = 1; } else { place(c, "door"); c.vis = 0; } return; }
    if (st.out) { if (c.home) { c.home = false; goTo(c, "door", "stand"); } } else { if (!c.home) { c.home = true; if (c.vis < .05) place(c, "door"); } goTo(c, st.spot, st.pose); } }
  function setState(s) { S = { ...S, ...s }; R.boxes.forEach((b, i) => b.visible = i < S.boxes); R.quilt.visible = S.quilt; R.mochi.visible = S.mochi; if (s.date) drawCal(s.date); apply("a", S.a); apply("b", S.b); first = false; viewT = -9; }
  function drawCal(d) { const g = R.cal.getContext("2d"); g.fillStyle = "#fffdf7"; g.fillRect(0, 0, 256, 320); g.fillStyle = "#c65b4b"; g.fillRect(0, 0, 256, 64); g.fillStyle = "#fff"; g.font = "bold 38px sans-serif"; g.textAlign = "center"; g.fillText(`${d.m}月`, 128, 46); g.fillStyle = d.w === 0 ? "#c65b4b" : d.w === 6 ? "#4d6a9a" : "#3a3540"; g.font = "bold 138px sans-serif"; g.fillText(d.d, 128, 208); g.font = "bold 36px sans-serif"; g.fillText("日月火水木金土"[d.w] + "曜日", 128, 276); R.calTex.needsUpdate = true; }
  function animate(c, dt) {
    c.t += dt; const { body, head, arms, legs, root, props } = c; let pose = c.want || "stand", moving = c.path.length > 0; const T = at(c.spot || "door", "p", c.w);
    if (moving) { const [x, z] = c.path[0], dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz), v = 1.25 * dt; const yw = Math.atan2(dx, dz); let dy = yw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 9); c.pos.y = lerp(c.pos.y, 0, Math.min(1, dt * 10)); if (d <= v) { c.pos.x = x; c.pos.z = z; c.path.shift(); } else { c.pos.x += dx / d * v; c.pos.z += dz / d * v; } pose = "walk"; }
    else { const k = Math.min(1, dt * 5); c.pos.x = lerp(c.pos.x, T[0], k); c.pos.y = lerp(c.pos.y, T[1], k); c.pos.z = lerp(c.pos.z, T[2], k); let f = SPOTS[c.spot]?.f ?? 0; if (c.spot === "front") f = V.az; let dy = f - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 6); c.arr = true; }
    if (c.act && !moving) { c.act.t -= dt; if (c.act.t <= 0) c.act = null; else pose = c.act.pose; }
    const seat = !moving && ["desk", "sofa", "kotatsu"].includes(c.spot), P = POSE[pose], v = c.v, k = Math.min(1, dt * 8), sleep = pose === "sleep" && !moving;
    const tg = { ax: P.ax, az: P.az, lx: seat ? -1.45 : P.lx, hx: P.hx, bx: P.bx, y: seat ? 0 : P.y, lie: sleep ? 1 : 0 }; for (const n in tg) v[n] = lerp(v[n] ?? tg[n], tg[n], k);
    const s = Math.sin(c.t * 8.5), br = Math.sin(c.t * 1.9); root.position.copy(c.pos); root.rotation.set(-Math.PI / 2 * v.lie, c.yaw, 0); if (v.lie > .01) { root.position.y += v.lie * .1; root.position.z += v.lie * .2; }
    body.position.y = v.y + (pose === "walk" ? Math.abs(s) * .035 : 0) + (pose === "cheer" ? Math.abs(Math.sin(c.t * 6)) * .14 : 0); body.rotation.set(v.bx, 0, pose === "walk" ? s * .05 : 0); body.scale.set(1 + br * .008, 1 - br * .008, 1 + br * .01);
    legs.forEach((l, i) => { const q = i ? 1 : -1; l.position.y = v.y + (seat ? .1 : .07) + (pose === "cheer" ? Math.abs(Math.sin(c.t * 6)) * .14 : 0); l.position.z = seat ? .2 : .02; l.rotation.set(pose === "walk" ? s * q * .7 : v.lx + (c.spot === "sofa" && seat ? Math.sin(c.t * 1.4 + i) * .08 : 0), 0, seat ? q * .12 : 0); });
    arms.forEach((a, i) => { const q = i ? 1 : -1; let x = v.ax, z = v.az; if (pose === "walk") x += -s * q * .55; if (pose === "type") x += Math.sin(c.t * 15 + i * 2.2) * .09; if (pose === "wave" && i) { x = .1; z = 2.35 + Math.sin(c.t * 8) * .35; } if (pose === "cheer") z += Math.sin(c.t * 12 + i) * .15; if ((pose === "coffee" || pose === "table") && Math.sin(c.t * .55) > .8) x -= .35; a.rotation.set(x, 0, q * z); });
    const sip = (pose === "coffee" || pose === "table") && Math.sin(c.t * .55) > .8; c.sip = lerp(c.sip || 0, sip ? 1 : 0, Math.min(1, dt * 5)); props.mug.position.set(0, (pose === "table" ? .47 : .33) + c.sip * (pose === "table" ? .06 : .14), .4 + c.sip * .02); props.mug.rotation.x = -c.sip * .5;
    for (const n in props) props[n].visible = !moving && P.prop === n && c.vis > .5 && !(n === "mug" && c.spot === "sofa");
    const look = sleep ? 0 : Math.sin(c.t * .37 + idx(c.w) * 2) * .22 * (pose === "walk" || pose === "wave" ? .2 : 1); head.rotation.set(v.hx + br * .012, look, pose === "wave" ? .1 : Math.sin(c.t * .8) * .03);
    c.ears.forEach((e, i) => { e.rotation.x = (pose === "walk" ? -Math.abs(s) * .12 : 0) + (Math.sin(c.t * 1.3 + i) > .985 ? .25 : 0); });
    const bl = sleep || (c.t % 4.3) < .13 || (pose === "cheer"); c.eyes.forEach(([e, z]) => { e.visible = !bl; z.visible = bl; z.rotation.z = pose === "cheer" ? Math.PI : 0; });
    if (!c.home && c.arr && c.spot === "door") c.vis = Math.max(0, c.vis - dt * 2.5); else if (c.home) c.vis = Math.min(1, c.vis + dt * 2.5); root.visible = c.vis > .02; root.scale.setScalar(1.16 * (.2 + .8 * c.vis));
    c.blob.position.y = .02 - c.pos.y / 1.16 + (c.spot === "kotatsu" || c.pos.z > -.7 && Math.abs(c.pos.x) < 1.6 ? .02 : 0); c.blob.scale.setScalar(1.05); c.blob.visible = !seat && v.lie < .1; c.sleeping = sleep;
  }
  function camera(dt) {
    let x = 0, y = -.05, z = .1; if (["a", "b"].some(w => ch[w].home && ch[w].spot === "bed")) { x = 1.25; z = -1.15; } const c = V.follow && ch[V.follow]; if (c && c.vis > .3) { x = c.pos.x; y = c.pos.y + .65; z = c.pos.z; } const k = first ? 1 : Math.min(1, dt * 4); V.tx = lerp(V.tx, x, k); V.ty = lerp(V.ty, y, k); V.tz = lerp(V.tz, z, k); const d = fit / V.zoom / (c ? 2.1 : 1); V.d = V.d ? lerp(V.d, d, k) : d;
    cam.position.set(V.tx + Math.sin(V.az) * Math.cos(V.el) * V.d, V.ty + Math.sin(V.el) * V.d, V.tz + Math.cos(V.az) * Math.cos(V.el) * V.d); cam.lookAt(V.tx, V.ty, V.tz);
  }
  function frame(dt) {
    clock += dt; const L = lightAt(S.hour, S.wx); scene.background.copy(L.bg); hemi.intensity = L.hi * 1.15; scene.environmentIntensity = .28 * L.hi; sun.color.copy(L.sun); sun.intensity = L.si; const h = clamp((S.hour - 6) / 12, 0, 1), day = S.hour > 6 && S.hour < 18.4; const a = day ? lerp(1.35, .1, h) : .7, e = day ? .35 + Math.sin(h * Math.PI) * .6 : .95; sun.position.set(Math.sin(a) * Math.cos(e) * 14, Math.sin(e) * 14, Math.cos(a) * Math.cos(e) * 14);
    const asleep = ["a", "b"].every(w => !ch[w].home || ch[w].sleeping), any = ch.a.home || ch.b.home, dim = !any ? .25 : asleep ? .1 : 1; R.dim = lerp(R.dim ?? dim, dim, Math.min(1, dt * 2)); lamp.intensity = L.lamp * 9 * R.dim; lamp2.intensity = L.lamp * 13 * R.dim; R.shade.material.emissiveIntensity = L.lamp * 1.5 * R.dim; R.bulbM.emissiveIntensity = L.lamp * (2.2 + Math.sin(clock * 1.6) * .15) * Math.max(.6, R.dim);
    const pc = ["a", "b"].some(w => ch[w].spot === "desk" && ch[w].arr && ch[w].home); R.screen.material.color.set(pc ? "#cfeaff" : "#20242c"); pcl.intensity = pc ? .5 + L.lamp * 1.4 : 0; R.rgb.material.color.setHSL(clock * .07 % 1, pc ? .8 : .1, pc ? .65 : .25);
    if (clock - viewT > (S.wx === "rain" || S.wx === "snow" ? .1 : 5)) { viewT = clock; drawView(R, L, S.hour, S.wx, clock); }
    animate(ch.a, dt); animate(ch.b, dt); const nd = ["a", "b"].some(w => !ch[w].arr && Math.hypot(ch[w].pos.x + 3.7, ch[w].pos.z + 1.2) < 1.1); R.door.rotation.y = lerp(R.door.rotation.y, nd ? 1.1 : 0, Math.min(1, dt * 5));
    const t = [ch.a.sleeping ? 1 : 0, ch.b.sleeping ? 1 : 0]; if (Math.abs(t[0] - hump[0]) + Math.abs(t[1] - hump[1]) > .002) { hump = hump.map((v, i) => { const n = lerp(v, t[i], Math.min(1, dt * 4)); return Math.abs(n - t[i]) < .002 ? t[i] : n; }); R.shapeBlanket(...hump); }
    camera(dt); rn.render(scene, cam); hooks.onFrame?.();
  }
  function loop(ts) { if (!on) return; raf = requestAnimationFrame(loop); const el = ts - last; if (el < 30) return; last = ts; const dt = Math.min(.1, el / 1000); frame(dt);
    fps.push(el); if (fps.length > 45) { const m = fps.sort((a, b) => a - b)[22]; fps = []; if (m > 52 && pr > .8) { pr = Math.max(.8, pr * .82); rn.setPixelRatio(pr); resize(); } } } // 重い端末では解像度を下げる
  function resize() { const w = canvas.clientWidth || 300, h = canvas.clientHeight || 300; rn.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); const t = Math.tan(cam.fov * Math.PI / 360); fit = Math.max(8.7 / 2 / (t * cam.aspect), 7.2 / 2 / t); }
  // 操作：1本指で回す、2本指で拡大、タップで家具やキャラを選ぶ
  const pts = new Map(); let moved = 0, pd = 0; const ray = new THREE.Raycaster();
  canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; pd = 0; });
  canvas.addEventListener("pointermove", e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (pts.size === 1) { V.az = clamp(V.az - dx * .006, .06, 1.51); V.el = clamp(V.el + dy * .005, .22, 1.15); } else { moved += 20; const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) V.zoom = clamp(V.zoom * d / pd, .75, 3.2); pd = d; } });
  const up = e => { const had = pts.delete(e.pointerId); pd = 0; if (had && e.type === "pointerup" && moved < 9) pick(e); }; canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up); canvas.addEventListener("wheel", e => { e.preventDefault(); V.zoom = clamp(V.zoom * Math.exp(-e.deltaY * .001), .75, 3.2); }, { passive: false });
  function pick(e) { const r = canvas.getBoundingClientRect(), n = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); let best = null; for (const w of ["b", "a"]) { const q = project(w, .55); if (q && ch[w].vis > .5) { const d = Math.hypot(q.x - (e.clientX - r.left), q.y - (e.clientY - r.top)); if (d < 34 && (!best || d < best[1])) best = [w, d]; } } if (best) return hooks.onPick?.({ who: best[0] }); ray.setFromCamera(n, cam); const h = ray.intersectObjects(R.hits)[0]; if (h) hooks.onPick?.({ spot: h.object.userData.spot }); }
  const tmp = new THREE.Vector3(); function project(w, up = 1.42) { const c = ch[w]; if (c.vis < .05) return null; tmp.copy(c.pos); if (c.sleeping) { tmp.y += .5; tmp.z -= .35; } else tmp.y += up + (["desk", "sofa", "kotatsu"].includes(c.spot) && c.arr ? -.14 : 0); tmp.project(cam); const r = canvas.getBoundingClientRect(); return { x: (tmp.x + 1) / 2 * r.width, y: (1 - tmp.y) / 2 * r.height }; }
  addEventListener("resize", () => on && resize());
  return { setState, resize, project, V, ch, scene,
    start() { if (on) return; on = true; resize(); last = 0; raf = requestAnimationFrame(loop); }, stop() { on = false; cancelAnimationFrame(raf); },
    act(w, pose, t) { ch[w].act = { pose, t }; }, follow(w) { V.follow = w; if (w) V.zoom = 1; }, info: () => ({ calls: rn.info.render.calls, tris: rn.info.render.triangles, pr }),
    step(sec) { resize(); for (let t = 0; t < sec; t += .05) { animate(ch.a, .05); animate(ch.b, .05); } for (let i = 0; i < 30; i++) camera(.2); viewT = -9; R.dim = undefined; frame(.05); hump = [ch.a.sleeping ? 1 : 0, ch.b.sleeping ? 1 : 0]; R.shapeBlanket(...hump); frame(.01); } }; // 確認用
}
