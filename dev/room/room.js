// ふたりの部屋：3D表示だけを受け持つ。だれが何をしているかは index.html 側が決めて setState で渡す。
// キャラクター・部屋・家具はすべてこのファイルのコードで作ったオリジナル。外部のモデルや画像は使わない。
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CAT, GROUPS, MATS, GLOW, WALLP, FLOORS, MAX, std, mesh, maker, canvasTex, parse, dump, build, rectOf, toWorld, turnRect } from "./furniture.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
export { DEFAULT } from "./furniture.js";

// 間取り図の比率に合わせた寸法。左(-x)が玄関、右(+x)がバルコニー
const X0 = -6.8, X1 = 6.8, Z0 = -3.2, Z1 = 3.16, WALL = 2.5, LOW = .72;
const C = h => new THREE.Color(h);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = s => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296);

// 動かない居場所。p=立つ/座る位置 [x,y,z]（a / b の順）、f=向き。家具の居場所は furniture.js の use から、配置に合わせて決める
const H = Math.PI / 2;
const POSE0 = { desk: "type", vanity: "brush", gym: "train", sofa: "read", kotatsu: "table", dining: "eat", bed: "sleep", boxes: "box" };
const FIX = {
  kitchen: { p: [[-.8, 0, 1.0], [-.8, 0, .1]], f: 1.2, pose: "coffee" },
  cook:    { p: [[-.95, 0, 2.2], [-.95, 0, 1.1]], f: -1.1, pose: "cook" },
  window:  { p: [[6.3, 0, -1.5], [6.3, 0, -.75]], f: H, pose: "window" },
  balcony: { p: [[7.5, 0, 1.2], [7.5, 0, .2]], f: 1.0, pose: "hang" },
  front:   { p: [[1.35, 0, .3], [1.75, 0, -.7]], f: 1.2, pose: "wave" },
  clean:   { p: [[.7, 0, -.75], [.6, 0, -1.4]], f: H, pose: "clean" },
  wash:    { p: [[-4.62, 0, -2.15], [-4.2, 0, -1.7]], f: 2.5, pose: "brush" },
  bath:    { p: [[-2.75, .1, -2.72], [-2.75, .1, -2.72]], f: H, pose: "bathe", seat: 1 },
  toilet:  { p: [[-5.55, .34, -2.55], [-5.55, .34, -2.55]], f: 0, pose: "sit", seat: 1 },
  door:    { p: [[-6.3, 0, -.55], [-6.3, 0, -.55]], f: -H, pose: "stand" },
};
// 低く切った壁 [x0,x1,z0,z1]。すき間がドア
const WALLS = [
  [-6.05, -5.03, -1.65, -1.55], [-5.08, -4.98, -3.2, -2.3], [-5.08, -4.98, -1.68, -1.02], [-5.08, -4.18, -1.07, -.97], // トイレ・洗面
  [-3.25, -3.15, -3.2, -1.78], [-3.25, -3.15, -1.18, -.97], [-3.25, -1.6, -1.07, -.97], [-1.7, -1.6, -3.2, -.97], // 浴室
  [-6.8, -4.42, -.05, .05], [-3.45, -2.05, -.05, .05], [-3.18, -3.1, 1.9, 2.55], [-3.18, -3.1, .05, .5], [-2.18, -2.05, .05, 3.16], // 洋室5.1と収納
  [2.45, 6.8, -.05, .05], [1.4, 1.48, .98, 3.16], [1.4, 2.5, .95, 1.05], [2.45, 2.55, 1.05, 3.1], // 洋室5.7と収納
];
const SOLID = [[-6.8, -6.05, -3.2, -1.6], [5.56, 6.8, -3.2, -2.58], [-6.8, -5.65, 2.0, 3.16], [-3.2, -2.05, 2.55, 3.16], [5.65, 6.8, 2.0, 3.16]]; // 柱・PS
const FIXED = [ // 動かせない設備と外壁
  ...WALLS, ...SOLID, [-3.15, -2.05, 0, 2.6], [1.4, 2.5, 1, 3.16], [-2.1, -1.33, 0, 3.1], [6.75, 6.9, -3.2, .15], [6.75, 6.9, 1.3, 3.16], [8.4, 9.2, -3.2, 3.2], [6.8, 9.2, -3.4, -2.9], [6.8, 9.2, 2.7, 3.2],
  [-3.15, -1.7, -3.2, -2.4], [-6.4, -5.08, -1.55, -1.05], [-5, -3.2, -3.2, -2.5], [-5.9, -5.2, -3.2, -2.35],
];
// 家具を置けない場所：設備のほか、玄関の土間と水まわり
const NOPUT = [...WALLS, ...SOLID, [-3.15, -2.05, 0, 2.6], [1.4, 2.5, 1, 3.16], [-2.1, -1.33, 0, 3.1], [-6.8, -1.6, -3.2, -1], [-6.8, -5.8, -1.6, -.05]];
const TOPS = [[-2.05, -1.36, .02, 3.03, .872], [-6.36, -5.1, -1.53, -1.11, .862]]; // 小物を置ける設備：キッチン、下駄箱
const ROOMS = { a: [-6.8, -3.15, 0, 3.16], b: [2.5, 6.8, 0, 3.16] }, roomOf = (x, z) => ["a", "b"].find(k => x > ROOMS[k][0] && x < ROOMS[k][1] && z > ROOMS[k][2]) || "l";

/* ---------- テクスチャ ---------- */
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
  const steel = std("#4a4f59", { roughness: .4, metalness: .3 });
  for (const i of [0, 1]) { const d = new THREE.Group(); d.add(mesh(new THREE.CylinderGeometry(.016, .016, .2, 8).rotateZ(H), steel)); for (const q of [-1, 1]) d.add(mesh(new THREE.CylinderGeometry(.06, .06, .07, 14).rotateZ(H), steel, [q * .1, 0, 0])); d.position.set(0, -.27, .03); arms[i].add(d); props["db" + i] = d; }
  const pad = new THREE.Group(); pad.add(mesh(new RoundedBoxGeometry(.22, .05, .11, 3, .02), std("#33363f", { roughness: .4 }))); for (const q of [-1, 1]) { pad.add(mesh(new THREE.CapsuleGeometry(.032, .06, 4, 10), std("#33363f", { roughness: .4 }), [q * .1, -.01, .04])); pad.add(mesh(new THREE.SphereGeometry(.014, 8, 8), std(acc), [q * .05, .032, 0], false)); } pad.position.set(0, .34, .42); pad.rotation.x = .5; body.add(props.pad = pad);
  const rice = new THREE.Group(); rice.add(mesh(new THREE.CylinderGeometry(.095, .05, .075, 18), std(acc, { roughness: .35 }))); rice.add(mesh(new THREE.SphereGeometry(.085, 14, 10).scale(1, .55, 1), std("#fffdf6"), [0, .035, 0], false)); rice.position.set(-.07, .36, .4); body.add(props.rice = rice);
  const pan = new THREE.Group(); pan.add(mesh(new THREE.CylinderGeometry(.13, .1, .05, 20), std("#2f3136", { roughness: .4 }))); pan.add(mesh(new THREE.CylinderGeometry(.014, .014, .18, 8).rotateX(H), std("#2f3136"), [0, 0, -.2])); for (let i = 0; i < 5; i++) pan.add(mesh(new THREE.SphereGeometry(.026, 8, 6), std(["#d95f43", "#f0b93d", "#7ba36a"][i % 3]), [Math.cos(i * 1.3) * .06, .035, Math.sin(i * 1.3) * .06], false)); pan.position.set(.04, .38, .58); body.add(props.pan = pan);
  const vac = new THREE.Group(); vac.add(mesh(new THREE.CylinderGeometry(.016, .016, .72, 8), std("#c9ccd2", { roughness: .4 }), [0, 0, 0])); vac.add(mesh(new RoundedBoxGeometry(.3, .06, .13, 2, .02), std(acc), [0, -.37, .03])); vac.add(mesh(new THREE.CapsuleGeometry(.05, .13, 4, 10), std(acc), [0, .2, .04])); vac.position.set(.1, .24, .46); vac.rotation.x = -.32; body.add(props.vac = vac);
  const tooth = mesh(new RoundedBoxGeometry(.16, .018, .018, 2, .006), std(acc), [.1, -.09, .43], false); head.add(props.tooth = tooth);
  const towel = new THREE.Group(); towel.add(mesh(new RoundedBoxGeometry(.24, .05, .17, 3, .02), std("#fff"))); towel.add(mesh(new RoundedBoxGeometry(.22, .04, .15, 3, .018), std(acc), [0, .04, 0])); towel.position.set(0, .36, .02); head.add(props.towel = towel);
  const shirt = new THREE.Group(); shirt.add(mesh(new RoundedBoxGeometry(.24, .28, .03, 2, .012), std(acc, { roughness: 1 }))); shirt.add(mesh(new RoundedBoxGeometry(.4, .1, .03, 2, .012), std(acc, { roughness: 1 }), [0, .09, 0])); shirt.position.set(0, .82, .5); body.add(props.shirt = shirt);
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
  curl: { ax: -.2, az: .24, lx: 0, hx: -.04, bx: 0, y: .16, prop: ["db0", "db1"] }, squat: { ax: -1.5, az: .05, lx: 0, hx: -.1, bx: .12, y: .16 }, pushup: { ax: -1.45, az: .3, lx: 0, hx: -.5, bx: 0, y: .1, prone: 1 }, situp: { ax: -2.2, az: .5, lx: -.9, hx: .1, bx: 0, y: .1, lie: 1 },
  stretch: { ax: .1, az: 2.5, lx: 0, hx: -.1, bx: 0, y: .16 }, cook: { ax: -1.15, az: -.1, lx: 0, hx: .16, bx: .04, y: .16, prop: "pan" }, eat: { ax: -1.15, az: -.3, lx: -1.45, hx: .1, bx: .04, y: 0, prop: "rice" }, game: { ax: -1.05, az: -.32, lx: -1.45, hx: .08, bx: .1, y: 0, prop: "pad" },
  bathe: { ax: -.5, az: .7, lx: -1.45, hx: -.14, bx: -.1, y: 0, prop: "towel" }, hang: { ax: -2.6, az: .12, lx: 0, hx: -.25, bx: 0, y: .16, prop: "shirt" }, clean: { ax: -.95, az: -.15, lx: 0, hx: .16, bx: .1, y: .16, prop: "vac" }, brush: { ax: .05, az: .25, lx: 0, hx: 0, bx: 0, y: .16, prop: "tooth" },
  dance: { ax: -.2, az: 1.4, lx: 0, hx: 0, bx: 0, y: .16 }, slump: { ax: .1, az: .15, lx: -1.45, hx: .45, bx: .1, y: 0 }, sit: { ax: -.5, az: .05, lx: -1.45, hx: .1, bx: 0, y: 0 }, phone: { ax: -1.1, az: -.32, lx: -1.45, hx: .25, bx: -.1, y: 0, prop: "pad" },
};

/* ---------- 部屋（間取り図どおりの2LDK） ---------- */
function buildRoom(scene, hq) {
  const R = { hits: [] }, K = maker(), { put, box, cyl, ball, buckets } = K, plantAt = K.plant;
  const OAK = "#d9b288", OAKD = "#b98a5e", WAL = "#7a5238", WHITE = "#f7f2ea", IRON = "#3b3a40", CAP = "#8a7768", WC = "#efe7da";
  // 床
  const slab = (x0, x1, z0, z1, mat, y = 0) => { const m = mesh(new THREE.BoxGeometry(x1 - x0, .06, z1 - z0), mat, [(x0 + x1) / 2, y - .03, (z0 + z1) / 2], false); scene.add(m); return m; };
  const wt = woodTex(); wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(1.7, .85); R.floor = { l: slab(X0, X1, Z0, Z1, std("#e9d3b8", { map: wt, roughness: .6 })), a: slab(X0, -3.14, .05, 3.08, std("#fff", { roughness: .6 }), .004), b: slab(2.5, X1, .05, 3.08, std("#fff", { roughness: .6 }), .004) };
  const wt2 = wt.clone(); wt2.repeat.set(.5, .42); const pile = canvasTex(256, 256, (g, w) => { g.fillStyle = "#fff"; g.fillRect(0, 0, w, w); const r = rnd(8); for (let i = 0; i < 9000; i++) { g.fillStyle = r() > .5 ? "#0000000f" : "#ffffffaa"; g.fillRect(r() * w, r() * w, 2, 2); } }, [3, 2]);
  R.surf = v => { [["l", 0], ["a", 2], ["b", 4]].forEach(([k, i]) => { const [t, c] = FLOORS[v[i]], m = R.floor[k].material; m.map = t === "wood" ? (k === "l" ? wt : wt2) : pile; m.color.set(c); m.roughness = t === "wood" ? .6 : 1; m.needsUpdate = true; MATS["w" + k].color.set(WALLP[v[i + 1]]); }); };
  const tile = (c1, c2, n) => canvasTex(256, 256, (g, w) => { g.fillStyle = c1; g.fillRect(0, 0, w, w); g.strokeStyle = c2; g.lineWidth = 5; const k = w / n; for (let i = 0; i <= n; i++) { g.strokeRect(i * k, -9, k, w + 18); g.strokeRect(-9, i * k, w + 18, k); } });
  slab(-6.05, -1.65, -3.15, -1.02, std("#fff", { map: tile("#cfe3e6", "#b4d0d4", 6), roughness: .5 }), .012); slab(-6.75, -5.83, -1.6, -.03, std("#fff", { map: tile("#c9c4bc", "#b3ada4", 3), roughness: .7 }), .012);
  slab(6.8, 8.05, -3.2, 2.95, std("#c3c1bd", { roughness: .95 }), -.05); slab(8.05, 8.62, -1.9, 1.88, std("#c3c1bd", { roughness: .95 }), -.05);
  box(13.9, .3, 6.7, "#cbb59b", [0, -.215, -.02], undefined, .05); box(1.95, .26, 6.2, "#b9b6b0", [7.72, -.24, -.12], undefined, .04);
  // 高い壁（奥の2面）。玄関ドアと洋室の窓を開ける
  const wall = (x0, x1, z0, z1, h, c = WC, y0 = 0) => put(new THREE.BoxGeometry(x1 - x0, h - y0, z1 - z0), c.length < 3 ? "#fff" : c, [(x0 + x1) / 2, (h + y0) / 2, (z0 + z1) / 2], undefined, c.length < 3 ? c : undefined);
  // 高い壁は、LOW より上を別の組にする。カメラが壁の外側へ回ったら上だけ消して、中が見えるようにする（n=奥、w=玄関側、p=角の柱）
  R.cut = {}; for (const k of ["n", "w", "p"]) { const K2 = maker(), C2 = maker(), g = new THREE.Group(), c = new THREE.Group(); c.visible = false; scene.add(g, c); R.cut[k] = { g, c, K: K2, C: C2 }; }
  const tall = (k, x0, x1, z0, z1, c = WC, y0 = 0, y1 = WALL) => { const key = c.length < 3 ? c : undefined, col = key ? "#fff" : c, y = Math.max(y0, LOW); if (y0 < LOW) { wall(x0, x1, z0, z1, LOW, c, y0); R.cut[k].C.put(new THREE.BoxGeometry(x1 - x0 + .008, .02, z1 - z0 + .008), CAP, [(x0 + x1) / 2, LOW + .005, (z0 + z1) / 2]); } R.cut[k].K.put(new THREE.BoxGeometry(x1 - x0, y1 - y, z1 - z0), col, [(x0 + x1) / 2, (y1 + y) / 2, (z0 + z1) / 2], undefined, key); };
  tall("n", X0 - .16, -1.65, Z0 - .16, Z0); tall("n", -1.65, 5.56, Z0 - .16, Z0, "wl"); wall(2.56, 6.74, .05, .064, LOW - .03, "wb"); wall(2.55, 2.564, 1.05, 3.08, LOW - .03, "wb"); wall(5.65, 6.74, 1.986, 2.0, LOW - .03, "wb"); R.cut.n.K.box(12.5, .06, .18, WHITE, [-.66, WALL + .02, Z0 - .08]);
  const W5 = [.4, 1.9, .95, 2.15]; tall("w", X0 - .16, X0, -1.6, -1.0); tall("w", X0 - .16, X0, -1.0, -.1, WC, 2.02); tall("w", X0 - .16, X0, -.1, W5[0], "wa"); tall("w", X0 - .16, X0, W5[0], W5[1], "wa", 0, W5[2]); tall("w", X0 - .16, X0, W5[0], W5[1], "wa", W5[3]); tall("w", X0 - .16, X0, W5[1], 2.0, "wa");
  tall("p", -6.8, -6.05, -3.2, -1.6, "#e4dccf"); wall(-6.8, -5.65, 2.0, 3.16, LOW, "#e4dccf"); wall(5.56, 6.8, -3.36, -2.58, LOW, "#e4dccf"); wall(-3.2, -2.05, 2.55, 3.16, LOW, "#e4dccf"); wall(5.65, 6.8, 2.0, 3.16, LOW, "#e4dccf"); R.cut.w.K.box(.18, .06, 5.2, WHITE, [X0 - .08, WALL + .02, -.6]);
  // 低い壁：上の切り口を濃い色にして、断面だと分かるようにする
  for (const [a, b, c, d] of WALLS) { wall(a, b, c, d, LOW - .03); wall(a - .004, b + .004, c - .004, d + .004, LOW, CAP, LOW - .03); } for (const [a, b, c, d] of [SOLID[1], SOLID[2], SOLID[3], SOLID[4]]) wall(a, b, c, d, LOW + .02, CAP, LOW);
  wall(-5.65, 5.65, 3.08, 3.2, .26); wall(-5.65, 5.65, 3.076, 3.204, .29, CAP, .26); // 手前の外壁
  for (const [a, b, h] of [[-2.58, -1.78, .26], [-.36, .1, .26], [-1.78, -.36, .26], [1.3, 2.0, .06], [.1, 1.3, .03]]) wall(6.74, 6.86, a, b, h, WHITE);
  box(9.4, .11, .03, WHITE, [1.0, .055, Z0 + .015]);
  // 窓枠（バルコニー側）と手すり
  for (const [z0, z1, y] of [[-1.78, -.36, .26], [.1, 2.0, .05]]) { for (const z of [z0, z1]) box(.05, 1.0, .05, "#8f969b", [6.8, y + .5, z], undefined, .01); box(.05, .05, z1 - z0, "#8f969b", [6.8, y + 1, (z0 + z1) / 2], undefined, .01); const gl = new THREE.Mesh(new THREE.PlaneGeometry((z1 - z0) / 2, 1), new THREE.MeshStandardMaterial({ color: "#cfe8f3", transparent: true, opacity: .16, roughness: .1, side: 2, depthWrite: false })); gl.rotation.y = H; gl.position.set(6.8, y + .5, z0 + (z1 - z0) * (y > .1 ? .25 : .76)); scene.add(gl); }
  const rail = (x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, z1 - z0), n = Math.round(l / .16), rot = [0, x0 === x1 ? H : 0, 0]; box(l, .05, .06, "#e9e5de", [(x0 + x1) / 2, .72, (z0 + z1) / 2], rot, .015); for (let i = 0; i <= n; i++) box(.025, .74, .025, "#e9e5de", [lerp(x0, x1, i / n), .33, lerp(z0, z1, i / n)], undefined, .006); };
  rail(6.86, -3.18, 8.03, -3.18); rail(8.03, -3.18, 8.03, -1.88); rail(8.03, -1.88, 8.6, -1.88); rail(8.6, -1.88, 8.6, 1.86); rail(8.6, 1.86, 8.03, 1.86); rail(8.03, 1.86, 8.03, 2.93); rail(8.03, 2.93, 6.86, 2.93);
  cyl(.018, .018, 3.2, "#b9bfbf", [8.15, 1.35, -.2], [H, 0, 0]); for (const z of [-1.75, 1.35]) cyl(.022, .022, 1.4, "#b9bfbf", [8.15, .65, z]);
  [["#f7f2ea", -1.35], ["#3b82f6", -.85], ["#ec5f8b", -.35], ["#e9d8bd", .12]].forEach(([c, z], i) => { box(.03, .42, .3, c, [8.15, 1.1, z], undefined, .012, "cloth"); if (i % 2 === 0) box(.03, .13, .44, c, [8.15, 1.24, z], undefined, .012, "cloth"); }); plantAt(8.25, 1.55, .5, 5);
  // 洋室5.1の窓と外の景色
  const vt = document.createElement("canvas"); vt.width = 320; vt.height = 200; R.view = vt; R.viewTex = new THREE.CanvasTexture(vt); R.viewTex.colorSpace = THREE.SRGBColorSpace;
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.2), new THREE.MeshBasicMaterial({ map: R.viewTex, toneMapped: false })); pane.rotation.y = H; pane.position.set(X0 - .12, 1.55, 1.15); R.cut.w.g.add(pane);
  for (const z of [W5[0], 1.15, W5[1]]) R.cut.w.K.box(.1, 1.26, z === 1.15 ? .045 : .07, WHITE, [X0 - .03, 1.55, z]); for (const y of [W5[2], W5[3]]) R.cut.w.K.box(.1, .07, 1.58, WHITE, [X0 - .03, y, 1.15]); R.cut.w.K.box(.2, .05, 1.7, OAK, [X0 + .07, .91, 1.15]);
  // 玄関
  for (const z of [-1.0, -.1]) R.cut.w.K.box(.09, 2.04, .06, WHITE, [X0, 1.02, z]); R.cut.w.K.box(.09, .07, .96, WHITE, [X0, 2.03, -.55]);
  const door = new THREE.Group(); door.position.set(X0 - .06, 0, -.98); door.add(mesh(new RoundedBoxGeometry(.07, 1.98, .86, 2, .015), std("#6b4a35", { roughness: .55 }), [0, .99, .43])); door.add(mesh(new RoundedBoxGeometry(.02, 1.6, .08, 2, .01), std("#c9a36a", { roughness: .5 }), [.035, 1.05, .22], false)); door.add(mesh(new RoundedBoxGeometry(.05, .26, .03, 2, .01), std("#d9b45f", { metalness: .7, roughness: .3 }), [.06, 1.0, .77], false)); R.cut.w.g.add(door); R.door = door;
  box(1.26, .86, .42, "#e4d3bb", [-5.73, .43, -1.32], undefined, .02); for (let i = 0; i < 3; i++) box(.38, .76, .02, "#d8c4a8", [-6.13 + i * .4, .43, -1.1], undefined, .01); cyl(.05, .04, .1, "#c97b63", [-5.4, .91, -1.32]); ball(.09, "#6f9a5f", [-5.4, 1.02, -1.32], [1, .8, 1]); // 下駄箱
  for (const [z, c] of [[-.75, "#3b82f6"], [-.32, "#ec5f8b"]]) for (const k of [0, .1]) box(.2, .06, .085, c, [-6.45, .045, z + k], undefined, .025, "cloth"); // くつ
  // トイレ・洗面・浴室
  box(.36, .4, .2, "#fbfbf8", [-5.55, .52, -3.05], undefined, .05, "gloss"); cyl(.2, .15, .34, "#fbfbf8", [-5.55, .17, -2.62], undefined, "gloss"); put(new THREE.TorusGeometry(.17, .045, 10, 24).rotateX(H).scale(1, 1, 1.2), "#fbfbf8", [-5.55, .36, -2.6], undefined, "gloss");
  box(.86, .66, .46, WHITE, [-4.5, .33, -2.94], undefined, .02); box(.9, .05, .5, "#fbfbf8", [-4.5, .68, -2.93], undefined, .02, "gloss"); cyl(.17, .13, .03, "#dcecef", [-4.5, .705, -2.9], undefined, "gloss"); cyl(.014, .014, .15, "#b9bfbf", [-4.5, .78, -3.08], undefined, "gloss");
  R.mirror = mesh(new RoundedBoxGeometry(.72, .85, .03, 2, .02), std("#dfeef2", { roughness: .08, metalness: .75 }), [-4.5, 1.5, Z0 + .02], false); R.cut.n.g.add(R.mirror);
  box(.66, .8, .6, "#f3f4f4", [-3.66, .4, -2.84], undefined, .05, "gloss"); put(new THREE.TorusGeometry(.18, .03, 10, 26), "#c9ccd2", [-3.66, .42, -2.53], undefined, "gloss"); put(new THREE.CircleGeometry(.17, 24), "#5b6b78", [-3.66, .42, -2.535], undefined, "gloss"); // 洗濯機
  for (const [w, h, d, x, y, z] of [[1.4, .5, .07, -2.42, .25, -2.4], [1.4, .5, .06, -2.42, .25, -3.13], [.07, .5, .74, -3.08, .25, -2.76], [.07, .5, .74, -1.76, .25, -2.76], [1.4, .1, .74, -2.42, .05, -2.76]]) box(w, h, d, "#f3f6f6", [x, y, z], undefined, .025, "gloss");
  R.water = mesh(new THREE.BoxGeometry(1.26, .01, .66), std("#8fd0dc", { transparent: true, opacity: .72, roughness: .08 }), [-2.42, .4, -2.76], false); scene.add(R.water); const duck = new THREE.Group(); duck.add(mesh(new THREE.SphereGeometry(.05, 12, 10).scale(1.2, .85, 1), std("#f7cf3f", { roughness: .4 }))); duck.add(mesh(new THREE.SphereGeometry(.034, 12, 10), std("#f7cf3f", { roughness: .4 }), [.045, .055, 0])); duck.add(mesh(new THREE.ConeGeometry(.014, .03, 8).rotateZ(-H), std("#ef8b2c"), [.085, .052, 0])); duck.position.set(-2.05, .43, -2.65); scene.add(duck); R.duck = duck;
  cyl(.016, .016, 1.1, "#b9bfbf", [-1.78, 1.1, -2.0], undefined, "gloss"); cyl(.05, .03, .05, "#c9ccd2", [-1.86, 1.62, -2.0], [0, 0, .7], "gloss"); cyl(.13, .13, .16, "#e9d8bd", [-2.0, .1, -1.5]);
  // 収納の中
  box(.09, 1.0, .42, "#c79a66", [-3.13, .5, .75], undefined, .01); box(.5, .32, .5, "#c79a66", [-2.6, .16, .5], undefined, .015); box(.5, .28, .45, "#d0a675", [-2.62, .14, 1.2], undefined, .015); box(.6, .42, .5, "#7f9c8c", [-2.6, .21, 1.95], undefined, .04, "cloth");
  // キッチン（黒いパネルとステンレスの天板）
  const KB = "#2b2a2d", ST = "#cfd3d6"; box(.68, .82, 3.0, KB, [-1.72, .41, 1.52], undefined, .012); box(.74, .05, 3.06, ST, [-1.71, .845, 1.52], undefined, .012, "gloss"); for (let i = 1; i < 4; i++) box(.006, .74, .012, "#55545a", [-1.378, .43, i * .76], undefined, .003);
  box(.4, .012, .82, "#a9afb4", [-1.7, .874, .88], undefined, .005, "gloss"); box(.34, .014, .74, "#878e94", [-1.7, .876, .88], undefined, .005); put(new THREE.TorusGeometry(.09, .013, 8, 16, Math.PI), "#c9ccd2", [-1.92, .99, .88], [0, .0, 0], "gloss"); cyl(.013, .013, .13, "#c9ccd2", [-2.01, .93, .88], undefined, "gloss");
  box(.5, .02, .66, "#1f2023", [-1.7, .88, 2.3], undefined, .008, "gloss"); for (const [x, z] of [[-1.6, 2.13], [-1.6, 2.47], [-1.83, 2.3]]) put(new THREE.TorusGeometry(.075, .012, 6, 18).rotateX(H), "#4a4c52", [x, .9, z]); box(.02, .16, .56, "#9ba0a5", [-1.37, .7, 2.3], undefined, .006, "gloss");
  cyl(.13, .12, .13, "#c65b4b", [-1.83, .97, 2.3], undefined, "gloss"); cyl(.135, .135, .02, "#b54e40", [-1.83, 1.045, 2.3], undefined, "gloss"); ball(.022, "#f3e2c6", [-1.83, 1.075, 2.3]);
  box(.22, .3, .22, "#4d6a77", [-1.85, 1.02, .2], undefined, .04, "gloss"); cyl(.05, .045, .09, WHITE, [-1.62, .915, .2]); cyl(.04, .04, .2, "#f7f2ea", [-1.86, .97, 1.5], undefined, "gloss"); cyl(.045, .04, .13, "#d99b4e", [-1.86, .935, 1.68]); box(.25, .02, .36, OAKD, [-1.62, .88, 1.68], undefined, .008);
  R.upper = new THREE.Group(); scene.add(R.upper); { const U = (w, h, d, c, p, o) => R.upper.add(mesh(new RoundedBoxGeometry(w, h, d, 2, .01), std(c, o), p)); U(.12, WALL - LOW, 3.16, WC, [-2.115, (WALL + LOW) / 2, 1.58]); U(.36, .6, 2.05, KB, [-1.88, 2.1, 1.0]); U(.46, .16, .72, "#55565b", [-1.83, 1.72, 2.36], { roughness: .4 }); U(.3, .55, .5, "#8d9095", [-1.9, 2.05, 2.4], { roughness: .4 }); U(.02, .6, 3.0, "#fbfaf6", [-2.045, 1.2, 1.52], { roughness: .25 }); }
  for (let i = 0; i < 5; i++) { const c = ["#4d6a77", "#e2b8a4", "#f7f2ea", "#c65b4b", "#7f9c8c"][i]; box(.05, .5, .34, c, [1.95, .42, 1.35 + i * .13], undefined, .015, "cloth"); } box(.75, .3, .6, "#d0a675", [1.95, .15, 2.6], undefined, .015);
  R.mochi = new THREE.Group(); R.mochi.position.set(-5.95, .86, -1.3); R.mochi.add(mesh(new RoundedBoxGeometry(.24, .05, .18, 2, .01), std(OAKD), [0, .025, 0])); R.mochi.add(mesh(new THREE.SphereGeometry(.095, 18, 14).scale(1, .55, .9), std("#fffaf0"), [0, .095, 0])); R.mochi.add(mesh(new THREE.SphereGeometry(.07, 18, 14).scale(1, .55, .9), std("#fffaf0"), [0, .165, 0])); R.mochi.add(mesh(new THREE.SphereGeometry(.036, 14, 12).scale(1, .85, 1), std("#f0912d"), [0, .215, 0])); scene.add(R.mochi);
  for (const [k, gs] of buckets) scene.add(mesh(mergeGeometries(gs), MATS[k]));
  for (const q of Object.values(R.cut)) { for (const [k, gs] of q.K.buckets) q.g.add(mesh(mergeGeometries(gs), MATS[k])); for (const [k, gs] of q.C.buckets) q.c.add(mesh(mergeGeometries(gs), MATS[k])); }
  const bt = makeChar.blob ||= blobTex(); R.blobM = new THREE.MeshBasicMaterial({ map: bt, transparent: true, depthWrite: false, opacity: .45 }); { const b = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 3.6).rotateX(-H), R.blobM); b.position.set(-1.4, .006, 1.5); scene.add(b); }
  R.cal = document.createElement("canvas"); R.cal.width = 256; R.cal.height = 320; R.calTex = new THREE.CanvasTexture(R.cal); R.calTex.colorSpace = THREE.SRGBColorSpace;
  // 雨・雪（バルコニーの外に降らせる）
  { const n = 150, P = new Float32Array(n * 6), q = rnd(9); R.rainS = Float32Array.from({ length: n * 3 }, () => q()); const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(P, 3)); R.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#a9c3d8", transparent: true, opacity: .75 })); const g2 = new THREE.BufferGeometry(); g2.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); R.snow = new THREE.Points(g2, new THREE.PointsMaterial({ color: "#fff", size: .08 })); for (const o of [R.rain, R.snow]) { o.frustumCulled = false; o.visible = false; scene.add(o); } }
  // タップ用の見えない箱
  const hit = (spot, w, h, d, p) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false })); m.position.set(...p); m.userData.spot = spot; scene.add(m); R.hits.push(m); };
  hit("kitchen", .8, 1.1, 1.7, [-1.7, .55, .8]); hit("cook", .8, 1.1, 1.3, [-1.7, .55, 2.35]); hit("window", .4, 1.2, 1.5, [6.8, .7, -1.1]); hit("balcony", 1.7, .5, 5.8, [7.8, .2, 0]); hit("bath", 1.5, .8, 1.9, [-2.45, .4, -2.1]); hit("wash", 1.8, .9, .8, [-4.1, .45, -2.8]); hit("toilet", .9, .9, 1.3, [-5.55, .45, -2.5]);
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
const GS = .15, GW = 107, GH = 44, HOME = [-6.2, -.55], cx = i => X0 + (i + .5) * GS, cz = j => Z0 + (j + .5) * GS;
let walk = new Uint8Array(GW * GH); // 1=玄関から歩いて行ける床
export function setWalk(rects) {
  const B = [...FIXED, ...rects], m = .16, a = new Uint8Array(GW * GH); for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const x = cx(i), z = cz(j); a[j * GW + i] = x < X0 + .3 || x > 9 || z < Z0 + .3 || z > Z1 - .3 || B.some(b => x > b[0] - m && x < b[1] + m && z > b[2] - m && z < b[3] + m) ? 0 : 1; }
  let s = -1, bd = 9; for (let k = 0; k < a.length; k++) if (a[k]) { const d = Math.hypot(cx(k % GW) - HOME[0], cz((k / GW) | 0) - HOME[1]); if (d < bd) bd = d, s = k; }
  walk = new Uint8Array(GW * GH); if (s < 0) return; const q = [s]; walk[s] = 1; for (let h = 0; h < q.length; h++) { const c = q[h], i = c % GW, j = (c / GW) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + di, z = j + dj, n = z * GW + x; if (x >= 0 && z >= 0 && x < GW && z < GH && a[n] && !walk[n]) walk[n] = 1, q.push(n); } }
}
function near(x, z) { let b = -1, bd = 1e9; for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (walk[j * GW + i]) { const d = (X0 + (i + .5) * GS - x) ** 2 + (Z0 + (j + .5) * GS - z) ** 2; if (d < bd) bd = d, b = j * GW + i; } return b; }
export const nearP = (x, z) => { const n = near(x, z); return n < 0 ? [x, z] : [cx(n % GW), cz((n / GW) | 0)]; };
export function route(ax, az, bx, bz) {
  const s = near(ax, az), e = near(bx, bz); if (s < 0 || e < 0) return [[bx, bz]]; const prev = new Int32Array(GW * GH).fill(-1), q = [s]; prev[s] = s;
  for (let h = 0; h < q.length && prev[e] < 0; h++) { const c = q[h], i = c % GW, j = (c / GW) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const ni = i + di, nj = j + dj, n = nj * GW + ni; if (ni < 0 || nj < 0 || ni >= GW || nj >= GH || !walk[n] || prev[n] >= 0 || (di && dj && !(walk[j * GW + ni] && walk[nj * GW + i]))) continue; prev[n] = c; q.push(n); } }
  if (prev[e] < 0) return [[bx, bz]]; const p = []; for (let c = e; c !== s; c = prev[c]) p.push([X0 + (c % GW + .5) * GS, Z0 + (((c / GW) | 0) + .5) * GS]); p.reverse();
  const free = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .08); for (let k = 1; k < n; k++) { const x = lerp(a[0], b[0], k / n), z = lerp(a[1], b[1], k / n); if (!walk[clamp(((z - Z0) / GS) | 0, 0, GH - 1) * GW + clamp(((x - X0) / GS) | 0, 0, GW - 1)]) return false; } return true; };
  const o = []; let c = [ax, az]; for (let k = 0; k < p.length; k++) if (k === p.length - 1 || !free(c, p[k + 1])) { o.push(p[k]); c = p[k]; } return o;
}

/* ---------- 家具の配置：置けるか、どこで何ができるか ---------- */
const hitR = (a, b, e = .015) => a[0] < b[1] - e && a[1] > b[0] + e && a[2] < b[3] - e && a[3] > b[2] + e, inR = (x, z, r, m = 0) => x > r[0] + m && x < r[1] - m && z > r[2] + m && z < r[3] - m;
const IN = [-6.79, 6.75, -3.2, 3.1], OUTD = [6.88, 7.99, -3.1, 2.88];
export function topAt(L, x, z, skip) { let y = 0; for (const t of TOPS) if (inR(x, z, t)) y = t[4]; for (const o of L.items) if (o !== skip && CAT[o.t].top && inR(x, z, rectOf(o, 2), .03)) y = Math.max(y, CAT[o.t].top); return y; }
export function fits(L, me, x, z, r = me.r, skip = []) {
  const d = CAT[me.t]; if (d.wall) return x + d.k[0] > -1.64 && x + d.k[1] < 5.54 && z + d.k[2] > .45 && z + d.k[3] < 2.46;
  const q = rectOf({ t: me.t, x, z, r }), ok = o => q[0] >= o[0] - .011 && q[1] <= o[1] + .011 && q[2] >= o[2] - .011 && q[3] <= o[3] + .011;
  if (!ok(IN) && !ok(OUTD)) return false; if (d.small && topAt(L, x, z, me) > 0) return true; if (NOPUT.some(o => hitR(q, o))) return false; if (d.flat) return true;
  return !L.items.some(o => { const e = CAT[o.t]; return o !== me && !skip.includes(o) && !e.flat && !e.wall && !e.small && hitR(q, rectOf(o)); });
}
export function spotsOf(L) { // 配置から、2人それぞれの居場所を決める。自分の部屋の家具を優先し、同じ席は取り合わない
  setWalk(L.items.filter(i => { const d = CAT[i.t]; return !d.flat && !d.wall && !d.small; }).map(i => rectOf(i, 1)));
  const S = { a: {}, b: {} }, seatP = new Set(["type", "read", "table", "eat"]), pt = (p, fix) => { const n = nearP(p[0], p[2]); return fix || Math.hypot(n[0] - p[0], n[1] - p[2]) < .16 ? p : [n[0], p[1], n[1]]; };
  for (const k in FIX) for (const w of ["a", "b"]) { const d = FIX[k], p = d.p[w === "a" ? 0 : 1]; S[w][k] = { p: pt(p, d.seat), f: d.f, pose: d.pose, seat: d.seat, via: nearP(p[0], p[2]) }; }
  for (const k in POSE0) { const all = []; L.items.forEach((it, n) => CAT[it.t].use?.filter(u => u[0] === k).forEach((u, j) => { const [x, z] = toWorld(it, u[1], u[3]); all.push({ p: [x, u[2], z], f: u[4] + it.r * H, pose: POSE0[k], seat: u[5], it, j, n, room: roomOf(it.x, it.z), dr: it.t === "dr" }); }));
    let used = null; for (const w of k === "vanity" ? ["b", "a"] : ["a", "b"]) { const c = all.filter(o => o !== used).map(o => [(o.room === w ? 0 : o.room === "l" ? 1 : 2) + (k === "desk" && o.dr && w === "a" ? 3 : 0) + (o.j % 2 === (w === "a" ? 0 : 1) ? 0 : .1) + o.n * .001, o]).sort((x, y) => x[0] - y[0])[0]?.[1];
      if (c) { S[w][k] = { ...c, p: pt(c.p, c.seat || k === "bed" || k === "gym"), via: nearP(c.p[0], c.p[2]) }; used = c; }
      else if (k === "vanity") S[w][k] = S[w].wash; else { const n = nearP(w === "a" ? 1.0 : 1.75, w === "a" ? .1 : -.7); S[w][k] = { p: [n[0], seatP.has(POSE0[k]) ? .06 : k === "bed" ? .05 : 0, n[1]], f: 1.1, pose: POSE0[k], seat: seatP.has(POSE0[k]) ? 1 : 0, via: n, none: 1 }; } } }
  return S;
}
export function blocked(L) { // 玄関から行けなくなった場所
  const o = new Set(), near2 = r => { for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (walk[j * GW + i] && Math.hypot(Math.max(r[0] - cx(i), 0, cx(i) - r[1]), Math.max(r[2] - cz(j), 0, cz(j) - r[3])) < .5) return true; return false; };
  for (const [n, x, z] of [["キッチン", -.9, 1.5], ["お風呂", -2.4, -1.75], ["ベランダ", 7.4, .7], ["玄関側の部屋", -3.8, .55], ["ベランダ側の部屋", 2.9, .5]]) if (!near2([x - .1, x + .1, z - .1, z + .1])) o.add(n);
  for (const i of L.items) { const d = CAT[i.t]; if (!d.flat && !d.wall && !d.small && !near2(rectOf(i, 1))) o.add(d.n); } return [...o];
}

/* ---------- 本体 ---------- */
export function create(canvas, hooks = {}) {
  const hq = !(hooks.low), rn = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  let pr = Math.min(devicePixelRatio || 1, 1.75); rn.setPixelRatio(pr); rn.shadowMap.enabled = true; rn.shadowMap.type = THREE.PCFShadowMap; rn.toneMapping = THREE.ACESFilmicToneMapping; rn.toneMappingExposure = 1.05;
  const scene = new THREE.Scene(); scene.background = C("#efe6d8"); const pm = new THREE.PMREMGenerator(rn); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
  const cam = new THREE.PerspectiveCamera(26, 1, 1, 90), hemi = new THREE.HemisphereLight("#fff6e8", "#b58d6b", 1), sun = new THREE.DirectionalLight("#fff", 2.5); sun.castShadow = true; sun.shadow.mapSize.setScalar(hq ? 2048 : 1024); Object.assign(sun.shadow.camera, { left: -8.8, right: 8.8, top: 7, bottom: -7, near: 1, far: 34 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; sun.shadow.radius = 5; scene.add(hemi, sun);
  const lamp = new THREE.PointLight("#ffb765", 0, 7, 1.6); lamp.position.set(2.3, 1.5, -2.55); const lamp2 = new THREE.PointLight("#ffc987", 0, 10, 1.3); lamp2.position.set(.9, 2.4, .6); const pcl = new THREE.PointLight("#9fd4ff", 0, 2.2, 2); pcl.position.set(-5.5, 1.05, 1.05); scene.add(lamp, lamp2, pcl);
  const R = buildRoom(scene, hq), ch = { a: makeChar("a", hq), b: makeChar("b", hq) }; for (const k in ch) { scene.add(ch[k].root); ch[k].root.visible = false; }
  const lamp3 = new THREE.PointLight("#ffc987", 0, 6.5, 1.5); scene.add(lamp3);
  let S = { hour: 12, wx: "sun", boxes: 0, quilt: true, mochi: false, date: null, a: null, b: null }, first = true;
  const V = { az: 1.12, el: .7, zoom: 1, tx: 0, ty: 0, tz: 0, mode: "auto" }; let snap = true, raf = 0, last = 0, on = false, clock = 0, hump = [0, 0], fps = [], viewT = -9;
  let LAY = parse(), SP = spotsOf(LAY), nodes = [], baked = [], pool = [], edit = false, sel = -1, beds = [], tick = [], glowPc = null;
  const idx = w => w === "a" ? 0 : 1;
  const spot = (sp, w) => { if (sp?.startsWith("see:")) { const i = LAY.items[+sp.slice(4)]; if (i) { const [x, z] = toWorld(i, 0, CAT[i.t].k[3] + .35 + idx(w) * .3), n = nearP(x, z); return { p: [n[0], 0, n[1]], f: Math.atan2(i.x - n[0], i.z - n[1]), pose: "window", via: n }; } } return SP[w][sp] || SP[w].front; };
  const at = (sp, k, w) => spot(sp, w)[k], face = (sp, w) => spot(sp, w).f;
  // 家具を並べ直す。同じ種類と色のものは作り直さず使い回す
  function layout(fresh) {
    for (const n of nodes) { scene.remove(n.g); pool.push(n); } nodes = LAY.items.map(it => { const key = it.t + it.c, k = pool.findIndex(p => p.key === key); let n; if (k >= 0) n = pool.splice(k, 1)[0]; else { n = build(it.t, it.c, R.calTex); n.key = key; const d = CAT[it.t]; if (!d.flat && !d.wall && !d.small) { const [a, b, c, e] = d.k; n.bl = new THREE.Mesh(new THREE.PlaneGeometry((b - a) * 1.4, (e - c) * 1.45).rotateX(-H).translate((a + b) / 2, .006, (c + e) / 2), R.blobM); n.g.add(n.bl); } n.h = new THREE.Box3().setFromObject(n.g).max.y; } n.wall = !!CAT[it.t].wall; scene.add(n.g); return n; });
    for (const p of pool) p.g.traverse(o => o.geometry?.dispose()); pool = []; R.surf(LAY.s); arrange(fresh);
  }
  function put3(i) { const it = LAY.items[i], g = nodes[i].g; if (CAT[it.t].wall) { g.position.set(it.x, it.z, Z0); g.rotation.y = 0; } else { g.position.set(it.x, CAT[it.t].small ? topAt(LAY, it.x, it.z, it) : 0, it.z); g.rotation.y = it.r * H; } }
  function arrange(fresh) {
    nodes.forEach((_, i) => put3(i)); SP = spotsOf(LAY); beds = nodes.filter(n => n.shape); tick = []; for (const n of nodes) for (const o of n.dyn) if (o.userData.hand) tick.push(o);
    const L = nodes.find(n => n.lamp); lamp.userData.on = !!L; if (L) lamp.position.set(L.g.position.x + .06, L.lamp, L.g.position.z + .38);
    const dk = LAY.items.find(i => i.t === "dk") || LAY.items.find(i => i.t === "de"); glowPc = dk; if (dk) { const [x, z] = toWorld(dk, 0, .2); pcl.position.set(x, 1.05, z); }
    bake(); extras(); hump = [-1, -1]; for (const w of ["a", "b"]) { const c = ch[w]; if (!c.spot) continue; if (fresh) place(c, c.spot); else if (!c.arr) goTo(c, c.spot, c.want, true); }
  }
  function extras() { for (const n of nodes) for (const o of n.dyn) { if (o.userData.quilt) o.visible = S.quilt; if (o.userData.box) o.visible = o.userData.box <= S.boxes; } }
  function bake() { // ふだんは家具をまとめて描き、描画回数を減らす。模様替え中だけ1つずつに分ける
    for (const m of baked) { scene.remove(m); m.geometry.dispose(); } baked = []; for (const n of nodes) { for (const m of n.st) m.visible = edit; if (n.bl) n.bl.visible = edit; } if (edit) return;
    const G = {}, B = []; for (const n of nodes) { n.g.updateMatrixWorld(true); for (const m of n.st) (G[(n.wall ? "n:" : "") + m.userData.key] ||= []).push(m.geometry.clone().applyMatrix4(n.g.matrixWorld)); if (n.bl) B.push(n.bl.geometry.clone().applyMatrix4(n.g.matrixWorld)); }
    for (const k in G) { const m = mesh(mergeGeometries(G[k]), MATS[k.replace("n:", "")]); m.userData.n = k.startsWith("n:"); baked.push(m); } if (B.length) baked.push(new THREE.Mesh(mergeGeometries(B), R.blobM)); for (const m of baked) scene.add(m); for (const l of [...Object.values(G), B]) for (const g of l) g.dispose();
  }
  function place(c, sp) { const p = at(sp, "p", c.w); c.pos.set(...p); c.yaw = face(sp, c.w); c.path = []; c.spot = sp; c.arr = true; }
  function goTo(c, sp, pose, again) {
    if (c.spot === sp && !again) { c.want = pose || at(sp, "pose", c.w); return; }
    const from = c.spot && c.arr ? (at(c.spot, "via", c.w) || [c.pos.x, c.pos.z]) : [c.pos.x, c.pos.z], to = at(sp, "via", c.w) || [at(sp, "p", c.w)[0], at(sp, "p", c.w)[2]];
    c.path = [...(c.spot && c.arr && at(c.spot, "via", c.w) ? [from] : []), ...route(from[0], from[1], to[0], to[1]), to]; c.spot = sp; c.arr = false; c.want = pose || at(sp, "pose", c.w);
  }
  // st: {spot,pose,out}
  function apply(w, st) { const c = ch[w]; if (!st) return; c.st = st;
    if (first) { c.home = !st.out; if (!st.out) { place(c, st.spot); c.want = st.pose || at(st.spot, "pose", w); c.vis = 1; } else { place(c, "door"); c.vis = 0; } return; }
    if (st.out) { if (c.home) { c.home = false; goTo(c, "door", "stand"); } } else { if (!c.home) { c.home = true; if (c.vis < .05) place(c, "door"); } goTo(c, st.spot, st.pose); } }
  function setState(s) { S = { ...S, ...s }; extras(); R.mochi.visible = S.mochi; if (s.date) drawCal(s.date); apply("a", S.a); apply("b", S.b); first = false; viewT = -9; }
  function drawCal(d) { const g = R.cal.getContext("2d"); g.fillStyle = "#fffdf7"; g.fillRect(0, 0, 256, 320); g.fillStyle = "#c65b4b"; g.fillRect(0, 0, 256, 64); g.fillStyle = "#fff"; g.font = "bold 38px sans-serif"; g.textAlign = "center"; g.fillText(`${d.m}月`, 128, 46); g.fillStyle = d.w === 0 ? "#c65b4b" : d.w === 6 ? "#4d6a9a" : "#3a3540"; g.font = "bold 138px sans-serif"; g.fillText(d.d, 128, 208); g.font = "bold 36px sans-serif"; g.fillText("日月火水木金土"[d.w] + "曜日", 128, 276); R.calTex.needsUpdate = true; }
  V.lying = c => c.spot === "gym" && (c.want === "pushup" || c.want === "situp" || c.want === "train" && Math.floor(c.t / 9) % 4 > 1); // 寝そべる種目は横から見せる
  const TRAIN = ["curl", "squat", "pushup", "situp"];
  function animate(c, dt) {
    c.t += dt; const { body, head, arms, legs, root, props } = c, t = c.t; let pose = c.want || "stand"; const moving = c.path.length > 0, T = at(c.spot || "door", "p", c.w);
    if (moving) { const [x, z] = c.path[0], dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz), v = 1.7 * dt; let dy = Math.atan2(dx, dz) - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 9); c.pos.y = lerp(c.pos.y, 0, Math.min(1, dt * 10)); if (d <= v) { c.pos.x = x; c.pos.z = z; c.path.shift(); } else { c.pos.x += dx / d * v; c.pos.z += dz / d * v; } pose = "walk"; }
    else { const k = Math.min(1, dt * 5), pace = pose === "clean" ? Math.sin(t * .55) * .75 : 0; c.pos.x = lerp(c.pos.x, T[0] + pace, k); c.pos.y = lerp(c.pos.y, T[1], k); c.pos.z = lerp(c.pos.z, T[2], k); let f = c.spot ? face(c.spot, c.w) : 0; if (c.spot === "front") f = V.az; if (V.lying?.(c)) f += 1.35; if (pose === "clean") f = Math.cos(t * .55) > 0 ? H : -H; let dy = f - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 6); c.arr = true; }
    if (pose === "train") pose = TRAIN[Math.floor(t / 9) % 4]; // 筋トレは種目を順に回す
    if (c.act && !moving) { c.act.t -= dt; if (c.act.t <= 0) c.act = null; else pose = c.act.pose; }
    const seat = !moving && !!at(c.spot || "door", "seat", c.w), P = POSE[pose] || POSE.stand, v = c.v, k = Math.min(1, dt * 8), sleep = pose === "sleep" && !moving, s = Math.sin(t * 8.5), br = Math.sin(t * 1.9);
    const tg = { ax: P.ax, az: P.az, lx: seat ? -1.45 : P.lx, hx: P.hx, bx: P.bx, y: seat ? 0 : P.y, lie: sleep || P.lie ? 1 : 0, prone: P.prone ? 1 : 0 }; for (const n in tg) v[n] = lerp(v[n] ?? tg[n], tg[n], k);
    // 全身の向き：あおむけ・うつぶせ
    const up = pose === "situp" ? (.5 - .5 * Math.cos(t * 2.4)) : 0, pump = pose === "pushup" ? (.5 - .5 * Math.cos(t * 3)) : 0;
    root.position.copy(c.pos); root.rotation.order = "YXZ"; root.rotation.set(-H * v.lie * (1 - up * .62) + H * v.prone * .97, c.yaw, 0);
    if (c.spot === "bed") { root.position.y += v.lie * .1; root.position.x += Math.sin(c.yaw) * v.lie * .2; root.position.z += Math.cos(c.yaw) * v.lie * .2; } else { const o = v.lie * .45 * (1 - up * .5) - v.prone * .6; root.position.x += Math.sin(c.yaw) * o; root.position.z += Math.cos(c.yaw) * o; root.position.y += v.lie * .38 * (1 - up * .4) + v.prone * (.4 + pump * .13); }
    const hop = pose === "cheer" ? Math.abs(Math.sin(t * 6)) * .14 : pose === "dance" ? Math.abs(Math.sin(t * 5)) * .09 : 0, sq = pose === "squat" ? (.5 - .5 * Math.cos(t * 2.8)) : 0;
    body.position.y = v.y + (pose === "walk" ? Math.abs(s) * .035 : 0) + hop - sq * .14; body.rotation.set(v.bx + sq * .25, pose === "dance" ? Math.sin(t * 2.5) * .35 : 0, pose === "walk" ? s * .05 : pose === "stretch" ? Math.sin(t * 1.2) * .34 : pose === "dance" ? Math.sin(t * 5) * .16 : pose === "game" ? Math.sin(t * 2.3) * .07 : 0); body.scale.set(1 + br * .008, 1 - br * .008, 1 + br * .01);
    legs.forEach((l, i) => { const q = i ? 1 : -1; l.position.y = v.y + (seat ? .1 : .07) + hop; l.position.z = seat ? .2 : .02; l.rotation.set(pose === "walk" ? s * q * .7 : v.lx + (c.spot === "sofa" && seat ? Math.sin(t * 1.4 + i) * .08 : 0), 0, seat ? q * .12 : sq * q * .4); });
    arms.forEach((a, i) => { const q = i ? 1 : -1; let x = v.ax, z = v.az; switch (pose) {
      case "walk": x += -s * q * .55; break; case "type": x += Math.sin(t * 15 + i * 2.2) * .09; break; case "game": x += Math.sin(t * 19 + i * 2) * .035; break;
      case "wave": if (i) { x = .1; z = 2.35 + Math.sin(t * 8) * .35; } break; case "cheer": z += Math.sin(t * 12 + i) * .15; break; case "curl": x -= (1 - Math.cos(t * 3.2 + i * Math.PI)) * .95; break;
      case "pushup": z += pump * -.12; break; case "cook": x += Math.sin(t * 5) * .1; z += i ? Math.cos(t * 5) * .1 : 0; break; case "eat": if (i) x -= Math.max(0, Math.sin(t * 2.2)) * .62; break;
      case "hang": x += Math.sin(t * 2 + i) * .14; break; case "clean": x += Math.sin(t * 4) * .1; break; case "brush": if (i) { x = -2.05 + Math.sin(t * 16) * .05; z = -.62; } break; case "dance": z = 1.5 + Math.sin(t * 5 + i * Math.PI) * 1.1; x = -.3; break;
      case "bathe": x += Math.sin(t * 1.1 + i) * .08; break; } if ((pose === "coffee" || pose === "table") && Math.sin(t * .55) > .8) x -= .35; a.rotation.set(x, 0, q * z); });
    const sip = (pose === "coffee" || pose === "table") && Math.sin(t * .55) > .8; c.sip = lerp(c.sip || 0, sip ? 1 : 0, Math.min(1, dt * 5)); props.mug.position.set(0, (pose === "table" ? .47 : .33) + c.sip * (pose === "table" ? .06 : .14), .4 + c.sip * .02); props.mug.rotation.x = -c.sip * .5;
    if (pose === "cook") { props.pan.position.y = .38 + Math.max(0, Math.sin(t * 5)) * .03; props.pan.rotation.x = Math.sin(t * 5) * .1; } if (pose === "brush") props.tooth.position.x = .1 + Math.sin(t * 16) * .02;
    for (const n in props) props[n].visible = !moving && c.vis > .5 && (Array.isArray(P.prop) ? P.prop.includes(n) : P.prop === n);
    const look = sleep || v.lie > .3 || v.prone > .3 ? 0 : Math.sin(t * .37 + idx(c.w) * 2) * .22 * (["walk", "wave", "game", "type", "brush"].includes(pose) ? .2 : 1); head.rotation.set(v.hx + br * .012 + (pose === "eat" ? Math.max(0, Math.sin(t * 2.2)) * .08 : 0), look, pose === "wave" ? .1 : Math.sin(t * .8) * .03);
    c.ears.forEach((e, i) => { e.rotation.x = (pose === "walk" ? -Math.abs(s) * .12 : 0) - hop * 1.5 + (Math.sin(t * 1.3 + i) > .985 ? .25 : 0); });
    const joy = pose === "cheer" || pose === "dance" || pose === "bathe", bl = sleep || (t % 4.3) < .13 || joy; c.eyes.forEach(([e, z]) => { e.visible = !bl; z.visible = bl; z.rotation.z = joy ? Math.PI : 0; });
    if (!c.home && c.arr && c.spot === "door") c.vis = Math.max(0, c.vis - dt * 2.5); else if (c.home) c.vis = Math.min(1, c.vis + dt * 2.5); root.visible = c.vis > .02; root.scale.setScalar(1.16 * (.2 + .8 * c.vis));
    c.blob.position.y = .02 - c.pos.y / 1.16 + .015; c.blob.scale.setScalar(1.05); c.blob.visible = !seat && v.lie < .1 && v.prone < .1; c.sleeping = sleep;
  }
  // カメラ：auto=家にいる人を画面に収める / all=間取り全体 / a・b=その人を追う
  let hidN = false;
  function cutaway() { // カメラより手前にある高い壁と、その壁の飾りを隠す
    const n = hidN = cam.position.z < Z0 - .1, w = cam.position.x < X0 - .1, set = (q, h) => { q.g.visible = !h; q.c.visible = h; }; set(R.cut.n, n); set(R.cut.w, w); set(R.cut.p, n || w);
    for (const q of nodes) if (q.wall) q.g.visible = !n; for (const m of baked) if (m.userData.n) m.visible = !n;
  }
  function camera(dt) {
    if (edit) { const k = snap ? 1 : Math.min(1, dt * 7), tn = Math.tan(cam.fov * Math.PI / 360), h = canvas.clientHeight || 300, vh = Math.max(.3, 1 - (E.top + E.bot) / h), D = Math.max(E.w / 2 / (tn * cam.aspect), E.h / 2 / (tn * vh)) / V.zoom; snap = false;
      V.tx = lerp(V.tx, E.x, k); V.ty = lerp(V.ty, E.y || 0, k); V.tz = lerp(V.tz, E.z, k); V.ea = lerp(V.ea ?? V.az, V.az, k); V.ee = lerp(V.ee ?? V.el, V.el, k); V.D = lerp(V.D || D, D, k); cam.position.set(V.tx + Math.sin(V.ea) * Math.cos(V.ee) * V.D, V.ty + Math.sin(V.ee) * V.D, V.tz + Math.cos(V.ea) * Math.cos(V.ee) * V.D); cam.lookAt(V.tx, V.ty, V.tz); const w = canvas.clientWidth || 300; cam.setViewOffset(w, h, 0, (E.bot - E.top) / 2, w, h); R.upper.visible = false; return; }
    const c = ch[V.mode], here = ["a", "b"].map(w => ch[w]).filter(c => c.home && c.vis > .3); let x = .75, y = -.1, z = .05, span = 11.6;
    if (c && c.vis > .3) { x = c.pos.x; y = .45; z = c.pos.z; span = 5.2; }
    else if (V.mode !== "all" && here.length) { x = here.reduce((n, c) => n + c.pos.x, 0) / here.length; z = here.reduce((n, c) => n + c.pos.z, 0) / here.length; y = .15; const d = here[1] ? [here[0].pos.x - here[1].pos.x, here[0].pos.z - here[1].pos.z] : [0, 0], w = Math.abs(d[0] * Math.cos(V.az) - d[1] * Math.sin(V.az)), h = Math.abs(d[0] * Math.sin(V.az) + d[1] * Math.cos(V.az)) * Math.sin(V.el); span = clamp(Math.max(w + 3.6, h * cam.aspect * 1.5 + 4.4), 6.6, 11.6); }
    const k = snap ? 1 : Math.min(1, dt * 3); snap = false; V.tx = lerp(V.tx, x, k); V.ty = lerp(V.ty, y, k); V.tz = lerp(V.tz, z, k); V.sp = lerp(V.sp || span, span, k); const tn = Math.tan(cam.fov * Math.PI / 360), D = Math.max(V.sp / 2 / (tn * cam.aspect), V.sp * .4 / tn) / V.zoom;
    cam.position.set(V.tx + Math.sin(V.az) * Math.cos(V.el) * D, V.ty + Math.sin(V.el) * D, V.tz + Math.cos(V.az) * Math.cos(V.el) * D); cam.lookAt(V.tx, V.ty, V.tz);
    R.upper.visible = Math.sin(V.az) > .35 && V.mode !== "all" && V.tx > -.9 && !here.some(c => c.pos.x < -2.1); // 奥の部屋に人がいるときは、キッチンの上の棚で隠さない
  }
  function humps() { for (const n of beds) { const it = LAY.items[nodes.indexOf(n)], v = [0, 0]; ["a", "b"].forEach((w, i) => { const q = SP[w].bed; if (q.it === it) v[q.j] = Math.max(0, hump[i]); }); n.shape(...v); } }
  function frame(dt) {
    clock += dt; const hr = edit ? 11 : S.hour, L = lightAt(hr, edit ? "sun" : S.wx); // 模様替え中は色が分かるよう昼の光にする
    scene.background.copy(L.bg); hemi.intensity = L.hi * 1.15; scene.environmentIntensity = .28 * L.hi; sun.color.copy(L.sun); sun.intensity = L.si; const h = clamp((hr - 6) / 12, 0, 1), day = hr > 6 && hr < 18.4; const a = day ? lerp(1.35, .1, h) : .7, e = day ? .35 + Math.sin(h * Math.PI) * .6 : .95; sun.position.set(Math.sin(a) * Math.cos(e) * 14, Math.sin(e) * 14, Math.cos(a) * Math.cos(e) * 14);
    const asleep = !edit && ["a", "b"].every(w => !ch[w].home || ch[w].sleeping), any = ch.a.home || ch.b.home, dim = edit ? 1 : !any ? .25 : asleep ? .1 : 1; R.dim = lerp(R.dim ?? dim, dim, Math.min(1, dt * 2)); lamp.intensity = lamp.userData.on ? L.lamp * 9 * R.dim : 0; lamp2.intensity = L.lamp * 15 * R.dim; const far = ["a", "b"].map(w => ch[w]).filter(c => c.home && c.vis > .3 && (c.pos.x < -1.9 || c.pos.z > .1 && c.pos.x > 2.4)).map(c => c.pos)[0]; if (far) lamp3.position.set(far.x < -1.9 ? (far.z > 0 ? -4.4 : -3.6) : 5, 2.2, far.z > 0 ? 1.4 : -1.4); lamp3.intensity = lerp(lamp3.intensity, far ? L.lamp * 11 * Math.max(.25, R.dim) : 0, Math.min(1, dt * 3)); GLOW.nl.emissiveIntensity = L.lamp * 1.6 * Math.max(.5, R.dim); GLOW.shade.emissiveIntensity = L.lamp * 1.5 * R.dim; GLOW.bulb.emissiveIntensity = L.lamp * (2.2 + Math.sin(clock * 1.6) * .15) * Math.max(.6, R.dim);
    const pc = ["a", "b"].some(w => !edit && ch[w].spot === "desk" && ch[w].arr && ch[w].home && SP[w].desk.it === glowPc && glowPc); GLOW.screen.color.set(pc ? "#cfeaff" : "#20242c"); pcl.intensity = pc ? .5 + L.lamp * 1.4 : 0; GLOW.rgb.color.setHSL(clock * .07 % 1, pc ? .8 : .1, pc ? .65 : .25);
    if (clock - viewT > (S.wx === "rain" || S.wx === "snow" ? .1 : 5)) { viewT = clock; drawView(R, L, S.hour, S.wx, clock); }
    R.duck.position.y = .43 + Math.sin(clock * 1.7) * .012; R.duck.rotation.y = clock * .2; const wet = S.wx === "rain", sn = S.wx === "snow"; R.rain.visible = wet; R.snow.visible = sn;
    if (wet || sn) { const P = (wet ? R.rain : R.snow).geometry.attributes.position, q = R.rainS; for (let i = 0; i < 150; i++) { const x = 6.9 + q[i * 3] * 3.2, z = -4.4 + q[i * 3 + 1] * 8.8, y = 3.4 - (q[i * 3 + 2] * 4.4 + clock * (wet ? 7 : .7)) % 4.4; if (wet) { P.setXYZ(i * 2, x, y, z); P.setXYZ(i * 2 + 1, x + .02, y + .26, z); } else P.setXYZ(i, x + Math.sin(clock + i) * .12, y, z); } P.needsUpdate = true; }
    animate(ch.a, dt); animate(ch.b, dt); if (edit) ch.a.root.visible = ch.b.root.visible = false; const nd = ["a", "b"].some(w => !ch[w].arr && Math.hypot(ch[w].pos.x + 6.3, ch[w].pos.z + .55) < 1.1); R.door.rotation.y = lerp(R.door.rotation.y, nd ? 1.0 : 0, Math.min(1, dt * 5));
    for (const o of tick) o.rotation.z = -(S.hour % 12) / (o.userData.hand === 12 ? 12 : 1) * Math.PI * 2;
    const t = ["a", "b"].map(w => ch[w].sleeping && !edit ? 1 : 0); if (Math.abs(t[0] - hump[0]) + Math.abs(t[1] - hump[1]) > .002) { hump = hump[0] < 0 ? t : hump.map((v, i) => { const n = lerp(v, t[i], Math.min(1, dt * 4)); return Math.abs(n - t[i]) < .002 ? t[i] : n; }); humps(); }
    camera(dt); cutaway(); rn.render(scene, cam); hooks.onFrame?.();
  }
  function loop(ts) { if (!on) return; raf = requestAnimationFrame(loop); const el = ts - last; if (el < 30) return; last = ts; const dt = Math.min(.1, el / 1000); frame(dt);
    fps.push(el); if (fps.length > 45) { const m = fps.sort((a, b) => a - b)[22]; fps = []; if (m > 52 && pr > .8) { pr = Math.max(.8, pr * .82); rn.setPixelRatio(pr); resize(); } } } // 重い端末では解像度を下げる
  function resize() { const w = canvas.clientWidth || 300, h = canvas.clientHeight || 300; rn.setSize(w, h, false); cam.aspect = w / h; if (!edit) cam.clearViewOffset(); cam.updateProjectionMatrix(); }
  // 操作：1本指で回す、2本指で拡大、タップで家具やキャラを選ぶ
  const ray = new THREE.Raycaster();
  /* ----- 模様替え ----- */
  const E = { x: 0, z: 0, w: 7, h: 14, top: 0, bot: 0, keep: null }; let drag = null, pa = 0;
  const FOC = { l: [2.0, -1.4, 5.4, 8.2], a: [-4.8, 1.5, 4.6, 5], b: [4.7, 1.5, 4.6, 5.6], all: [.85, 0, 6.9, 13.6] };
  const mark = new THREE.Group(); { const g = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: "#2f7bf6", depthTest: false, transparent: true })), p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-H), new THREE.MeshBasicMaterial({ color: "#2f7bf6", transparent: true, opacity: .28, depthTest: false })); g.renderOrder = p.renderOrder = 9; mark.add(g, p); mark.visible = false; scene.add(mark); }
  const boxOf = i => { const it = LAY.items[i], d = CAT[it.t]; if (d.wall) return new THREE.Box3(new THREE.Vector3(it.x + d.k[0], it.z + d.k[2], Z0), new THREE.Vector3(it.x + d.k[1], it.z + d.k[3], Z0 + .22)); const r = rectOf(it), y = nodes[i].g.position.y; return new THREE.Box3(new THREE.Vector3(r[0], y, r[2]), new THREE.Vector3(r[1], y + Math.max(.06, nodes[i].h), r[3])); };
  function markSel(bad) { mark.visible = edit && sel >= 0; if (!mark.visible) return; const b = boxOf(sel), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); mark.children[0].position.copy(c); mark.children[0].scale.copy(s); mark.children[1].position.set(c.x, b.min.y + .02, c.z); mark.children[1].scale.set(s.x, 1, s.z); for (const o of mark.children) o.material.color.set(bad ? "#e5484d" : "#2f7bf6"); }
  const info1 = () => { const it = LAY.items[sel]; if (!it) return null; const d = CAT[it.t]; return { i: sel, t: it.t, n: d.n, c: it.c, cols: d.cols, wall: !!d.wall, small: !!d.small }; };
  function select(i) { sel = i; const w = i >= 0 && CAT[LAY.items[i].t].wall; if (w && !E.wv) { E.wv = [V.az, V.el, V.zoom, E.x, E.z, E.w, E.h]; V.az = .12 + Math.round((V.az - .12) / (H * 4)) * H * 4; V.el = .42; V.zoom = 1; E.x = clamp(LAY.items[i].x, .4, 3.8); E.z = -2.6; E.y = 1.35; E.w = 5; E.h = 3.4; } else if (!w && E.wv) { [V.az, V.el, V.zoom, E.x, E.z, E.w, E.h] = E.wv; E.wv = null; E.y = 0; } // 壁かざりは正面から見せる
    markSel(); hooks.onSelect?.(info1()); }
  const riders = it => CAT[it.t].top ? LAY.items.filter(o => CAT[o.t].small && inR(o.x, o.z, rectOf(it, 2), .03)) : []; // 上に載っている小物は一緒に動かす
  function moveTo(it, x, z, on) { const x0 = it.x, z0 = it.z; it.x = x; it.z = z; for (const o of on) { o.x += x - x0; o.z += z - z0; } }
  function slide(it, x, z, on) { // 行ける所まで寄せる。行き先が空いていればそのまま移る
    const cm = v => Math.round(v * 100) / 100, ok = (x, z) => fits(LAY, it, x, z, it.r, on); if (ok(cm(x), cm(z))) { moveTo(it, cm(x), cm(z), on); return true; }
    let [u, v] = [it.x, it.z]; for (const s of [.05, .01]) for (let n = 0, go = 1; go && n < 400; n++) { go = 0; const a = cm(u + Math.sign(x - u) * s), b = cm(v + Math.sign(z - v) * s); if (Math.abs(x - u) >= s && ok(a, v)) u = a, go = 1; if (Math.abs(z - v) >= s && ok(u, b)) v = b, go = 1; } moveTo(it, u, v, on); return Math.hypot(x - u, z - v) < .06; }
  function seek(it, x, z, r, max, on = []) { const cm = v => Math.round(v * 100) / 100; if (fits(LAY, it, cm(x), cm(z), r, on)) return [cm(x), cm(z)]; const P = [], n = Math.ceil(max / .05), u0 = Math.round(x / .05), v0 = Math.round(z / .05); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const u = (u0 + a) * .05, v = (v0 + b) * .05, q = Math.hypot(u - x, v - z); if (q <= max && u > -6.8 && u < 8 && v > -3.2 && v < 3.2) P.push([q, cm(u), cm(v)]); } P.sort((a, b) => a[0] - b[0]); for (const [, u, v] of P) if (fits(LAY, it, u, v, r, on)) return [u, v]; return null; }
  function change(f) { const was = dump(LAY); f(); const now = dump(LAY); if (now === was) return false; layout(); markSel(); hooks.onEdit?.(was, now); return true; }
  const ops = {
    turn() { const it = LAY.items[sel]; if (!it || CAT[it.t].wall) return "ok"; const on = riders(it), r = (it.r + 1) % 4, p = seek(it, it.x, it.z, r, 1.2, on); if (!p) return "狭くて回せません。広い所へ動かしてから回してください"; change(() => { for (const o of on) { const dx = o.x - it.x, dz = o.z - it.z; o.x = p[0] + dz; o.z = p[1] - dx; o.r = (o.r + 1) % 4; } it.x = p[0]; it.z = p[1]; it.r = r; }); return "ok"; },
    color(c) { const it = LAY.items[sel]; if (it) change(() => { it.c = c; }); hooks.onSelect?.(info1()); },
    remove() { if (sel < 0) return; const i = sel; sel = -1; change(() => LAY.items.splice(i, 1)); select(-1); },
    nudge(a, b) { const it = LAY.items[sel]; if (!it) return; const w = CAT[it.t].wall, s = Math.sin(V.az), c = Math.cos(V.az), u = a * c + b * s, v = b * c - a * s, q = Math.abs(u) > Math.abs(v); change(() => w ? slide(it, it.x + a * .05, it.z - b * .05, []) : slide(it, it.x + (q ? Math.sign(u) * .05 : 0), it.z + (q ? 0 : Math.sign(v) * .05), riders(it))); },
    add(t) { if (LAY.items.length >= MAX) return `置けるのは${MAX}個までです`; const d = CAT[t], it = { t, x: 0, z: 0, r: 0, c: 0 }; let p; if (d.wall) { for (const z of [1.65, 1.2, 2.2]) for (const x of [3.6, 2.4, 4.6, .4, -.9, 1.94]) if (!p && fits(LAY, it, x, z) && !LAY.items.some(o => CAT[o.t].wall && Math.abs(o.x - x) < CAT[o.t].k[1] + d.k[1] && Math.abs(o.z - z) < .5)) p = [x, z]; p ||= [clamp(E.x, -1.6 - d.k[0], 5.5 - d.k[1]), 1.6]; } else { for (const r of [0, 1]) if (!p) { p = seek(it, E.x, E.z, r, 1.9); it.r = r; } if (!p) for (const r of [0, 1]) if (!p) { p = seek(it, E.x, E.z, r, 8); it.r = r; } }
      if (!p) return "置ける場所がありません。先に何かをしまってください"; it.x = p[0]; it.z = p[1]; change(() => LAY.items.push(it)); sel = LAY.items.length - 1; if (Math.hypot(it.x - E.x, it.z - E.z) > 1.5 && !d.wall) { E.x = it.x; E.z = it.z; } select(sel); return d.wall ? "ok" : it.x > 6.8 ? "at:v" : "at:" + roomOf(it.x, it.z); },
    surf(i, v) { change(() => { LAY.s[i] = v; }); },
    look(k) { if (E.wv) select(-1); const f = FOC[k]; [E.x, E.z, E.w, E.h] = f; V.zoom = 1; },
    spin() { if (E.wv) select(-1); V.az += H; },
    wall() { const it = LAY.items[sel]; return it && CAT[it.t].wall; },
  };
  function thumb(t) { // 一覧に出す小さな絵
    const n = build(t, 0, R.calTex), g = n.g, sc = thumb.s ||= (() => { const s = new THREE.Scene(); s.background = C("#f6efe4"); s.environment = scene.environment; s.environmentIntensity = .5; const l = new THREE.DirectionalLight("#fff", 2.6); l.position.set(2, 4, 3); s.add(l, new THREE.HemisphereLight("#fff", "#c9ad92", 1)); return s; })(); sc.add(g); const b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2, k = new THREE.PerspectiveCamera(24, 1, .05, 60), w = CAT[t].wall, d = r / Math.tan(12 * Math.PI / 180) * (w ? 1 : .92); k.position.set(c.x + (w ? .1 : .55) * d, c.y + (w ? .05 : .5) * d, c.z + (w ? 1 : .68) * d); k.lookAt(c);
    const p0 = rn.getPixelRatio(), sh = rn.shadowMap.enabled; rn.setPixelRatio(1); rn.setSize(112, 112, false); rn.render(sc, k); const o = document.createElement("canvas"); o.width = o.height = 112; o.getContext("2d").drawImage(canvas, 0, 0); sc.remove(g); g.traverse(q => q.geometry?.dispose()); rn.setPixelRatio(p0); resize(); return o.toDataURL("image/jpeg", .82);
  }
  function setEdit(v) { if (edit === v) return; edit = v; sel = -1; drag = null; E.wv = null; E.y = 0; mark.visible = false; if (v) { V.ea = V.ee = undefined; E.keep = [V.az, V.el, V.zoom]; V.az = 1.5; V.el = 1.12; V.D = 0; ops.look("all"); snap = true; } else { [V.az, V.el, V.zoom] = E.keep; snap = true; for (const w of ["a", "b"]) if (ch[w].spot) place(ch[w], ch[w].spot); } bake(); hump = [-1, -1]; resize(); }
  const rayAt = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam); return ray.ray; };
  function itemAt(e) { const q = rayAt(e), p = new THREE.Vector3(); let best = -1, bd = 1e9; LAY.items.forEach((it, i) => { const d = CAT[it.t]; if (d.wall && hidN) return; const b = boxOf(i), s = b.getSize(new THREE.Vector3()); b.expandByVector(new THREE.Vector3(Math.max(0, .34 - s.x) / 2, 0, Math.max(0, .34 - s.z) / 2)); if (!q.intersectBox(b, p)) return; const k = p.distanceTo(q.origin) + (d.flat ? 50 : 0) - (d.small || !d.wall && s.x * s.z < .2 ? 1.2 : 0) - (i === sel && !d.flat ? .3 : 0); if (k < bd) bd = k, best = i; }); return best; }
  function grab(e, plane) { return rayAt(e).intersectPlane(plane, new THREE.Vector3()); }
  function dragStart(e) { const it = LAY.items[sel], w = CAT[it.t].wall, pl = w ? new THREE.Plane(new THREE.Vector3(0, 0, 1), -(Z0 + .1)) : new THREE.Plane(new THREE.Vector3(0, 1, 0), -(nodes[sel].g.position.y + .05)), h = grab(e, pl); if (h) drag = { it, w, pl, dx: it.x - h.x, dz: it.z - (w ? h.y : h.z), was: dump(LAY), on: riders(it) }; }
  function dragMove(e) { const h = grab(e, drag.pl); if (!h) return; const g = v => Math.round(v * 20) / 20, x = g(h.x + drag.dx), z = g((drag.w ? h.y : h.z) + drag.dz), ok = slide(drag.it, x, z, drag.on); LAY.items.forEach((o, i) => { if (o === drag.it || CAT[o.t].small) put3(i); }); markSel(!ok); }
  function dragEnd() { const d = drag; drag = null; const now = dump(LAY); if (now !== d.was) { arrange(); hooks.onEdit?.(d.was, now); } markSel(); }
  const pts = new Map(); let moved = 0, pd = 0; 
  canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) { moved = 0; if (edit && sel >= 0 && itemAt(e) === sel) dragStart(e); } else if (drag) dragEnd(); pd = 0; });
  canvas.addEventListener("pointermove", e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (edit) { if (drag) { if (moved > 5) dragMove(e); return; } const u = 2 * V.D * Math.tan(cam.fov * Math.PI / 360) / (canvas.clientHeight || 300) / pts.size, s = Math.sin(V.az), k = Math.cos(V.az); E.x = clamp(E.x - dx * u * k - dy * u * s, -7, 8.4); E.z = clamp(E.z + dx * u * s - dy * u * k, -3.6, 3.6); if (pts.size > 1) { moved += 20; const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = Math.atan2(b[1] - a[1], b[0] - a[0]); if (pd) { V.zoom = clamp(V.zoom * d / pd, .7, 5); let q = r - pa; q = Math.atan2(Math.sin(q), Math.cos(q)); V.az += q; } pd = d; pa = r; } return; } if (pts.size === 1) { V.az -= dx * .006; V.el = clamp(V.el + dy * .005, .15, 1.5); } else { moved += 20; const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) V.zoom = clamp(V.zoom * d / pd, .55, 3.6); pd = d; } });
  const up = e => { const had = pts.delete(e.pointerId); pd = 0; if (drag) return dragEnd(); if (had && e.type === "pointerup" && moved < 9) edit ? select(itemAt(e)) : pick(e); }; canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up); canvas.addEventListener("wheel", e => { e.preventDefault(); V.zoom = clamp(V.zoom * Math.exp(-e.deltaY * .001), .55, 3.6); }, { passive: false });
  function pick(e) { const r = canvas.getBoundingClientRect(), n = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); let best = null; for (const w of ["b", "a"]) { const q = project(w, .55); if (q && ch[w].vis > .5) { const d = Math.hypot(q.x - (e.clientX - r.left), q.y - (e.clientY - r.top)); if (d < 34 && (!best || d < best[1])) best = [w, d]; } } if (best) return hooks.onPick?.({ who: best[0] }); ray.setFromCamera(n, cam); const h = ray.intersectObjects(R.hits)[0], i = itemAt(e), p = new THREE.Vector3(), d = i >= 0 && ray.ray.intersectBox(boxOf(i), p) ? p.distanceTo(ray.ray.origin) : 1e9; if (h && h.distance < d) return hooks.onPick?.({ spot: h.object.userData.spot }); if (i >= 0) { const t = CAT[LAY.items[i].t]; hooks.onPick?.(t.use ? { spot: t.use[0][0] } : { spot: "see:" + i, name: t.n }); } }
  const tmp = new THREE.Vector3(); function project(w, up = 1.42) { const c = ch[w]; if (c.vis < .05) return null; tmp.copy(c.pos); if (c.sleeping) { tmp.y += .5; tmp.x -= Math.sin(c.yaw) * .35; tmp.z -= Math.cos(c.yaw) * .35; } else tmp.y += up + (at(c.spot || "door", "seat", w) && c.arr ? -.14 : 0) - c.v.prone * .7 - c.v.lie * .6; tmp.project(cam); const r = canvas.getBoundingClientRect(); return { x: (tmp.x + 1) / 2 * r.width, y: (1 - tmp.y) / 2 * r.height }; }
  layout(true); addEventListener("resize", () => on && resize());
  const v3 = new THREE.Vector3(); function pointAt(x, y, z) { v3.set(x, y, z).project(cam); return { x: (v3.x + 1) / 2 * (canvas.clientWidth || 300), y: (1 - v3.y) / 2 * (canvas.clientHeight || 300) }; }
  return { setState, resize, project, pointAt, V, ch, scene, E, ops, thumb, setEdit, select, cat: Object.entries(CAT).map(([t, d]) => ({ t, n: d.n, g: d.g })), groups: GROUPS, wallp: WALLP, floors: FLOORS,
    layout: () => dump(LAY), setLayout(s) { const n = parse(s); if (dump(n) === dump(LAY)) return; const i = sel >= 0 && n.items[sel]?.t === LAY.items[sel]?.t ? sel : -1; LAY = n; layout(!edit); if (edit) select(i); }, surf: () => LAY.s, count: () => LAY.items.length, blocked: () => blocked(LAY), has: k => LAY.items.some(i => CAT[i.t].use?.some(u => u[0] === k)), desks: () => LAY.items.reduce((n, i) => n + (CAT[i.t].use?.some(u => u[0] === "desk") ? 1 : 0), 0), LAY: () => LAY, SP: () => SP,
    start() { if (on) return; on = true; resize(); last = 0; raf = requestAnimationFrame(loop); }, stop() { on = false; cancelAnimationFrame(raf); },
    act(w, pose, t) { ch[w].act = { pose, t }; }, follow(m) { m ||= "auto"; if (V.mode !== m) { V.mode = m; V.zoom = 1; } }, info: () => ({ calls: rn.info.render.calls, tris: rn.info.render.triangles, pr }),
    step(sec) { resize(); for (let t = 0; t < sec; t += .05) { animate(ch.a, .05); animate(ch.b, .05); } snap = true; viewT = -9; R.dim = undefined; frame(.05); hump = [ch.a.sleeping ? 1 : 0, ch.b.sleeping ? 1 : 0]; humps(); frame(.01); } }; // 確認用
}
