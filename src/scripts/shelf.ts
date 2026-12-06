/**
 * 선반 3D 씬
 * - 흰 면 + 검은 외곽선(EdgesGeometry 굵은 선 + 곡면 실루엣용 inverted hull)
 * - 바닥 그림자만 픽셀 디더링(Bayer 8x8)
 * - 물건 hover → 까맣게 반전 + 게시판 이름 툴팁, 클릭 → 게시판 이동
 */
import * as THREE from 'three';
import { playClick } from './sfx';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type RadioKey = 'radio-prev' | 'radio-play' | 'radio-next' | 'radio-exit' | 'radio-vol';
export type ItemKey = 'about' | 'characters' | 'posts' | 'gallery' | 'search' | 'guestbook' | 'bgm' | 'lamp' | 'cat' | 'frame' | `book-${number}` | RadioKey;
export type BoardKey = 'about' | 'characters' | 'posts' | 'gallery' | 'search' | 'guestbook';
export interface ItemInfo {
  label: string;
  sub?: string;
}
export interface ShelfOptions {
  items: Record<ItemKey, ItemInfo>;
  onSelect: (key: ItemKey) => void;
  /** 아래 칸 책등에 쓸 최신 포스트 제목 (왼쪽부터) */
  books?: string[];
  /** 액자에 걸 오늘의 캐릭터 썸네일 주소 */
  frame?: string;
  /** 피규어 자리에 세울 아크릴 스탠드 그림 주소 (없으면 3D 소녀 피규어) */
  stand?: string;
}

/* ------------------------------------------------------------------ */
/* 재질                                                                 */
/* ------------------------------------------------------------------ */
const LINE_PX = 1.25; // 선 두께 (CSS px)
const HULL_PX = 1.25; // 곡면 실루엣 두께 (CSS px)

const fillWhite = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});

/* 디더링 음영: 빛을 덜 받는 면일수록 검은 픽셀이 많아진다 (Bayer 8x8) */
const DITHER_GLSL = /* glsl */ `
  uniform float uPix;
  float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
  float ditherTh() { return bayer8(floor(gl_FragCoord.xy / uPix)) * 0.96 + 0.02; }
`;
export const ditherUniforms = {
  uPix: { value: 2 },
  uLight: { value: new THREE.Vector3(-0.55, 0.75, 0.55).normalize() }, // 앞-왼쪽-위에서 오는 빛
  uNight: { value: 0 }, // 0=낮, 1=밤 (전체가 어두운 디더링)
  uLampOn: { value: 0 }, // 램프 불빛 세기
  uLampPos: { value: new THREE.Vector3() },
};
/** 램프 불빛: 램프 근처일수록 1 */
const LAMP_GLSL = /* glsl */ `
  uniform float uNight;
  uniform float uLampOn;
  uniform vec3 uLampPos;
  float lampLit(vec3 w) { return uLampOn * (1.0 - smoothstep(1.4, 6.4, distance(w, uLampPos))); }
`;
function makeShadeMaterial(opts: { ao: number; strength: number }) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    uniforms: {
      ...ditherUniforms,
      uAO: { value: opts.ao },
      uStrength: { value: opts.strength },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${DITHER_GLSL}
      ${LAMP_GLSL}
      uniform vec3 uLight;
      uniform float uAO;
      uniform float uStrength;
      varying vec3 vN;
      varying vec3 vW;
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        float ndl = dot(n, uLight);
        // 빛을 정면으로 받으면 0, 등지면 uStrength (전환 구간을 좁혀 경계를 또렷하게)
        float shade = smoothstep(0.35, -0.45, ndl);
        float d = shade * uStrength;
        // 선반 안쪽 깊숙한 곳(뒤쪽)은 살짝 어둡게
        d += uAO * smoothstep(0.38, -1.38, vW.z) * 0.22 * step(vW.y, 10.4);
        // 램프 불빛은 그림자를 옅게. 밤에는 불빛 밖이 어두운데,
        // 전체를 고르게 칠하지 않고 그늘진 면 위주로 (밝은 면은 조금만)
        float lit = lampLit(vW);
        d = d * (1.0 - 0.6 * lit) + uNight * (0.1 + 0.3 * shade) * (1.0 - lit);
        if (d > ditherTh()) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        else gl_FragColor = vec4(1.0);
      }`,
  });
}
const fillShade = makeShadeMaterial({ ao: 0, strength: 0.42 });
const fillShadeShelf = makeShadeMaterial({ ao: 1, strength: 0.34 });

/** 물건 아래 접지 그림자 (빛 반대쪽으로 살짝 밀린 디더링 타원) */
const contactMat = new THREE.ShaderMaterial({
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
  uniforms: { ...ditherUniforms },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    ${DITHER_GLSL}
    varying vec2 vUv;
    void main() {
      float r = length(vUv - 0.5) * 2.0;
      float d = (1.0 - smoothstep(0.1, 1.0, r)) * 0.45;
      if (d <= ditherTh()) discard;
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    }`,
});

const fillBlack = fillWhite.clone();
fillBlack.color.set(0x000000);
const fillInk = fillBlack.clone(); // 눈, 단추 등 항상 검은 부분

const lineBlack = new LineMaterial({ color: 0x000000, linewidth: LINE_PX, worldUnits: false });
const lineWhite = new LineMaterial({ color: 0xffffff, linewidth: LINE_PX, worldUnits: false });

const hullUniforms = {
  uWidth: { value: HULL_PX },
  uRes: { value: new THREE.Vector2(1, 1) },
};
function makeHullMaterial(color: number) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { ...hullUniforms, uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
      uniform float uWidth;
      uniform vec2 uRes;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec3 vn = normalize(normalMatrix * normal);
        vec4 cn = projectionMatrix * vec4(vn, 0.0);
        vec2 dir = cn.xy;
        float len = length(dir);
        dir = len > 1e-5 ? dir / len : vec2(0.0);
        clip.xy += dir * uWidth * 2.0 / uRes * clip.w;
        gl_Position = clip;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }`,
  });
}
const hullBlack = makeHullMaterial(0x000000);
const hullWhite = makeHullMaterial(0xffffff);

/* ------------------------------------------------------------------ */
/* 파츠 빌더                                                             */
/* ------------------------------------------------------------------ */

const noRaycast = () => {};

interface PartOpts {
  outline?: boolean; // 곡면 실루엣 필요 여부
  edges?: boolean; // 각진 모서리 선
  threshold?: number;
  ink?: boolean; // 항상 검은 면
  cast?: boolean;
}

function part(geo: THREE.BufferGeometry, o: PartOpts = {}): THREE.Mesh {
  const { outline = false, edges = true, threshold = 28, ink = false, cast = true } = o;
  const mesh = new THREE.Mesh(geo, ink ? fillInk : fillShade);
  mesh.castShadow = cast;
  mesh.userData.isPart = true;
  mesh.userData.ink = ink;
  if (edges && !ink) {
    const eg = new THREE.EdgesGeometry(geo, threshold);
    const lg = new LineSegmentsGeometry().fromEdgesGeometry(eg);
    eg.dispose();
    const line = new LineSegments2(lg, lineBlack);
    line.raycast = noRaycast;
    line.userData.isLine = true;
    mesh.add(line);
  }
  if (outline) {
    const hull = new THREE.Mesh(geo, hullBlack);
    hull.raycast = noRaycast;
    hull.userData.isHull = true;
    mesh.add(hull);
  }
  return mesh;
}

/** 박스 (x,y,z 는 바닥 중앙 기준이 아닌 중심 기준) */
function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, o: PartOpts = {}) {
  const m = part(new THREE.BoxGeometry(w, h, d), o);
  m.position.set(x, y, z);
  return m;
}
function cyl(rt: number, rb: number, h: number, seg = 24, o: PartOpts = {}) {
  return part(new THREE.CylinderGeometry(rt, rb, h, seg), { outline: true, ...o });
}
function sphere(r: number, o: PartOpts = {}) {
  return part(new THREE.SphereGeometry(r, 24, 16), { outline: true, ...o });
}
function capsule(r: number, len: number, o: PartOpts = {}) {
  return part(new THREE.CapsuleGeometry(r, len, 6, 16), { outline: true, ...o });
}
/** a→b 막대 */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, o: PartOpts = {}) {
  const len = a.distanceTo(b);
  const m = part(new THREE.CylinderGeometry(r, r, len, 10), { outline: true, edges: false, ...o });
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
function lathe(points: [number, number][], seg = 28, o: PartOpts = {}) {
  return part(
    new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg),
    { outline: true, threshold: 35, ...o },
  );
}
function tube(pts: THREE.Vector3[], r: number, o: PartOpts = {}) {
  const curve = new THREE.CatmullRomCurve3(pts);
  return part(new THREE.TubeGeometry(curve, 48, r, 8, false), { outline: true, edges: false, ...o });
}

function roundedRectPath(path: THREE.Path, x: number, y: number, w: number, h: number, r: number) {
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r);
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h);
  path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
}

/** 사진 속 선반처럼 모서리가 둥근 사각 프레임(칸막이). (x,y)=좌하단 */
function roundedFrame(x: number, y: number, w: number, h: number, depth: number, r = 0.35, t = 0.09) {
  const shape = new THREE.Shape();
  roundedRectPath(shape, x, y, w, h, r);
  const hole = new THREE.Path();
  roundedRectPath(hole, x + t, y + t, w - 2 * t, h - 2 * t, Math.max(0.02, r - t));
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 });
  geo.translate(0, 0, -depth / 2);
  return part(geo, { threshold: 30, outline: true });
}

function leafShape(len: number, wid: number) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(wid, len * 0.45, 0, len);
  s.quadraticCurveTo(-wid, len * 0.45, 0, 0);
  return s;
}
function leaf(len: number, wid: number) {
  const g = new THREE.ShapeGeometry(leafShape(len, wid), 8);
  const m = part(g, { threshold: 1 });
  // 잎맥
  const ribGeo = new LineSegmentsGeometry().setPositions([0, 0, 0, 0, len * 0.9, 0]);
  const ribLine = new LineSegments2(ribGeo, lineBlack);
  ribLine.raycast = noRaycast;
  ribLine.userData.isLine = true;
  m.add(ribLine);
  return m;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const g = (...children: THREE.Object3D[]) => {
  const grp = new THREE.Group();
  children.forEach((c) => grp.add(c));
  return grp;
};
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0): T => {
  o.position.set(x, y, z);
  o.rotation.y = ry;
  return o;
};

/* ------------------------------------------------------------------ */
/* 선반 본체                                                             */
/* ------------------------------------------------------------------ */
const W = 8; // 폭 (1 unit ≈ 10cm)
const D = 3; // 깊이
const POST = 0.14;
const BOARD_T = 0.12;
const BOARDS = [0.45, 3.75, 7.05, 10.35]; // 각 판 아랫면 높이
const top = (i: number) => BOARDS[i] + BOARD_T; // 판 윗면

function buildShelf() {
  const s = new THREE.Group();
  const H = BOARDS[3] + BOARD_T;
  const hx = W / 2 - POST / 2;
  const hz = D / 2 - POST / 2;
  // 기둥
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      s.add(box(POST, H, POST, sx * hx, H / 2, sz * hz));
      const foot = cyl(0.09, 0.09, 0.05, 16);
      foot.position.set(sx * hx, 0.025, sz * hz);
      s.add(foot);
    }
  // 판 + 레일
  for (const b of BOARDS) {
    s.add(box(W + 0.04, BOARD_T, D + 0.04, 0, b + BOARD_T / 2, 0));
    const ry = b - 0.09;
    for (const sz of [-1, 1]) s.add(box(W - 2 * POST, 0.18, 0.05, 0, ry, sz * (D / 2 - 0.05)));
    for (const sx of [-1, 1]) s.add(box(0.05, 0.18, D - 2 * POST, sx * (W / 2 - 0.05), ry, 0));
  }
  // 뒤쪽 X 브레이스 대신 가로봉 (사진처럼 가벼운 구조)
  for (const b of BOARDS.slice(0, 3)) {
    const y = b + 1.6;
    s.add(rod(V(-hx, y, -hz), V(hx, y, -hz), 0.025));
  }
  // 둥근 프레임 칸막이 (사진 참고: 엇갈린 박스)
  const fd = D - 0.3;
  // 1단: 오른쪽 아래 박스 칸
  s.add(roundedFrame(0.25, top(0), W / 2 - 0.25 - POST, 1.9, fd));
  // 3단: 위판에 매달린 박스 → 바닥이 작은 보조 선반이 됨
  s.add(roundedFrame(-0.4, 8.75, W / 2 + 0.4 - POST, BOARDS[3] - 8.75, fd));
  // 2단: 왼쪽 세로 칸막이 (둥근 L)
  s.add(roundedFrame(-W / 2 + POST, top(1), 2.6, 1.45, fd, 0.45));
  return s;
}

/* ------------------------------------------------------------------ */
/* 물건들                                                                */
/* ------------------------------------------------------------------ */

/** 머리(반지름 R, 원점 중심) 구면 위의 점 — a: 좌우 각, p: 위아래 각 */
const onHead = (R: number, a: number, p: number, k = 1) =>
  V(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)).multiplyScalar(R * k);

/**
 * 귀여운 얼굴: 큼직한 까만 눈(흰 반짝이) + 작은 입.
 * 반지름 R 구 머리의 중심을 원점으로 하는 그룹을 돌려준다.
 */
function cuteFace(R: number, o: { eye?: number; gap?: number; p?: number; mouth?: boolean } = {}) {
  const { eye = 0.13, gap = 0.36, p = -0.08, mouth = true } = o;
  const f = new THREE.Group();
  const Z = V(0, 0, 1);
  for (const s of [-1, 1]) {
    const r = R * eye;
    const n = onHead(1, s * gap, p).normalize();
    const pupil = part(new THREE.SphereGeometry(r, 20, 14), { ink: true, edges: false, cast: false });
    pupil.scale.set(0.9, 1.12, 0.45);
    pupil.position.copy(n).multiplyScalar(R);
    pupil.quaternion.setFromUnitVectors(Z, n);
    // 반짝이: 눈동자 왼쪽 위에 작은 흰 점
    const hn = onHead(1, s * gap - eye * 0.32, p + eye * 0.38).normalize();
    const hi = part(new THREE.SphereGeometry(r * 0.34, 12, 8), { edges: false, cast: false });
    hi.position.copy(hn).multiplyScalar(R + r * 0.42);
    f.add(pupil, hi);
  }
  if (mouth) {
    const m = new THREE.CatmullRomCurve3([
      onHead(R, -0.1, p - 0.2, 1.004),
      onHead(R, -0.045, p - 0.255, 1.004),
      onHead(R, 0, p - 0.215, 1.004),
      onHead(R, 0.045, p - 0.255, 1.004),
      onHead(R, 0.1, p - 0.2, 1.004),
    ]);
    f.add(part(new THREE.TubeGeometry(m, 20, R * 0.022, 6, false), { ink: true, edges: false, cast: false }));
  }
  return f;
}

/** 인형 (곰) — 소개: 큰 머리·짧은 몸의 동글동글한 비율 */
function bear() {
  const o = new THREE.Group();
  // 몸통: 작고 통통하게
  const body = sphere(0.36);
  body.scale.set(1, 1.02, 0.9);
  body.position.set(0, 0.38, 0);
  const belly = sphere(0.21);
  belly.scale.set(1, 1.08, 0.42);
  belly.position.set(0, 0.36, 0.26);
  // 짧은 팔: 앞으로 살짝 모은 모양
  const armL = capsule(0.1, 0.14);
  armL.position.set(-0.33, 0.47, 0.13);
  armL.rotation.set(-0.55, 0, -0.55);
  const armR = armL.clone(true);
  armR.position.x = 0.33;
  armR.rotation.z = 0.55;
  // 앞으로 쭉 뻗은 다리 + 까만 발바닥
  const leg = (s: number) => {
    const lg = new THREE.Group();
    const l = capsule(0.12, 0.12);
    l.rotation.x = Math.PI / 2;
    const pad = part(new THREE.SphereGeometry(0.07, 18, 10), { ink: true, edges: false, cast: false });
    pad.scale.set(1, 1.1, 0.3);
    pad.position.z = 0.175;
    lg.add(l, pad);
    lg.position.set(s * 0.19, 0.12, 0.25);
    lg.rotation.y = s * 0.22;
    return lg;
  };
  const tail = sphere(0.08);
  tail.position.set(0, 0.2, -0.32);
  // 목 리본 (턱 밑)
  const bow = new THREE.Group();
  bow.position.set(0, 0.74, 0.25);
  bow.rotation.x = 0.1;
  bow.scale.setScalar(0.85);
  for (const s of [-1, 1]) {
    const wing = sphere(0.1);
    wing.scale.set(1.35, 0.85, 0.4);
    wing.position.set(s * 0.13, 0.015, 0);
    wing.rotation.z = s * 0.28;
    const tl = capsule(0.032, 0.13);
    tl.scale.z = 0.45;
    tl.position.set(s * 0.055, -0.11, -0.005);
    tl.rotation.z = s * 0.38;
    bow.add(wing, tl);
  }
  const knot = sphere(0.055);
  knot.scale.set(1, 1.05, 0.7);
  knot.position.z = 0.025;
  bow.add(knot);

  // 머리: 몸보다 크게. 얼굴 부품은 머리와 같은 비율 리그에 붙여 구면에 밀착
  const NECK = 0.72;
  const R = 0.44;
  const HY = 1.12;
  const HS = V(1.08, 0.95, 1);
  const headG = new THREE.Group();
  headG.name = 'bearHead';
  headG.position.y = NECK;
  const head = sphere(R);
  head.scale.copy(HS);
  head.position.y = HY - NECK;
  const rig = new THREE.Group();
  rig.position.y = HY - NECK;
  rig.scale.copy(HS);
  // 주둥이 + 코 + ω 입
  const snout = sphere(0.15);
  snout.scale.set(1.25, 0.88, 0.7);
  snout.position.set(0, -0.105, 0.365);
  const nose = sphere(0.048, { ink: true });
  nose.scale.set(1.35, 0.95, 0.8);
  nose.position.set(0, -0.06, 0.47);
  const mouth = new THREE.CatmullRomCurve3([
    V(-0.06, -0.158, 0.463),
    V(-0.03, -0.176, 0.468),
    V(0, -0.155, 0.475),
    V(0.03, -0.176, 0.468),
    V(0.06, -0.158, 0.463),
  ]);
  const mouthM = part(new THREE.TubeGeometry(mouth, 20, 0.009, 6, false), { ink: true, edges: false, cast: false });
  rig.add(snout, nose, mouthM, cuteFace(R, { eye: 0.15, gap: 0.37, p: 0.03, mouth: false }));
  // 동그란 귀 + 안쪽 귀
  const ears: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const ear = sphere(0.15);
    ear.scale.z = 0.55;
    ear.position.set(s * 0.33, HY - NECK + 0.35, -0.04);
    const inner = part(new THREE.SphereGeometry(0.085, 18, 10), { edges: false, cast: false });
    inner.scale.z = 0.3;
    inner.position.set(s * 0.33, HY - NECK + 0.34, 0.035);
    ears.push(ear, inner);
  }
  headG.add(head, rig, ...ears);
  o.add(body, belly, armL, armR, leg(-1), leg(1), tail, bow, headG);
  return o;
}

/** 작은 피규어 3개 — 캐릭터 목록 (2등신 미니 피규어) */
function figures(stand?: string) {
  const o = new THREE.Group();
  const INK = { ink: true };
  const B = 0.06; // 받침 두께
  const fig = (kind: number) => {
    const f = new THREE.Group();
    const Z = V(0, 0, 1);
    /** 머리 구면 위에 붙는 납작한 조각 (중심 c, 반지름 R 머리 기준) */
    const stick = (m: THREE.Object3D, c: THREE.Vector3, R: number, a: number, p: number, k = 1) => {
      const n = onHead(1, a, p).normalize();
      m.position.copy(c).add(n.clone().multiplyScalar(R * k));
      m.quaternion.setFromUnitVectors(Z, n);
      return m;
    };
    if (kind === 0) {
      // ── 트윈테일 소녀: 별 받침, 세일러복, 한쪽 윙크, 하트 지팡이 ──
      const star = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.12 : 0.25;
        const t = Math.PI / 2 + (i * Math.PI) / 5;
        if (i) star.lineTo(Math.cos(t) * r, Math.sin(t) * r);
        else star.moveTo(Math.cos(t) * r, Math.sin(t) * r);
      }
      const sg = new THREE.ExtrudeGeometry(star, { depth: B, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
      sg.rotateX(-Math.PI / 2);
      f.add(part(sg, { outline: true, threshold: 30 }));
      const FY = B + 0.012;
      // 다리: 왼다리로 서고 오른다리는 뒤로 접음 + 줄무늬 양말
      const legL = capsule(0.028, 0.1);
      legL.position.set(-0.035, FY + 0.08, 0);
      const shoeL = sphere(0.04);
      shoeL.scale.set(0.9, 0.6, 1.3);
      shoeL.position.set(-0.035, FY + 0.02, 0.015);
      const legR = new THREE.Group();
      const thigh = capsule(0.028, 0.06);
      thigh.position.y = -0.045;
      const shin = capsule(0.028, 0.07);
      shin.position.set(0, -0.1, -0.06);
      shin.rotation.x = 1.25;
      const shoeR = sphere(0.04);
      shoeR.scale.set(0.9, 0.6, 1.3);
      shoeR.position.set(0, -0.11, -0.13);
      shoeR.rotation.x = 1.25;
      legR.add(thigh, shin, shoeR);
      legR.position.set(0.04, FY + 0.2, 0);
      // 주름치마 (면이 적어 주름 선이 생김) + 상의
      const skirt = cyl(0.075, 0.16, 0.11, 14);
      skirt.position.y = FY + 0.205;
      const top = cyl(0.068, 0.09, 0.17, 20);
      top.position.y = FY + 0.34;
      // 세일러 깃(까만 넓은 띠) + 가슴 리본
      const collar = cyl(0.09, 0.112, 0.035, 20, INK);
      collar.position.y = FY + 0.4;
      const bowG = new THREE.Group();
      for (const s of [-1, 1]) {
        const w = sphere(0.035);
        w.scale.set(1.4, 0.85, 0.45);
        w.position.x = s * 0.04;
        w.rotation.z = s * 0.3;
        bowG.add(w);
      }
      const kn = sphere(0.02);
      kn.position.z = 0.01;
      bowG.add(kn);
      bowG.position.set(0, FY + 0.375, 0.085);
      // 팔: 왼팔은 옆으로 쭉, 오른팔은 위로 들어 하트 지팡이
      const armL = capsule(0.03, 0.11);
      armL.position.set(-0.14, FY + 0.39, 0.02);
      armL.rotation.z = 1.15;
      const armR = capsule(0.03, 0.1);
      armR.position.set(0.12, FY + 0.44, 0.02);
      armR.rotation.z = -0.75;
      const hand = V(0.165, FY + 0.49, 0.03);
      const wand = rod(hand, V(0.33, FY + 0.63, 0.04), 0.008, INK);
      const heart = new THREE.Shape();
      heart.moveTo(0, -0.05);
      heart.bezierCurveTo(-0.06, -0.01, -0.05, 0.04, 0, 0.02);
      heart.bezierCurveTo(0.05, 0.04, 0.06, -0.01, 0, -0.05);
      const hg = new THREE.ExtrudeGeometry(heart, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 });
      hg.translate(0, 0, -0.01);
      const hm = part(hg, { outline: true, threshold: 40 });
      hm.position.set(0.35, FY + 0.655, 0.04);
      hm.rotation.z = -0.5;

      // 머리
      const R = 0.24;
      const HC = V(0, FY + 0.67, 0);
      const head = part(new THREE.SphereGeometry(R, 48, 32), { outline: true });
      head.scale.set(1.04, 0.98, 1);
      head.position.copy(HC);
      // 뒷머리(금발 = 흰색)
      const back = part(new THREE.SphereGeometry(R * 1.06, 48, 32), { outline: true, cast: false });
      back.scale.set(1.04, 1, 1);
      back.position.set(0, HC.y + 0.025, -0.035);
      // 앞머리: 이마에 붙은 납작한 덩어리 → 얼굴 위 외곽선이 생김
      const bangs: THREE.Object3D[] = [];
      for (const [a, p, w] of [[-0.4, 0.58, 0.9], [-0.12, 0.66, 1], [0.18, 0.64, 1], [0.46, 0.55, 0.85], [-0.72, 0.34, 0.7], [0.76, 0.32, 0.7]]) {
        const b = part(new THREE.SphereGeometry(0.085, 24, 16), { outline: true, edges: false, cast: false });
        b.scale.set(w, 1.2, 0.4);
        bangs.push(stick(b, HC, R, a, p, 0.98));
      }
      // 앞머리 핀(리본 2개)
      for (const [a, p] of [[0.6, 0.78], [0.8, 0.6]]) {
        const pin = new THREE.Group();
        for (const s of [-1, 1]) {
          const w = part(new THREE.SphereGeometry(0.03, 16, 10), { ink: true, edges: false });
          w.scale.set(1.3, 0.85, 0.5);
          w.position.x = s * 0.03;
          pin.add(w);
        }
        bangs.push(stick(pin, HC, R * 1.06, a, p, 1.02));
      }
      // 얼굴: 왼눈은 큰 동그란 눈, 오른눈은 윙크, 작은 o 입
      const eyeN = onHead(1, -0.36, -0.2).normalize();
      const eyeW = part(new THREE.SphereGeometry(0.05, 20, 14), { edges: false, cast: false });
      eyeW.scale.set(0.95, 1.15, 0.35);
      stick(eyeW, HC, R, -0.36, -0.2, 1.0);
      const pupil = part(new THREE.SphereGeometry(0.036, 20, 14), { ink: true, edges: false, cast: false });
      pupil.scale.set(0.95, 1.15, 0.35);
      stick(pupil, HC, R, -0.37, -0.21, 1.05);
      const shine = part(new THREE.SphereGeometry(0.012, 12, 8), { edges: false, cast: false });
      stick(shine, HC, R, -0.41, -0.15, 1.1);
      // 흰자 테두리 링
      const ring = part(new THREE.TorusGeometry(0.05, 0.006, 6, 28), { ink: true, edges: false, cast: false });
      ring.scale.set(0.95, 1.15, 1);
      ring.position.copy(HC).add(eyeN.clone().multiplyScalar(R * 1.005));
      ring.quaternion.setFromUnitVectors(Z, eyeN);
      const wink = new THREE.CatmullRomCurve3([
        HC.clone().add(onHead(R, 0.25, -0.18, 1.006)),
        HC.clone().add(onHead(R, 0.36, -0.23, 1.006)),
        HC.clone().add(onHead(R, 0.47, -0.18, 1.006)),
      ]);
      const winkM = part(new THREE.TubeGeometry(wink, 16, 0.007, 6, false), { ink: true, edges: false, cast: false });
      const mouth = part(new THREE.SphereGeometry(0.016, 14, 10), { ink: true, edges: false, cast: false });
      mouth.scale.set(0.8, 1.1, 0.4);
      stick(mouth, HC, R, 0.02, -0.46, 1.0);
      // 양갈래: 정수리 양옆에서 위로 솟았다가 구불구불 받침까지 (까만 줄기 + 흰 줄기)
      const tails: THREE.Object3D[] = [];
      for (const s of [-1, 1]) {
        const ax = s * 0.17, ay = HC.y + 0.2;
        for (const [ink, ph, zz] of [[true, 0, -0.07], [false, 1, -0.11]] as [boolean, number, number][]) {
          const pts: THREE.Vector3[] = [V(ax, ay, -0.06)];
          pts.push(V(s * (0.25 + ph * 0.03), ay + 0.13, zz));
          pts.push(V(s * (0.34 + ph * 0.02), ay + 0.05, zz));
          const N = 6;
          for (let i = 1; i <= N; i++) {
            const y = ay - (i / N) * (ay - FY - 0.08);
            const wob = Math.sin(i * 1.7 + ph * 1.6) * 0.05;
            pts.push(V(s * (0.33 + wob + ph * 0.02), y, zz + Math.cos(i * 1.3 + ph) * 0.02));
          }
          tails.push(tube(pts, 0.022, ink ? INK : {}));
        }
        const tie = sphere(0.035, INK);
        tie.position.set(ax, ay, -0.06);
        tails.push(tie);
      }
      f.add(legL, shoeL, legR, skirt, top, collar, bowG, armL, armR, wand, hm, head, back, ...bangs, eyeW, pupil, shine, ring, winkM, mouth, ...tails);
    } else if (kind === 1) {
      // ── 시무룩한 펭귄 인형: 까만 몸, 흰 배, 큰 부리, 반쯤 감은 눈, 머리 긁는 날개 ──
      const body = sphere(0.25, INK);
      body.scale.set(1.12, 0.92, 0.95);
      body.position.set(0, 0.22, 0);
      const R = 0.22;
      const HC = V(0.01, 0.47, 0.02);
      const head = part(new THREE.SphereGeometry(R, 40, 28), { ink: true, outline: true });
      head.scale.set(1.1, 0.95, 1);
      head.position.copy(HC);
      const belly = sphere(0.2);
      belly.scale.set(1.05, 0.88, 0.5);
      belly.position.set(0.02, 0.19, 0.17);
      // 앞으로 뻗은 발 (주황 → 흰색)
      const feet: THREE.Object3D[] = [];
      for (const s of [-1, 1]) {
        const ft = sphere(0.085);
        ft.scale.set(1.05, 0.65, 1.45);
        ft.position.set(s * 0.17, 0.05, 0.22);
        ft.rotation.y = -s * 0.35;
        feet.push(ft);
      }
      // 부리: 두툼한 입술 모양 + 가운데 선
      const beak = sphere(0.085);
      beak.scale.set(1.3, 0.75, 0.95);
      beak.position.set(HC.x + 0.04, HC.y - 0.05, HC.z + 0.2);
      const lip = new THREE.CatmullRomCurve3([
        V(HC.x - 0.05, HC.y - 0.055, HC.z + 0.265),
        V(HC.x + 0.04, HC.y - 0.045, HC.z + 0.285),
        V(HC.x + 0.13, HC.y - 0.055, HC.z + 0.255),
      ]);
      const lipM = part(new THREE.TubeGeometry(lip, 12, 0.006, 6, false), { ink: true, edges: false, cast: false });
      // 반쯤 감은 눈: 납작한 흰 타원 + 옆을 흘겨보는 까만 눈동자
      const eyes: THREE.Object3D[] = [];
      for (const [a, tilt] of [[-0.42, -0.2], [0.5, 0.2]]) {
        const w = part(new THREE.SphereGeometry(0.05, 20, 12), { edges: false, cast: false });
        w.scale.set(1.25, 0.6, 0.3);
        stick(w, HC, R, a, 0.12, 1.06);
        w.rotateZ(tilt);
        const pu = part(new THREE.SphereGeometry(0.022, 14, 10), { ink: true, edges: false, cast: false });
        pu.scale.set(0.9, 1, 0.4);
        stick(pu, HC, R, a + 0.1, 0.11, 1.09);
        eyes.push(w, pu);
      }
      // 왼쪽 날개는 머리를 긁적, 오른쪽은 아래로
      const wingL = tube([V(-0.24, 0.25, 0.02), V(-0.36, 0.38, 0.04), V(-0.32, 0.53, 0.06), V(-0.2, 0.58, 0.08)], 0.055, INK);
      const wingR = capsule(0.05, 0.1, INK);
      wingR.position.set(0.27, 0.22, 0.04);
      wingR.rotation.z = 0.45;
      f.add(body, head, belly, ...feet, beak, lipM, ...eyes, wingL, wingR);
    } else {
      const base = cyl(0.2, 0.22, B, 24);
      base.position.y = B / 2;
      f.add(base);
      // 동글 로봇: 둥근 네모 머리 + 까만 화면 얼굴
      const rb = (w: number, h: number, d: number, r: number, x: number, y: number, z: number, opt: PartOpts = {}) => {
        const m = part(new RoundedBoxGeometry(w, h, d, 4, r), { outline: true, threshold: 40, ...opt });
        m.position.set(x, y, z);
        return m;
      };
      for (const s of [-1, 1]) {
        f.add(rb(0.09, 0.06, 0.11, 0.025, s * 0.06, B + 0.03, 0.01));
        const arm = capsule(0.032, 0.07);
        arm.position.set(s * 0.155, 0.22, 0.01);
        arm.rotation.z = s * 0.35;
        f.add(arm);
        const bolt = cyl(0.04, 0.04, 0.04, 16);
        bolt.rotation.z = Math.PI / 2;
        bolt.position.set(s * 0.19, 0.47, 0);
        f.add(bolt);
      }
      f.add(rb(0.24, 0.2, 0.18, 0.06, 0, 0.22, 0));
      f.add(rb(0.36, 0.28, 0.26, 0.09, 0, 0.47, 0));
      f.add(rb(0.27, 0.18, 0.02, 0.009, 0, 0.465, 0.125, INK)); // 화면
      for (const s of [-1, 1]) {
        const eye = part(new THREE.SphereGeometry(0.03, 14, 10), { edges: false, cast: false });
        eye.scale.set(0.9, 1.15, 0.4);
        eye.position.set(s * 0.065, 0.48, 0.137);
        f.add(eye);
      }
      const smile = new THREE.CatmullRomCurve3([V(-0.03, 0.435, 0.137), V(0, 0.42, 0.138), V(0.03, 0.435, 0.137)]);
      f.add(part(new THREE.TubeGeometry(smile, 12, 0.006, 6, false), { edges: false, cast: false }));
      f.add(rod(V(0, 0.61, 0), V(0, 0.72, 0), 0.012));
      const bulb = sphere(0.04);
      bulb.position.set(0, 0.74, 0);
      f.add(bulb);
    }
    return f;
  };
  o.add(stand ? at(acrylicStand(stand), -0.6, 0, 0.0, 0.2) : at(fig(0), -0.62, 0, 0.05, 0.25));
  o.add(at(fig(1), 0.08, 0, -0.05, -0.15));
  o.add(at(fig(2), 0.62, 0, 0.15, -0.4));
  return o;
}

/** 필름 카메라 — 갤러리 */
function filmCamera() {
  const o = new THREE.Group();
  o.add(box(1.0, 0.56, 0.34, 0, 0.28, 0));
  o.add(box(0.98, 0.1, 0.3, 0, 0.6, 0)); // 윗면 판
  o.add(box(0.34, 0.2, 0.26, 0, 0.72, -0.01)); // 펜타프리즘
  const lens = cyl(0.19, 0.19, 0.12, 32);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 0.3, 0.23);
  const lens2 = cyl(0.17, 0.17, 0.18, 32);
  lens2.rotation.x = Math.PI / 2;
  lens2.position.set(0, 0.3, 0.38);
  const glass = cyl(0.12, 0.12, 0.01, 32);
  glass.rotation.x = Math.PI / 2;
  glass.position.set(0, 0.3, 0.475);
  const dial = cyl(0.08, 0.08, 0.06, 20);
  dial.position.set(0.3, 0.68, 0);
  const shutter = cyl(0.035, 0.035, 0.05, 12);
  shutter.position.set(0.4, 0.67, 0.08);
  const rewind = cyl(0.06, 0.06, 0.05, 20);
  rewind.position.set(-0.32, 0.68, 0);
  const lug1 = cyl(0.02, 0.02, 0.06, 8);
  lug1.rotation.z = Math.PI / 2;
  lug1.position.set(-0.53, 0.5, 0);
  const lug2 = lug1.clone(true);
  lug2.position.x = 0.53;
  // 끈
  const strap = tube([V(-0.55, 0.5, 0), V(-0.75, 0.2, 0.15), V(-0.7, 0.02, 0.5), V(-0.2, 0.02, 0.65), V(0.4, 0.02, 0.55), V(0.72, 0.15, 0.25), V(0.55, 0.5, 0)], 0.018, { cast: false });
  o.add(lens, lens2, glass, dial, shutter, rewind, lug1, lug2, strap);
  return o;
}

/** 펼친 책 + 덮인 책 더미 — 포스트 */
function openBook() {
  const o = new THREE.Group();
  // 아래 책 두 권
  o.add(box(1.35, 0.14, 0.95, 0, 0.07, 0));
  o.add(box(1.2, 0.12, 0.85, 0.05, 0.2, 0.02));
  // 펼친 책
  const ob = new THREE.Group();
  ob.position.set(0, 0.26, 0);
  for (const s of [-1, 1]) {
    const cover = box(0.72, 0.02, 1.0, s * 0.36, 0.0, 0);
    cover.rotation.z = s * 0.06;
    const pages = box(0.66, 0.07, 0.94, s * 0.34, 0.05, 0);
    pages.rotation.z = s * 0.1;
    ob.add(cover, pages);
    // 글자 줄
    for (let i = 0; i < 6; i++) {
      const ln = box(0.42, 0.004, 0.014, 0, 0, 0, { ink: true, cast: false });
      ln.position.set(s * 0.34, 0.088 + 0.034, -0.3 + i * 0.12);
      ln.rotation.z = s * 0.1;
      ob.add(ln);
    }
  }
  // 책갈피 끈
  ob.add(box(0.03, 0.005, 0.5, 0.02, 0.09, 0.62, { cast: false }));
  // 연필
  const pencil = cyl(0.025, 0.025, 0.9, 6);
  pencil.rotation.z = Math.PI / 2;
  pencil.rotation.y = 0.5;
  pencil.position.set(0.1, 0.18, 0.62);
  const tip = cyl(0.0, 0.025, 0.08, 6);
  tip.rotation.z = -Math.PI / 2;
  tip.rotation.y = 0.5;
  tip.position.set(0.1 + Math.cos(0.5) * 0.49, 0.18, 0.62 - Math.sin(0.5) * 0.49);
  o.add(ob, pencil, tip);
  return o;
}

/* ---- 장식 (클릭 안 됨) ---- */

function standingBooks(n: number, seed = 1, leanSide: 'left' | 'right' = 'right', titles: string[] = []) {
  const o = new THREE.Group();
  let x = 0;
  let r = seed;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const heights: number[] = [];
  for (let i = 0; i < n; i++) {
    const title = titles[i];
    let t = 0.12 + rnd() * 0.14;
    if (title) t = Math.max(t, 0.24); // 제목이 들어가게 조금 두껍게
    const h = 1.0 + rnd() * 0.45;
    const d = 0.7 + rnd() * 0.2;
    // 한 권씩 묶어 둬야 따로 들어 올리고 반전할 수 있다
    const g = new THREE.Group();
    g.position.x = x;
    g.add(box(t, h, d, t / 2, h / 2, 0));
    // 책등 띠
    g.add(box(t + 0.002, 0.04, 0.005, t / 2, h * 0.82, d / 2 + 0.003, { cast: false }));
    if (title) {
      const label = spineLabel(title, t * 0.8, h * 0.72);
      label.position.set(t / 2, h * 0.42, d / 2 + 0.004);
      g.add(label);
      g.userData.board = `book-${i}`;
    }
    o.add(g);
    heights.push(h);
    x += t + 0.01;
  }
  // 기울어진 한 권 — 윗부분이 옆 책에 기대도록 (바깥으로 넘어가지 않게)
  // 선(edges)을 만들기 전에 지오메트리를 옮겨야 선이 책과 같이 움직인다
  const T = 0.16;
  const H = 1.2;
  const A = 0.32;
  const left = leanSide === 'left';
  const geo = new THREE.BoxGeometry(T, H, 0.8).translate(left ? -T / 2 : T / 2, H / 2, 0); // 바닥 모서리가 회전축
  const lean = part(geo);
  // 기대는 책이 더 낮으면 그 책의 윗모서리에, 아니면 기운 책의 윗모서리가 닿는다
  const hn = left ? heights[0] : heights[n - 1];
  const reach = Math.min(H * Math.sin(A), hn * Math.tan(A)) + 0.004;
  lean.position.set(left ? -reach : x - 0.01 + reach, 0, 0);
  lean.rotation.z = left ? -A : A;
  o.add(lean);
  return o;
}

function lyingBooks() {
  const o = new THREE.Group();
  const dims: [number, number, number, number][] = [
    [1.3, 0.16, 0.95, 0],
    [1.15, 0.12, 0.85, 0.12],
    [1.25, 0.2, 0.9, -0.08],
    [1.0, 0.1, 0.75, 0.2],
  ];
  let y = 0;
  for (const [w, h, d, ry] of dims) {
    const b = box(w, h, d, 0, y + h / 2, 0);
    b.rotation.y = ry;
    o.add(b);
    y += h;
  }
  return o;
}

function potPlant(scale = 1) {
  const o = new THREE.Group();
  const pot = lathe([[0, 0], [0.26, 0], [0.34, 0.5], [0.36, 0.5], [0.36, 0.56], [0, 0.56]]);
  o.add(pot);
  const soil = cyl(0.33, 0.33, 0.01, 24, { edges: false });
  soil.position.y = 0.5;
  o.add(soil);
  const leaves: [number, number, number, number][] = [
    [0, 1.25, 0.32, 0.15],
    [1.2, 1.0, 0.28, 0.5],
    [2.4, 1.1, 0.3, 0.35],
    [3.5, 0.9, 0.26, 0.6],
    [4.6, 1.15, 0.3, 0.25],
    [5.6, 0.85, 0.25, 0.7],
  ];
  for (const [a, len, wid, tilt] of leaves) {
    const l = leaf(len, wid);
    l.position.y = 0.5;
    l.rotation.order = 'YXZ';
    l.rotation.y = a;
    l.rotation.x = 0;
    l.rotation.z = tilt;
    o.add(l);
  }
  o.scale.setScalar(scale);
  return o;
}

function mug() {
  const o = new THREE.Group();
  const body = lathe([[0, 0], [0.3, 0], [0.32, 0.02], [0.32, 0.62], [0.28, 0.62], [0.28, 0.06], [0, 0.06]], 32);
  const handle = part(new THREE.TorusGeometry(0.17, 0.035, 10, 20, Math.PI * 1.2), { outline: true, edges: false });
  handle.position.set(0.33, 0.32, 0);
  handle.rotation.z = -Math.PI * 0.6;
  // 김
  const steam = tube([V(0, 0.7, 0), V(0.06, 0.85, 0), V(-0.04, 1.0, 0), V(0.03, 1.15, 0)], 0.008, { cast: false });
  o.add(body, handle, steam);
  return o;
}

/** 웅크려 자는 까만 고양이 (동그란 큰 눈 · 뾰족 귀 · 긴 꼬리)
 *  머리(catHead)·꼬리(catTail)·눈(catEyesOpen/Closed)은 반응용으로 이름을 붙여 둠. 얼굴은 -x 쪽 */
function cat() {
  const o = new THREE.Group();
  const INK = { ink: true };
  const body = sphere(0.3, INK);
  body.name = 'catBody';
  body.scale.set(1.15, 0.7, 0.95);
  body.position.set(0.05, 0.21, 0);
  // 앞발 (머리 밑에 모은 동글동글한 발)
  const pawL = sphere(0.075, INK);
  pawL.scale.set(1.3, 0.8, 1);
  pawL.position.set(-0.36, 0.055, 0.1);
  const pawR = pawL.clone(true);
  pawR.position.z = -0.06;
  // 머리: 몸보다 큰 동그란 머리 — 목을 축으로 들어 올림
  const headG = new THREE.Group();
  headG.name = 'catHead';
  headG.position.set(-0.18, 0.2, 0.02);
  const head = sphere(0.27, INK);
  head.scale.set(0.95, 0.9, 1);
  head.position.set(-0.2, 0.02, 0);
  const ear = (z: number) => {
    const e = new THREE.Group();
    const outer = cyl(0, 0.1, 0.2, 12, INK);
    const inner = cyl(0, 0.055, 0.12, 12, { cast: false });
    inner.position.set(-0.035, -0.02, 0);
    e.add(outer, inner);
    e.position.set(-0.17, 0.25, z);
    e.rotation.set(z * 1.4, 0, -0.15);
    return e;
  };
  // 감은 눈: 흰 곡선 / 뜬 눈: 흰 테두리 + 까만 눈동자 (큼직하게)
  const closed = new THREE.Group();
  closed.name = 'catEyesClosed';
  const open = new THREE.Group();
  open.name = 'catEyesOpen';
  // 눈 조각은 머리와 같은 위치·비율을 따라가야 구면에 붙음
  const eyeRig = new THREE.Group();
  eyeRig.position.copy(head.position);
  eyeRig.scale.copy(head.scale);
  open.add(eyeRig);
  for (const z of [-0.11, 0.11]) {
    // 감은 눈은 테두리 없는 가는 흰 선 (∪ 모양)
    const lid = new THREE.CatmullRomCurve3([V(-0.425, 0.055, z - 0.06), V(-0.455, 0.03, z), V(-0.425, 0.055, z + 0.06)]);
    closed.add(part(new THREE.TubeGeometry(lid, 16, 0.0075, 6, false), { edges: false, cast: false }));
    // 뜬 눈: 머리 구면에 딱 붙은 얇은 구면 조각 (흰자 → 그 위에 까만 눈동자)
    const dir = V(-0.245, 0.03, z).normalize();
    const cap = (ang: number, rr: number, ink: boolean) => {
      const m = part(new THREE.SphereGeometry(0.27 * rr, 24, 6, 0, Math.PI * 2, 0, ang), { edges: false, cast: false, ink });
      m.quaternion.setFromUnitVectors(V(0, 1, 0), dir);
      return m;
    };
    eyeRig.add(cap(0.4, 1.008, false), cap(0.27, 1.016, true));
  }
  open.visible = false;
  headG.add(head, ear(-0.13), ear(0.13), closed, open);
  // 꼬리: 엉덩이에서 몸을 감싸 앞쪽으로 길게 (밑동을 축으로 흔듦)
  const tailG = new THREE.Group();
  tailG.name = 'catTail';
  tailG.position.set(0.36, 0.08, -0.08);
  tailG.add(
    tube([V(0, 0, 0), V(0.12, -0.02, 0.2), V(0.0, -0.03, 0.4), V(-0.3, -0.035, 0.44), V(-0.55, -0.03, 0.36)], 0.05, INK),
  );
  o.add(body, pawL, pawR, headG, tailG);
  return o;
}

/** 방명록 우편함: 아치 지붕 몸통 + 앞문 + 옆 깃발 + 삐져나온 편지 */
function mailbox() {
  const o = new THREE.Group();
  const w = 0.5, h = 0.34, d = 0.78;
  const arch = (ww: number, hh: number) => {
    const s = new THREE.Shape();
    s.moveTo(-ww / 2, 0);
    s.lineTo(ww / 2, 0);
    s.lineTo(ww / 2, hh);
    s.absarc(0, hh, ww / 2, 0, Math.PI, false);
    s.lineTo(-ww / 2, 0);
    return s;
  };
  const bodyGeo = new THREE.ExtrudeGeometry(arch(w, h), { depth: d, bevelEnabled: false, curveSegments: 16 });
  bodyGeo.translate(0, 0, -d / 2);
  const body = part(bodyGeo, { threshold: 30, outline: true });
  body.position.y = 0.06;
  // 앞문 (살짝 튀어나온 판) + 손잡이
  const doorGeo = new THREE.ExtrudeGeometry(arch(w + 0.03, h), { depth: 0.035, bevelEnabled: false, curveSegments: 16 });
  const door = part(doorGeo, { threshold: 30, outline: true });
  door.position.set(0, 0.045, d / 2);
  const knob = box(0.1, 0.035, 0.05, 0, 0.22, d / 2 + 0.05);
  // 받침
  const base = box(w + 0.12, 0.06, d + 0.1, 0, 0.03, 0);
  // 편지 (문틈에 끼워진 봉투)
  const letter = box(0.3, 0.2, 0.012, 0, 0.06 + h + 0.12, d / 2 + 0.1);
  letter.rotation.x = -0.35;
  // 옆 깃발 (올라간 상태)
  const pole = rod(V(-w / 2 - 0.03, 0.2, -0.05), V(-w / 2 - 0.03, 0.72, -0.05), 0.018);
  const flag = box(0.02, 0.14, 0.22, -w / 2 - 0.03, 0.64, 0.06);
  o.add(base, body, door, knob, letter, pole, flag);
  return o;
}

/* ---- 라디오 LCD (캔버스 → 1비트 픽셀 글자) ---- */
export interface RadioState {
  title: string;
  artist: string;
  index: number; // 0부터
  total: number;
  playing: boolean;
  volume: number; // 0~1
  flash?: string; // 잠깐 띄울 문구 (볼륨 등)
}
function createRadioScreen() {
  // 해상도를 높이고 글자는 그대로 → 화면 대비 글자 크기가 절반
  const W = 640;
  const H = 96;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  let state: RadioState = { title: '', artist: '', index: 0, total: 0, playing: false, volume: 0.6 };
  let flashUntil = 0;
  let offset = 0;
  let lastKey = '';
  const FONT = '600 24px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  const AREA_X = 50;

  const text = () => {
    if (!state.total) return 'NO TRACKS  ·  Pages CMS → BGM 에서 곡을 추가하세요';
    const n = `${String(state.index + 1).padStart(2, '0')}/${String(state.total).padStart(2, '0')}`;
    return `${n}  ${state.title}${state.artist ? ' — ' + state.artist : ''}`;
  };

  const draw = (now: number, dt: number) => {
    const flashing = now < flashUntil && state.flash;
    const msg = flashing ? state.flash! : text();
    ctx.font = FONT;
    const tw = ctx.measureText(msg).width;
    const areaW = W - AREA_X - 8;
    const scroll = !flashing && tw > areaW;
    if (scroll && state.playing) offset += dt * 60;
    if (!scroll) offset = 0;
    const gap = 80;
    const px = Math.floor(offset) % (tw + gap);
    const key = `${msg}|${scroll ? px : 0}|${state.playing}|${flashing}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    // 왼쪽 상태 아이콘
    if (state.playing) {
      ctx.beginPath();
      ctx.moveTo(20, H / 2 - 10);
      ctx.lineTo(35, H / 2);
      ctx.lineTo(20, H / 2 + 10);
      ctx.fill();
    } else {
      ctx.fillRect(20, H / 2 - 10, 5, 20);
      ctx.fillRect(30, H / 2 - 10, 5, 20);
    }
    ctx.fillRect(AREA_X - 8, H / 2 - 16, 2, 32);
    // 글자 (영역 밖은 잘라냄)
    ctx.save();
    ctx.beginPath();
    ctx.rect(AREA_X, 0, areaW, H);
    ctx.clip();
    ctx.textBaseline = 'middle';
    if (scroll) {
      ctx.fillText(msg, AREA_X - px, H / 2 + 1);
      ctx.fillText(msg, AREA_X - px + tw + gap, H / 2 + 1);
    } else ctx.fillText(msg, AREA_X, H / 2 + 1);
    ctx.restore();
    // 1비트로 만들기 (안티앨리어싱 제거 → 픽셀 글자)
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i] < 140 ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
      // 안쪽으로 파인 느낌: 위·왼쪽 가장자리에 디더링 그림자
      const cx = (i >> 2) % W;
      const cy = ((i >> 2) / W) | 0;
      const e = Math.min(cy, cx * 1.6);
      const on = e < 4 ? (cx + cy) % 2 === 0 : e < 9 ? cx % 2 === 0 && cy % 2 === 0 : false;
      if (on) d[i] = d[i + 1] = d[i + 2] = 0;
    }
    ctx.putImageData(img, 0, 0);
    tex.needsUpdate = true;
  };

  return {
    mat,
    aspect: W / H,
    set(next: RadioState) {
      if (next.flash && next.flash !== state.flash) flashUntil = performance.now() + 1200;
      if (next.title !== state.title || next.index !== state.index) offset = 0;
      state = next;
      lastKey = '';
    },
    flash(msg: string) {
      state = { ...state, flash: msg };
      flashUntil = performance.now() + 1200;
      lastKey = '';
    },
    draw,
  };
}
type RadioScreen = ReturnType<typeof createRadioScreen>;

/** 라디오 — BGM. 화면(LCD)에 지금 곡이 흐르고, 윗면 버튼을 직접 누른다 */
function cassetteRadio(screen: RadioScreen) {
  const o = new THREE.Group();
  const BW = 1.7;
  const BH = 0.95;
  const BD = 0.5;
  const fz = BD / 2;
  // 몸통 — 앞면에 LCD 창이 안쪽으로 파여 있다
  const LW = 1.38;
  const LH = 0.24;
  const LY = 0.76;
  const DEPTH = 0.06; // 파인 깊이
  const shape = new THREE.Shape();
  shape.moveTo(-BW / 2, 0);
  shape.lineTo(BW / 2, 0);
  shape.lineTo(BW / 2, BH);
  shape.lineTo(-BW / 2, BH);
  shape.lineTo(-BW / 2, 0);
  const hole = new THREE.Path();
  roundedRectPath(hole, -LW / 2, LY - LH / 2, LW, LH, 0.035);
  shape.holes.push(hole);
  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: BD, bevelEnabled: false, curveSegments: 6 });
  bodyGeo.translate(0, 0, -BD / 2);
  o.add(part(bodyGeo, { threshold: 30 }));
  // 파인 창의 바닥(뒤판)
  o.add(box(LW, LH, BD - DEPTH, 0, LY, -DEPTH / 2, { edges: false }));
  const sh = LH - 0.02;
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(sh * screen.aspect, sh), screen.mat);
  lcd.position.set(0, LY, fz - DEPTH + 0.002);
  lcd.raycast = noRaycast;
  o.add(lcd);
  // 스피커 2개
  for (const s of [-1, 1]) {
    // 각 부품의 뒷면이 바로 뒤 면에 딱 붙도록 쌓는다 → 맞닿는 곳에 선이 생긴다
    const sp = cyl(0.23, 0.23, 0.03, 40);
    sp.rotation.x = Math.PI / 2;
    sp.position.set(s * 0.56, 0.33, fz + 0.015);
    const ring = cyl(0.16, 0.16, 0.02, 36);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(s * 0.56, 0.33, fz + 0.04);
    const cone = cyl(0.07, 0.07, 0.03, 24);
    cone.rotation.x = Math.PI / 2;
    cone.position.set(s * 0.56, 0.33, fz + 0.065);
    cone.userData.pulse = true;
    o.add(sp, ring, cone);
  }
  // 카세트 창
  o.add(box(0.44, 0.26, 0.03, 0, 0.34, fz + 0.015));
  for (const s of [-1, 1]) {
    const reel = cyl(0.045, 0.045, 0.02, 12);
    reel.rotation.x = Math.PI / 2;
    reel.position.set(s * 0.1, 0.35, fz + 0.04);
    reel.userData.spin = true;
    o.add(reel);
  }
  // 윗면 버튼 (각각 클릭 가능)
  const btn = (key: string, x: number, icon: (g: THREE.Group) => void) => {
    const g = new THREE.Group();
    g.userData.board = key;
    g.position.set(x, BH, 0.08);
    g.add(box(0.15, 0.06, 0.2, 0, 0.03, 0));
    icon(g);
    o.add(g);
  };
  const tri = (g: THREE.Group, x: number, dir: number) => {
    const t = new THREE.Shape();
    t.moveTo(-0.022 * dir, -0.03);
    t.lineTo(0.026 * dir, 0);
    t.lineTo(-0.022 * dir, 0.03);
    t.lineTo(-0.022 * dir, -0.03);
    const m = part(new THREE.ShapeGeometry(t), { ink: true, cast: false });
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.062, 0.02);
    g.add(m);
  };
  const bar = (g: THREE.Group, x: number) => g.add(box(0.012, 0.002, 0.06, x, 0.062, 0.02, { ink: true, cast: false }));
  btn('radio-prev', -0.62, (g) => (tri(g, 0.012, -1), tri(g, -0.03, -1)));
  btn('radio-play', -0.44, (g) => (tri(g, -0.03, 1), bar(g, 0.022), bar(g, 0.042)));
  btn('radio-next', -0.26, (g) => (tri(g, -0.012, 1), tri(g, 0.03, 1)));
  btn('radio-exit', -0.08, (g) => {
    // ⏏ 모양 (뒤쪽을 향한 삼각형 + 막대)
    const t = new THREE.Shape();
    t.moveTo(-0.032, -0.004);
    t.lineTo(0.032, -0.004);
    t.lineTo(0, 0.034);
    t.lineTo(-0.032, -0.004);
    const m = part(new THREE.ShapeGeometry(t), { ink: true, cast: false });
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.062, 0.01);
    g.add(m, box(0.064, 0.002, 0.012, 0, 0.062, 0.035, { ink: true, cast: false }));
  });
  // 볼륨 다이얼
  const vol = new THREE.Group();
  vol.userData.board = 'radio-vol';
  vol.position.set(0.5, BH, 0.06);
  const knob = cyl(0.1, 0.1, 0.08, 28);
  knob.position.y = 0.04;
  const mark = box(0.016, 0.004, 0.08, 0, 0.083, 0.04, { ink: true, cast: false });
  vol.add(knob, mark);
  o.add(vol);
  // 손잡이
  // 손잡이 — 모서리가 둥글게 휜 하나의 관
  {
    const z = -0.12;
    const x0 = -0.72;
    const x1 = 0.25;
    const top = BH + 0.24;
    const r = 0.1;
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(new THREE.LineCurve3(V(x0, BH - 0.02, z), V(x0, top - r, z)));
    path.add(new THREE.QuadraticBezierCurve3(V(x0, top - r, z), V(x0, top, z), V(x0 + r, top, z)));
    path.add(new THREE.LineCurve3(V(x0 + r, top, z), V(x1 - r, top, z)));
    path.add(new THREE.QuadraticBezierCurve3(V(x1 - r, top, z), V(x1, top, z), V(x1, top - r, z)));
    path.add(new THREE.LineCurve3(V(x1, top - r, z), V(x1, BH - 0.02, z)));
    o.add(part(new THREE.TubeGeometry(path, 64, 0.028, 12, false), { outline: true, edges: false }));
  }
  // 안테나
  o.add(rod(V(0.75, BH, -0.18), V(1.05, BH + 1.05, -0.25), 0.012));
  return o;
}

function bikeModel() {
  const o = new THREE.Group();
  const R = 0.32;
  const wheel = (x: number) => {
    const w = part(new THREE.TorusGeometry(R, 0.035, 8, 40), { outline: true, edges: false });
    w.position.set(x, R + 0.035, 0);
    const hub = cyl(0.04, 0.04, 0.08, 12);
    hub.rotation.x = Math.PI / 2;
    hub.position.set(x, R + 0.035, 0);
    o.add(w, hub);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      o.add(rod(V(x, R + 0.035, 0), V(x + Math.cos(a) * R, R + 0.035 + Math.sin(a) * R, 0), 0.006, { cast: false }));
    }
  };
  wheel(-0.55);
  wheel(0.55);
  const y0 = R + 0.035;
  const bb = V(-0.05, y0, 0);
  const seat = V(-0.2, y0 + 0.5, 0);
  const head = V(0.42, y0 + 0.52, 0);
  o.add(rod(V(-0.55, y0, 0), bb, 0.022));
  o.add(rod(V(-0.55, y0, 0), seat, 0.022));
  o.add(rod(bb, seat, 0.026));
  o.add(rod(bb, head, 0.03));
  o.add(rod(seat, head, 0.026));
  o.add(rod(V(0.55, y0, 0), head, 0.022));
  o.add(rod(head, V(0.38, y0 + 0.66, 0), 0.022));
  o.add(rod(V(0.38, y0 + 0.66, -0.18), V(0.38, y0 + 0.66, 0.18), 0.018));
  o.add(box(0.24, 0.05, 0.1, -0.24, y0 + 0.57, 0));
  o.add(rod(seat, V(-0.23, y0 + 0.55, 0), 0.018));
  const crank = cyl(0.08, 0.08, 0.03, 16);
  crank.rotation.x = Math.PI / 2;
  crank.position.copy(bb);
  crank.position.z = 0.05;
  o.add(crank);
  // 받침대
  o.add(box(1.5, 0.05, 0.4, 0, 0.025, 0));
  o.children.forEach((c) => (c.position.y += 0.05));
  return o;
}

function chargerAndPhone() {
  const o = new THREE.Group();
  // 휴대폰 (엎어둠)
  o.add(box(0.42, 0.04, 0.85, 0, 0.02, 0));
  o.add(box(0.12, 0.012, 0.12, -0.1, 0.046, -0.3, { cast: false }));
  // 충전기 브릭
  o.add(box(0.26, 0.26, 0.26, 0.85, 0.13, -0.25));
  o.add(box(0.03, 0.02, 0.08, 0.8, 0.14, -0.43));
  o.add(box(0.03, 0.02, 0.08, 0.9, 0.14, -0.43));
  // 케이블
  o.add(tube([V(0.85, 0.06, -0.1), V(0.9, 0.02, 0.2), V(0.6, 0.02, 0.6), V(0.2, 0.02, 0.65), V(0.0, 0.02, 0.48), V(0, 0.02, 0.43)], 0.015, { cast: false }));
  return o;
}

/** 돋보기 — 포스트 검색. 선반 위에 눕혀 둔다 */
function magnifier() {
  const o = new THREE.Group();
  const g = new THREE.Group(); // 세워진 상태로 만든 뒤 눕힌다 (렌즈 면 = XY)
  const R = 0.32;
  const rim = part(new THREE.TorusGeometry(R, 0.05, 12, 48), { outline: true, edges: false });
  const lens = cyl(R - 0.01, R - 0.01, 0.02, 48);
  lens.rotation.x = Math.PI / 2;
  // 렌즈 반사광 (짧은 사선 두 줄)
  const glint1 = box(0.16, 0.025, 0.004, -0.09, 0.12, 0.013, { ink: true, cast: false });
  glint1.rotation.z = 0.7;
  const glint2 = box(0.07, 0.025, 0.004, 0.0, 0.2, 0.013, { ink: true, cast: false });
  glint2.rotation.z = 0.7;
  const neck = cyl(0.055, 0.065, 0.14, 16);
  neck.position.y = -R - 0.09;
  const handle = capsule(0.065, 0.42);
  handle.position.y = -R - 0.16 - 0.27;
  const cap = cyl(0.07, 0.07, 0.04, 16);
  cap.position.y = -R - 0.17;
  g.add(rim, lens, glint1, glint2, neck, cap, handle);
  g.rotation.x = -Math.PI / 2; // 눕히기: 손잡이가 앞쪽을 향함
  g.position.y = 0.065;
  o.add(g);
  return o;
}

/* 스노우볼 (다크/라이트 스위치). 유리는 투명 + 카메라를 향한 원 테두리 */
const GLOBE_R = 0.48;
const GLOBE_Y = 0.76; // 유리구 중심 높이
const GLOBE_SCALE = 1.4; // 선반 위 크기
const glassMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
function snowGlobe() {
  const o = new THREE.Group();
  // 받침 (나무 받침대 느낌의 둥근 단)
  o.add(lathe([[0, 0], [0.44, 0], [0.44, 0.07], [0.4, 0.11], [0.37, 0.3], [0.31, 0.36], [0, 0.36]], 32));
  // 유리: 클릭 판정용 투명 구. 반전 표시에서 제외
  const glass = part(new THREE.SphereGeometry(GLOBE_R, 24, 16), { edges: false });
  glass.material = glassMat;
  glass.userData.glass = true;
  glass.name = 'lampGlobe';
  glass.position.y = GLOBE_Y;
  glass.castShadow = false;
  o.add(glass);
  // 테두리 + 반짝이 (매 프레임 카메라를 향하게 돌림)
  const pos: number[] = [];
  const N = 48;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const b = ((i + 1) / N) * Math.PI * 2;
    pos.push(Math.cos(a) * GLOBE_R, Math.sin(a) * GLOBE_R, 0, Math.cos(b) * GLOBE_R, Math.sin(b) * GLOBE_R, 0);
  }
  for (let i = 0; i < 6; i++) {
    const r = GLOBE_R * 0.78;
    const a = 1.95 + i * 0.12;
    const b = a + 0.12;
    pos.push(Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(b) * r, Math.sin(b) * r, 0);
  }
  const rg = new LineSegmentsGeometry();
  rg.setPositions(pos);
  const ring = new LineSegments2(rg, lineBlack);
  ring.raycast = noRaycast;
  ring.name = 'globeRing';
  ring.position.y = GLOBE_Y;
  o.add(ring);
  // 안쪽: 눈 쌓인 바닥 + 작은 전나무
  const groundY = GLOBE_Y - GLOBE_R * 0.62;
  const ground = cyl(GLOBE_R * 0.76, GLOBE_R * 0.78, 0.05, 28);
  ground.position.y = groundY;
  o.add(ground);
  const tree = new THREE.Group();
  const t1 = cyl(0, 0.15, 0.22, 16);
  t1.position.y = 0.17;
  const t2 = cyl(0, 0.11, 0.18, 16);
  t2.position.y = 0.3;
  const trunk = cyl(0.03, 0.03, 0.08, 8);
  trunk.position.y = 0.04;
  tree.add(trunk, t1, t2);
  tree.position.set(-0.07, groundY + 0.02, -0.04);
  o.add(tree);
  const inner = new THREE.Group();
  inner.name = 'globeInner';
  inner.position.y = GLOBE_Y;
  o.add(inner);
  return o;
}

function vasePlant() {
  const o = new THREE.Group();
  const vase = lathe([[0, 0], [0.12, 0], [0.32, 0.18], [0.3, 0.34], [0.1, 0.48], [0.07, 0.62], [0.09, 0.66], [0, 0.66]], 28);
  o.add(vase);
  const stem = tube([V(0, 0.6, 0), V(0.03, 1.0, 0), V(-0.02, 1.45, 0.02)], 0.015);
  o.add(stem);
  const ls: [number, number, number, number][] = [
    [0.95, 0.2, 0.5, 0.9],
    [1.1, 2.2, 0.45, 1.0],
    [1.3, 4.0, 0.5, 0.7],
    [1.42, 1.0, 0.4, 0.5],
  ];
  for (const [y, a, len, tilt] of ls) {
    const l = leaf(len, 0.12);
    l.position.set(0, y, 0);
    l.rotation.order = 'YXZ';
    l.rotation.y = a;
    l.rotation.z = tilt;
    o.add(l);
  }
  return o;
}

/** 사이트 제목 글꼴 (CSS 변수에서) */
function headingFont() {
  const css = getComputedStyle(document.documentElement);
  let fam = css.getPropertyValue('--heading').trim();
  if (!fam || fam.startsWith('var(')) fam = css.getPropertyValue('--sans').trim();
  return fam || 'sans-serif';
}

/** 책등 글씨: 위에서 아래로 읽는 세로 제목. 흰 글자 텍스처에 재질 색(검정/흰색)을 곱해 쓴다 */
function spineLabel(title: string, w: number, h: number) {
  const PPU = 240; // 3D 1단위당 픽셀
  const cw = Math.max(24, Math.round(w * PPU));
  const ch = Math.round(h * PPU);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  const draw = () => {
    const size = Math.floor(cw * 0.52);
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.translate(cw / 2, 0);
    ctx.rotate(Math.PI / 2);
    ctx.font = `${size}px ${headingFont()}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    const max = ch - size * 0.5;
    let t = title;
    if (ctx.measureText(t).width > max) {
      while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
      t += '…';
    }
    ctx.fillText(t, size * 0.25, 1);
    ctx.restore();
    // 1비트 (안티앨리어싱 제거 → 도트 글자)
    const img = ctx.getImageData(0, 0, cw, ch);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = d[i + 3] > 110 ? 255 : 0;
    }
    ctx.putImageData(img, 0, 0);
    tex.needsUpdate = true;
  };
  draw();
  document.fonts?.ready.then(draw); // 웹폰트가 늦게 오면 다시 그림
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, alphaTest: 0.5 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.raycast = noRaycast;
  m.userData.isLabel = true;
  return m;
}

/** 사진 → 흑백 1비트 도트 (Atkinson 디더링, 선반 그림체에 맞춤) */
function ditherPicture(img: HTMLImageElement, cw: number, ch: number) {
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  // 꽉 차게 자르기 (세로 그림은 얼굴이 있는 위쪽 위주)
  const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(img, (cw - dw) / 2, (ch - dh) * 0.2, dw, dh);
  const data = ctx.getImageData(0, 0, cw, ch);
  const d = data.data;
  const n = cw * ch;
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  // 명암 늘리기 (아래위 3%를 잘라 꽉 차게)
  const sorted = Float32Array.from(g).sort();
  const lo = sorted[Math.floor(n * 0.03)];
  const hi = sorted[Math.floor(n * 0.97)];
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < n; i++) g[i] = Math.min(255, Math.max(0, (g[i] - lo) * k));
  const push = (x: number, y: number, e: number) => {
    if (x >= 0 && x < cw && y < ch) g[y * cw + x] += e;
  };
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x;
      const v = g[i] < 128 ? 0 : 255;
      const e = (g[i] - v) / 8;
      push(x + 1, y, e); push(x + 2, y, e); push(x - 1, y + 1, e);
      push(x, y + 1, e); push(x + 1, y + 1, e); push(x, y + 2, e);
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
  ctx.putImageData(data, 0, 0);
  return c;
}

function pictureFrame(src?: string) {
  const o = new THREE.Group();
  const f = roundedFrame(-0.45, 0, 0.9, 1.15, 0.05, 0.02, 0.07);
  const back = box(0.86, 1.1, 0.02, 0, 0.575, -0.03);
  const inner = new THREE.Group();
  inner.add(f, back);
  if (src) {
    // 오늘의 캐릭터 썸네일 (흑백 도트로 바꿔서)
    const PW = 0.76;
    const PH = 1.01;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), mat);
    pic.position.set(0, 0.575, -0.015);
    pic.raycast = noRaycast;
    inner.add(pic);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const tex = new THREE.CanvasTexture(ditherPicture(img, 114, 152));
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      mat.map = tex;
      mat.needsUpdate = true;
    };
    img.src = src;
  } else {
    // 안쪽 그림: 작은 해
    const sun = cyl(0.08, 0.08, 0.01, 20);
    sun.rotation.x = Math.PI / 2;
    sun.position.set(0.15, 0.8, -0.015);
    inner.add(sun);
  }
  inner.rotation.x = -0.15;
  o.add(inner);
  // 뒤 받침다리 (액자 뒷판 → 바닥). 기울어진 뒷판 위의 점에서 내려온다
  o.add(rod(V(0, 0.735, -0.156), V(0, 0.01, -0.32), 0.022));
  return o;
}

/* ------------------------------------------------------------------ */
/* 아크릴 스탠드: 올린 그림 → 배경 제거 → 여백 두고 오린 판 + 흑백 점묘    */
/* ------------------------------------------------------------------ */

/** 그림에서 '캐릭터 부분' 마스크 만들기. 투명 PNG면 알파, 아니면 테두리에서 배경색을 번져가며 지움 */
function figureMask(d: Uint8ClampedArray, w: number, h: number) {
  const n = w * h;
  const m = new Uint8Array(n);
  let transparent = 0;
  for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 200) transparent++;
  if (transparent > n * 0.02) {
    for (let i = 0; i < n; i++) m[i] = d[i * 4 + 3] >= 128 ? 1 : 0;
    return m;
  }
  // 배경 = 네 귀퉁이 색 평균. 그 색과 비슷한 픽셀을 바깥에서부터 채워 나감
  const corners = [0, w - 1, (h - 1) * w, n - 1];
  const bg = [0, 1, 2].map((k) => corners.reduce((a, i) => a + d[i * 4 + k], 0) / 4);
  const near = (i: number) => {
    const dr = d[i * 4] - bg[0], dg = d[i * 4 + 1] - bg[1], db = d[i * 4 + 2] - bg[2];
    return dr * dr + dg * dg + db * db < 42 * 42;
  };
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const i = stack.pop()!;
    if (seen[i] || !near(i)) continue;
    seen[i] = 1;
    const x = i % w, y = (i / w) | 0;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - w);
    if (y < h - 1) stack.push(i + w);
  }
  for (let i = 0; i < n; i++) m[i] = seen[i] ? 0 : 1;
  return m;
}

/** 원형 팽창 (아크릴 여백) */
function dilate(m: Uint8Array, w: number, h: number, r: number) {
  const out = new Uint8Array(w * h);
  const offs: [number, number][] = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) offs.push([dx, dy]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (const [dx, dy] of offs) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) out[yy * w + xx] = 1;
      }
    }
  return out;
}

/** 마스크 바깥 테두리를 따라 도는 점 목록 (Moore 이웃 추적) */
function traceOutline(m: Uint8Array, w: number, h: number) {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  let s = -1;
  for (let i = 0; i < w * h; i++) if (m[i]) { s = i; break; }
  if (s < 0) return [];
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const sx = s % w, sy = (s / w) | 0;
  let x = sx, y = sy, dir = 6;
  const pts: [number, number][] = [[x, y]];
  for (let guard = 0; guard < w * h * 4; guard++) {
    let moved = false;
    const st = (dir + 6) % 8;
    for (let k = 0; k < 8; k++) {
      const nd = (st + k) % 8;
      if (on(x + D[nd][0], y + D[nd][1])) {
        x += D[nd][0];
        y += D[nd][1];
        dir = nd;
        moved = true;
        break;
      }
    }
    if (!moved || (x === sx && y === sy)) break;
    pts.push([x, y]);
  }
  return pts;
}

/** 점 줄이기 (Ramer–Douglas–Peucker) */
function simplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const L = Math.hypot(bx - ax, by - ay) || 1;
  let far = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const dd = Math.abs((by - ay) * pts[i][0] - (bx - ax) * pts[i][1] + bx * ay - by * ax) / L;
    if (dd > far) { far = dd; idx = i; }
  }
  if (far <= eps) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, idx + 1), eps).slice(0, -1), ...simplify(pts.slice(idx), eps)];
}

/** 아크릴 스탠드 — 그림이 늦게 불러와지므로 판은 나중에 붙고, userData.onLoad 로 알린다 */
function acrylicStand(src: string, height = 1.12) {
  const o = new THREE.Group();
  o.name = 'acrylicStand';
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    // 작은 해상도로 줄여 처리 (점묘 한 점 = 텍스처 한 픽셀)
    const IH = 200;
    const sc = Math.min(IH / img.naturalHeight, 175 / img.naturalWidth);
    const iw = Math.max(1, Math.round(img.naturalWidth * sc));
    const ih = Math.max(1, Math.round(img.naturalHeight * sc));
    const M = 9; // 아크릴 여백(px)
    const TAB = 12; // 받침에 꽂히는 아래 혀(px)
    const cw = iw + M * 2;
    const ch = ih + M * 2 + TAB;
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, M, M, iw, ih);
    const data = ctx.getImageData(0, 0, cw, ch);
    const d = data.data;
    // 원본 영역만 따로 마스크 계산 (캔버스 여백은 투명이라 배경 판정에 섞이지 않게)
    const sub = ctx.getImageData(M, M, iw, ih);
    const fm = figureMask(sub.data, iw, ih);
    const n = cw * ch;
    const fig = new Uint8Array(n);
    for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) fig[(y + M) * cw + x + M] = fm[y * iw + x];
    // 판 모양: 여백만큼 부풀림 + 아래 가운데 혀
    const board = dilate(fig, cw, ch, M);
    let yb = 0, xs = 0, xc = 0;
    for (let i = 0; i < n; i++) if (fig[i]) { const yy = (i / cw) | 0; if (yy > yb) yb = yy; }
    for (let x = 0; x < cw; x++) for (let y = Math.max(0, yb - 6); y <= yb; y++) if (fig[y * cw + x]) { xs += x; xc++; }
    const mid = xc ? xs / xc : cw / 2;
    const tw = Math.max(18, cw * 0.32);
    for (let y = Math.max(0, yb - 2); y < ch; y++)
      for (let x = Math.round(mid - tw / 2); x <= Math.round(mid + tw / 2); x++) if (x >= 0 && x < cw) board[y * cw + x] = 1;
    const outline = simplify(traceOutline(board, cw, ch), 0.9);
    if (outline.length < 3) return;
    const s = height / ch;
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2((x + 0.5 - mid) * s, (ch - y - 0.5) * s)));
    const T = 0.035;
    const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 1 });
    geo.translate(0, 0, -T / 2);
    const plate = part(geo, { threshold: 35 });
    const BASE_IN = 0.035; // 받침 속에 묻히는 깊이
    plate.position.y = 0.06 - BASE_IN;
    // 흑백 점묘 인쇄 (캐릭터 부분만, 나머지는 투명)
    const g = new Float32Array(n);
    const vals: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = d[i * 4 + 3] / 255;
      const lum = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      g[i] = lum * a + 255 * (1 - a);
      if (fig[i]) vals.push(g[i]);
    }
    vals.sort((p, q) => p - q);
    const lo = vals[Math.floor(vals.length * 0.03)] ?? 0;
    const hi = vals[Math.floor(vals.length * 0.97)] ?? 255;
    const k = 255 / Math.max(1, hi - lo);
    for (let i = 0; i < n; i++) g[i] = Math.min(255, Math.max(0, (g[i] - lo) * k));
    const push = (x: number, y: number, e: number) => {
      if (x >= 0 && x < cw && y < ch) g[y * cw + x] += e;
    };
    // 캐릭터 테두리는 검은 선으로 (스티커처럼 또렷하게)
    const edge = (i: number) => {
      const x = i % cw, y = (i / cw) | 0;
      return !fig[i - 1] || !fig[i + 1] || !fig[i - cw] || !fig[i + cw] || x === 0 || y === 0;
    };
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        const i = y * cw + x;
        const v = g[i] < 128 ? 0 : 255;
        const e = (g[i] - v) / 8;
        push(x + 1, y, e); push(x + 2, y, e); push(x - 1, y + 1, e);
        push(x, y + 1, e); push(x + 1, y + 1, e); push(x, y + 2, e);
        const inside = fig[i] === 1;
        const out = inside && edge(i) ? 0 : v;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = out;
        d[i * 4 + 3] = inside ? 255 : 0;
      }
    ctx.putImageData(data, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(cw * s, ch * s), mat);
    pic.position.set((cw / 2 - mid) * s, plate.position.y + (ch * s) / 2, T / 2 + 0.002);
    pic.raycast = noRaycast;
    // 받침: 판 폭에 맞춘 둥근 판
    const bw = THREE.MathUtils.clamp(cw * s * 0.7, 0.36, 0.62);
    const base = part(new RoundedBoxGeometry(bw, 0.06, 0.28, 3, 0.025), { outline: true, threshold: 40 });
    base.position.y = 0.03;
    const slot = box(tw * s + 0.03, 0.004, T + 0.02, 0, 0.061, 0, { ink: true, cast: false });
    o.add(base, slot, plate, pic);
    o.userData.onLoad?.([base, plate]);
  };
  img.src = src;
  return o;
}

function candle() {
  const o = new THREE.Group();
  const c = cyl(0.13, 0.13, 0.42, 24);
  c.position.y = 0.21;
  const wick = rod(V(0, 0.42, 0), V(0.01, 0.48, 0), 0.008);
  o.add(c, wick);
  return o;
}

/* ------------------------------------------------------------------ */
/* 씬                                                                   */
/* ------------------------------------------------------------------ */

export function createShelfScene(container: HTMLElement, opts: ShelfOptions) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setClearColor(0xffffff, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 300);
  const TARGET = V(0, 5.3, 0);
  const HOME = { az: -0.72, el: 0.4 }; // 정면 왼쪽 위에서 내려다보는 기본 투시

  const controls = new OrbitControls(camera, renderer.domElement);

  renderer.domElement.style.cursor = 'var(--cur-arrow)'; // OrbitControls가 auto로 덮어쓰는 것 되돌리기
  controls.target.copy(TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 2.5;
  controls.maxDistance = 70;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.9;

  /* 조명: 그림자 전용 */
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.position.set(-4, 26, -5); // 뒤-왼쪽 위 → 그림자가 앞쪽 바닥으로
  light.target.position.set(0, 0, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.radius = 14;
  light.shadow.blurSamples = 24;
  light.shadow.bias = -0.0004;
  const sc = light.shadow.camera as THREE.OrthographicCamera;
  sc.left = -14;
  sc.right = 14;
  sc.top = 14;
  sc.bottom = -14;
  sc.near = 1;
  sc.far = 60;
  scene.add(light, light.target);

  /* 바닥: 디더링 그림자 */
  const pixUniform = { value: 2 };
  const floorMat = new THREE.ShadowMaterial({ opacity: 0.5, color: 0x000000 });
  floorMat.onBeforeCompile = (shader) => {
    shader.uniforms.uPix = pixUniform;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vWorldP;\nvoid main() {')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        /* glsl */ `
        uniform float uPix;
        varying vec3 vWorldP;
        float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
        float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
        float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
        void main() {`,
      )
      .replace(
        'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );',
        /* glsl */ `
        float s = opacity * (1.0 - getShadowMask());
        s *= 1.0 - smoothstep(8.0, 12.0, length(vWorldP.xz));
        vec2 cell = floor(gl_FragCoord.xy / uPix);
        float th = bayer8(cell) * 0.96 + 0.02;
        if (s <= th) discard;
        gl_FragColor = vec4(color, 1.0);`,
      );
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  /* 선반 + 물건 */
  const world = new THREE.Group();
  scene.add(world);
  const shelf = buildShelf();
  shelf.traverse((c) => {
    if (c.userData.isPart && !c.userData.ink) (c as THREE.Mesh).material = fillShadeShelf;
  });
  world.add(shelf);

  const clickable: THREE.Group[] = [];
  /** 묶음 안의 부품(라디오 버튼, 책 한 권 등)을 각각 클릭 대상으로 */
  const registerParts = (obj: THREE.Group) => {
    obj.traverse((c) => {
      if (c !== obj && c.userData.board) {
        c.userData.baseY = c.position.y;
        c.userData.lift = 0;
        clickable.push(c as THREE.Group);
      }
    });
  };
  const addItem = (obj: THREE.Group, board?: ItemKey) => {
    world.add(obj);
    if (board) {
      obj.userData.board = board;
      obj.userData.baseY = obj.position.y;
      obj.userData.lift = 0;
      clickable.push(obj);
    }
    return obj;
  };
  const xL = -W / 2 + POST; // 안쪽 왼쪽
  const xR = W / 2 - POST;

  // 1단 (맨 아래)
  addItem(at(lyingBooks(), xL + 1.5, top(0), -0.05, 0.1));
  // 책더미 맨 위 책(높이 0.58)에 받침다리로 세움
  addItem(at(pictureFrame(opts.frame), xL + 1.5, top(0) + 0.58, 0.0, 0.15), opts.frame ? 'frame' : undefined);
  addItem(at(potPlant(0.95), xL + 2.75, top(0), 0.1));
  // 책등에 최신 포스트 제목 → 한 권씩 클릭 대상
  registerParts(addItem(at(standingBooks(8, 3, 'right', opts.books), 1.5, top(0) + 0.09, -0.05)));
  // 선반 앞 바닥에서 자는 까만 고양이
  const catObj = addItem(at(cat(), 3.0, 0, 2.3, 1.15), 'cat');
  catObj.scale.setScalar(1.5);
  addItem(at(lyingBooks(), 2.2, top(0) + 1.9, 0.1, 0.15));

  // 2단
  addItem(at(openBook(), xL + 1.35, top(1), 0.25, 0.12), 'posts');
  addItem(at(candle(), xL + 2.25, top(1), -0.7));
  addItem(at(mailbox(), 0.35, top(1), 0.25, -0.45), 'guestbook').scale.setScalar(1.2);
  addItem(at(bikeModel(), 2.45, top(1), 0.1, -0.3));

  // 3단
  const bearObj = addItem(at(bear(), xL + 1.15, top(2), 0.1, 0.35), 'about');
  // 곰 옆: 돋보기 · 충전기
  const mag = addItem(at(magnifier(), -1.35, top(2), 0.35, 0.75), 'search');
  mag.scale.setScalar(1.25);
  mag.userData.closeEl = 0.85;
  addItem(at(chargerAndPhone(), -0.2, top(2), -0.1, -0.35));
  addItem(at(figures(opts.stand), 1.7, top(2), 0.2, -0.1), 'characters');
  addItem(at(standingBooks(5, 11, 'left'), 2.9, top(2), -0.4));
  // 매달린 박스의 바닥(보조 선반) 위
  addItem(at(filmCamera(), 1.45, 8.75 + 0.09, 0.1, -0.25), 'gallery');
  addItem(at(mug(), 3.05, 8.75 + 0.09, 0.2));

  // 맨 위
  const lampObj = addItem(at(snowGlobe(), xL + 1.1, top(3), -0.1), 'lamp');
  lampObj.scale.setScalar(GLOBE_SCALE);
  addItem(at(vasePlant(), 2.6, top(3), 0.1));
  const radioScreen = createRadioScreen();
  const radio = addItem(at(cassetteRadio(radioScreen), 0.55, top(3), 0.2, 0.05), 'bgm');
  // 라디오 버튼들도 클릭 대상으로 등록 (라디오보다 뒤에 둬야 반전 표시가 덮어써짐)
  registerParts(radio);

  /* 접지 그림자 */
  const contactGeo = new THREE.PlaneGeometry(1, 1);
  contactGeo.rotateX(-Math.PI / 2);
  const lightXZ = new THREE.Vector2(ditherUniforms.uLight.value.x, ditherUniforms.uLight.value.z).normalize();
  world.updateMatrixWorld(true);
  for (const obj of world.children.slice(1)) {
    const b = new THREE.Box3().setFromObject(obj);
    const size = b.getSize(new THREE.Vector3());
    const c = b.getCenter(new THREE.Vector3());
    const sh = new THREE.Mesh(contactGeo, contactMat);
    sh.raycast = noRaycast;
    const sx = size.x * 1.1 + 0.12;
    const sz = size.z * 1.1 + 0.12;
    // 빛 반대 방향(뒤-오른쪽)으로 살짝 밀기
    const push = Math.min(size.y, 1.2) * 0.25;
    sh.position.set(c.x - lightXZ.x * push, b.min.y + 0.004, c.z - lightXZ.y * push);
    sh.scale.set(sx, 1, sz);
    world.add(sh);
  }

  /* 재질 교체 (hover 반전) */
  const setInverted = (obj: THREE.Object3D, on: boolean) => {
    obj.traverse((c) => {
      if (c.userData.glass) return; // 스노우볼 유리는 늘 투명
      if (c.userData.isPart) {
        (c as THREE.Mesh).material = c.userData.ink ? (on ? fillWhite : fillInk) : on ? fillBlack : fillShade;
      } else if (c.userData.isLine) {
        (c as LineSegments2).material = on ? lineWhite : lineBlack;
      } else if (c.userData.isLabel) {
        ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(on ? 0xffffff : 0x000000);
      } else if (c.userData.isHull) {
        // 곡면 외곽선도 흰색으로 → 검은 면 위에 흰 선
        (c as THREE.Mesh).material = on ? hullWhite : hullBlack;
      }
    });
  };

  /* 크기 / 카메라 */
  // 패널이 열렸을 때 씬을 옆/위로 미는 값(px)
  const panelOffset = new THREE.Vector2();
  const panelOffsetTarget = new THREE.Vector2();
  let width = 1;
  let height = 1;

  const fitDistance = () => {
    const aspect = width / height;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const needH = 13.5;
    const needW = 13;
    const dH = needH / 2 / Math.tan(vFov / 2);
    const dW = needW / 2 / (Math.tan(vFov / 2) * aspect);
    return Math.max(dH, dW) * 1.6; // 기본 화면에서 선반이 세로의 60% 정도
  };
  const placeCamera = (dist: number, az = HOME.az, el = HOME.el) => {
    camera.position.set(
      TARGET.x + dist * Math.cos(el) * Math.sin(az),
      TARGET.y + dist * Math.sin(el),
      TARGET.z + dist * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(TARGET);
  };

  const resize = () => {
    width = container.clientWidth || window.innerWidth;
    height = container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const res = new THREE.Vector2(width * dpr, height * dpr);
    lineBlack.resolution.copy(new THREE.Vector2(width, height));
    lineWhite.resolution.copy(new THREE.Vector2(width, height));
    hullUniforms.uRes.value.copy(res);
    hullUniforms.uWidth.value = HULL_PX * dpr;
    pixUniform.value = Math.round(2 * dpr);
    ditherUniforms.uPix.value = Math.round(2 * dpr);
  };
  resize();
  // 시작: 약간 멀리서 줌인
  const homeDist = fitDistance();
  placeCamera(homeDist * 1.25, HOME.az - 0.25, HOME.el + 0.05);
  let intro = 0;
  const introFrom = camera.position.clone();
  placeCamera(homeDist);
  const introTo = camera.position.clone();
  camera.position.copy(introFrom);
  camera.lookAt(TARGET);

  const ro = new ResizeObserver(() => resize());
  ro.observe(container);

  /* 포인터 */
  // 연결선 이름표 (오브젝트 → 꺾인 선 → 라벨 박스)
  const NS = 'http://www.w3.org/2000/svg';
  const tagSvg = document.createElementNS(NS, 'svg');
  tagSvg.classList.add('shelf-tag-line');
  tagSvg.setAttribute('aria-hidden', 'true');
  const tagPath = document.createElementNS(NS, 'polyline');
  const tagDot = document.createElementNS(NS, 'circle');
  tagDot.setAttribute('r', '3');
  tagSvg.append(tagPath, tagDot);
  const tag = document.createElement('div');
  tag.className = 'shelf-tag';
  tag.setAttribute('aria-hidden', 'true');
  tag.innerHTML = '<b></b><small></small>';
  // 페이지 이동(ClientRouter) 때 body가 교체돼도 살아남는 곳에 붙인다
  const overlay = document.getElementById('shelf-overlay') ?? document.body;
  overlay.append(tagSvg, tag);

  // 열린 창 ↔ 물건 연결선
  const linkSvg = document.createElementNS(NS, 'svg');
  linkSvg.classList.add('shelf-link');
  linkSvg.setAttribute('aria-hidden', 'true');
  const linkPath = document.createElementNS(NS, 'polyline');
  const linkDot = document.createElementNS(NS, 'circle');
  linkDot.setAttribute('r', '3.5');
  const linkEnd = document.createElementNS(NS, 'rect');
  linkEnd.setAttribute('width', '7');
  linkEnd.setAttribute('height', '7');
  linkSvg.append(linkPath, linkDot, linkEnd);
  overlay.append(linkSvg);

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovered: THREE.Group | null = null;
  let active: THREE.Group | null = null;
  const pinned = new Set<ItemKey>();
  let playing = false;
  let radioMode = false;
  let radioSaved: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  let downAt: { x: number; y: number; t: number } | null = null;

  const pickables: THREE.Object3D[] = [];
  world.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && c.userData.isPart) pickables.push(c);
  });
  // 아크릴 스탠드 판은 그림을 불러온 뒤에 생기므로 그때 클릭 대상에 추가
  const standObj = world.getObjectByName('acrylicStand');
  if (standObj) standObj.userData.onLoad = (ms: THREE.Object3D[]) => pickables.push(...ms);
  const itemOf = (o: THREE.Object3D | null): THREE.Group | null => {
    while (o) {
      if (o.userData.board) return o as THREE.Group;
      o = o.parent;
    }
    return null;
  };
  const keyOf = (o: THREE.Group) => o.userData.board as ItemKey;

  const pick = (cx: number, cy: number) => {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    let obj = hit ? itemOf(hit.object) : null;
    if (obj && keyOf(obj).startsWith('radio-') && !radioMode) obj = radio; // 평소엔 라디오 전체
    if (obj === radio && radioMode) obj = null; // 라디오 모드에선 버튼만
    return obj;
  };

  const refreshStyles = () => {
    for (const c of clickable) setInverted(c, c === hovered || c === active || pinned.has(keyOf(c)));
  };

  const setHover = (obj: THREE.Group | null) => {
    if (obj === hovered) return;
    hovered = obj;
    refreshStyles();
    renderer.domElement.style.cursor = obj ? 'var(--cur-paw)' : 'var(--cur-arrow)';
    if (obj && !active) {
      const info = opts.items[keyOf(obj)];
      tag.querySelector('b')!.textContent = info.label;
      tag.querySelector('small')!.textContent = info.sub ?? '';
      // 다시 그려지는 애니메이션
      tag.classList.remove('on');
      tagSvg.classList.remove('on');
      void tag.offsetWidth;
      placeTag();
      tag.classList.add('on');
      tagSvg.classList.add('on');
    } else {
      tag.classList.remove('on', 'tap');
      tagSvg.classList.remove('on');
    }
  };

  // 터치로 띄운 이름표는 눌러도 열린다
  tag.addEventListener('click', () => {
    const obj = hovered;
    if (!obj || active || !tag.classList.contains('tap')) return;
    playClick('click');
    setHover(null);
    opts.onSelect(keyOf(obj));
  });

  const box3 = new THREE.Box3();
  const corner = new THREE.Vector3();
  /** 물건의 화면상 사각 영역 */
  const screenRect = (obj: THREE.Object3D) => {
    const rect = renderer.domElement.getBoundingClientRect();
    box3.setFromObject(obj);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box3.max.x : box3.min.x, i & 2 ? box3.max.y : box3.min.y, i & 4 ? box3.max.z : box3.min.z);
      corner.project(camera);
      const x = rect.left + ((corner.x + 1) / 2) * rect.width;
      const y = rect.top + ((1 - corner.y) / 2) * rect.height;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return { minX, maxX, minY, maxY };
  };

  // 연결선이 붙는 물건 쪽 점 (물건에 고정된 3D 점)
  const linkAnchor = new THREE.Vector3();
  const setLinkAnchor = (obj: THREE.Group) => {
    const b = new THREE.Box3().setFromObject(obj);
    linkAnchor.set((b.min.x + b.max.x) / 2, b.min.y + (b.max.y - b.min.y) * 0.55, b.max.z);
    linkAnchor.y -= obj.userData.lift ?? 0;
    obj.worldToLocal(linkAnchor); // 물건 기준 좌표로 저장 → 들썩여도 붙어 있음
  };
  const tmpV = new THREE.Vector3();

  const drawLink = () => {
    const panel = active ? document.querySelector<HTMLElement>('main.panel') : null;
    if (!active || !panel || window.innerWidth <= 760) {
      linkSvg.classList.remove('on');
      return;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    tmpV.copy(linkAnchor);
    active.localToWorld(tmpV).project(camera);
    const ax = rect.left + ((tmpV.x + 1) / 2) * rect.width;
    const ay = rect.top + ((1 - tmpV.y) / 2) * rect.height;
    const p = panel.getBoundingClientRect();
    // 물건 쪽 점이 창 뒤에 가려지거나 카메라 뒤면 숨김
    if (tmpV.z > 1 || (ax > p.left && ax < p.right && ay > p.top && ay < p.bottom)) {
      linkSvg.classList.remove('on');
      return;
    }
    // 창 쪽 점: 물건을 향한 옆면의 세로 가운데. 꺾이지 않는 직선
    const right = p.left + p.width / 2 > ax;
    const tx = right ? p.left : p.right;
    const ty = p.top + p.height / 2;
    linkPath.setAttribute('points', `${ax},${ay} ${tx},${ty}`);
    linkDot.setAttribute('cx', String(ax));
    linkDot.setAttribute('cy', String(ay));
    linkEnd.setAttribute('x', String(tx - 3.5));
    linkEnd.setAttribute('y', String(ty - 3.5));
    linkSvg.classList.add('on');
  };

  const placeTag = () => {
    if (!hovered) return;
    const { minX, maxX, minY, maxY } = screenRect(hovered);
    const tw = tag.offsetWidth;
    const th = tag.offsetHeight;
    const vw = window.innerWidth;
    // 기본: 오른쪽 위로 뻗기. 화면 밖이면 왼쪽으로 뒤집기
    let dir = 1;
    const ax0 = minX + (maxX - minX) * 0.82;
    if (ax0 + 46 + tw - 24 > vw - 12) dir = -1;
    const ax = dir > 0 ? ax0 : minX + (maxX - minX) * 0.18;
    const ay = minY + (maxY - minY) * 0.55;
    const bx = ax + dir * 46;
    const by = ay - 14;
    const boxBottom = Math.max(th + 12, Math.min(minY - 8, by - 34));
    const cy = boxBottom;
    const left = dir > 0 ? bx - 24 : bx - tw + 24;
    tag.style.transform = `translate(${Math.round(left)}px, ${Math.round(boxBottom - th)}px)`;
    tagPath.setAttribute('points', `${ax},${ay} ${bx},${by} ${bx},${cy}`);
    tagDot.setAttribute('cx', String(ax));
    tagDot.setAttribute('cy', String(ay));
  };

  const el = renderer.domElement;
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') setHover(pick(e.clientX, e.clientY));
  });
  // 터치는 손을 떼면 pointerleave가 자동으로 와서 이름표가 지워짐 → 마우스일 때만
  el.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') setHover(null);
  });
  el.addEventListener('pointerdown', (e) => {
    downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  el.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    const dt = performance.now() - downAt.t;
    downAt = null;
    if (moved > 6 || dt > 600) return; // 드래그(회전)였음
    const obj = pick(e.clientX, e.clientY);
    if (!obj) {
      if (e.pointerType !== 'mouse') setHover(null);
      // 라디오 모드에서 라디오 밖을 누르면 나가기
      if (radioMode && !hitsRadio(e.clientX, e.clientY)) exitRadio();
      return;
    }
    playClick(keyOf(obj).startsWith('radio-') ? 'radio' : 'click');
    if (keyOf(obj) === 'lamp') {
      // 램프는 다크/라이트 모드 전환만
      toggleTheme();
      return;
    }
    if (keyOf(obj) === 'cat') {
      catReact();
      return;
    }
    if (keyOf(obj) === 'about') bearReact();
    if (keyOf(obj).startsWith('radio-')) {
      // 버튼 누르는 모션
      obj.userData.press = 0.18;
      opts.onSelect(keyOf(obj));
      return;
    }
    if (e.pointerType !== 'mouse' && hovered !== obj) {
      // 터치: 첫 탭은 이름표, 두 번째 탭(또는 이름표 탭)에 열기
      setHover(obj);
      tag.classList.toggle('tap', !!hovered);
      return;
    }
    if (e.pointerType === 'mouse') setHover(null);
    else setHover(null);
    opts.onSelect(keyOf(obj));
  });


  /* ---- 곰 반응 · 램프 · 밤 ---- */
  // 곰: 누르면 고개를 갸웃 + 픽셀 하트가 퐁
  const bearHead = bearObj.getObjectByName('bearHead')!;
  let bearT: number | null = null; // 반응 경과 시간 (null = 쉬는 중, 음수 = 대기 중)
  let bearTilt = 0;
  const heartTex = (() => {
    const map = ['.BB...BB.', 'BWWB.BWWB', 'BWWWBWWWB', 'BWWWWWWWB', '.BWWWWWB.', '..BWWWB..', '...BWB...', '....B....'];
    const c = document.createElement('canvas');
    c.width = 9;
    c.height = 8;
    const g = c.getContext('2d')!;
    map.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === '.') return;
        g.fillStyle = ch === 'B' ? '#000' : '#fff';
        g.fillRect(x, y, 1, 1);
      }),
    );
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const hearts: { s: THREE.Sprite; t: number; vx: number }[] = [];
  const bearReact = () => {
    // 아직 클로즈업 전이면 카메라가 다가간 뒤에 반응
    const delay = active === bearObj ? 0 : 1.0;
    bearT = -delay;
    const head = bearHead.getWorldPosition(new THREE.Vector3());
    const n = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthTest: false }));
      sp.renderOrder = 20;
      sp.position.copy(head).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.75 + i * 0.15, 0.2));
      sp.scale.setScalar(0.001);
      world.add(sp);
      hearts.push({ s: sp, t: -delay - i * 0.2, vx: (Math.random() - 0.5) * 0.25 });
    }
  };

  // 라디오: 재생 중이면 스피커에서 픽셀 음표가 뿅뿅
  /** '#' 모양을 검게 칠하고 둘레에 흰 테두리 1칸 (밝은/어두운 배경 둘 다에서 보이게) */
  const outlinedPixelTex = (mask: string[]) => {
    const h = mask.length + 2;
    const w = Math.max(...mask.map((r) => r.length)) + 2;
    const on = (x: number, y: number) => mask[y - 1]?.[x - 1] === '#';
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (on(x, y)) g.fillStyle = '#000';
        else if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => on(x + dx, y + dy)))) g.fillStyle = '#fff';
        else continue;
        g.fillRect(x, y, 1, 1);
      }
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return { t, aspect: w / h };
  };
  const noteTexs = [
    outlinedPixelTex(['...#...', '...##..', '...#.#.', '...#..#', '...#...', '...#...', '.###...', '####...', '####...', '.##....']),
    outlinedPixelTex(['...######', '...######', '...#....#', '...#....#', '...#....#', '.###..###', '####.####', '####.####', '.##...##.']),
  ];
  const notes: { s: THREE.Sprite; t: number; vx: number; ph: number; size: number }[] = [];
  let noteTimer = 0;
  let noteSide = 1;
  const spawnNote = () => {
    noteSide = -noteSide;
    const tex = noteTexs[Math.random() < 0.6 ? 0 : 1];
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.t, transparent: true, depthTest: false }));
    sp.renderOrder = 20;
    const p = radio.localToWorld(new THREE.Vector3(noteSide * 0.56, 0.4, 0.4));
    sp.position.copy(world.worldToLocal(p));
    sp.scale.setScalar(0.001);
    world.add(sp);
    const size = 0.26 + Math.random() * 0.08;
    notes.push({ s: sp, t: 0, vx: noteSide * (0.15 + Math.random() * 0.2), ph: Math.random() * 6, size });
    sp.userData.aspect = tex.aspect;
  };

  // 고양이: 평소엔 새근새근 자면서 Z가 퐁퐁, 누르면 고개 들고 눈 뜨고 꼬리 살랑
  const catHead = catObj.getObjectByName('catHead')!;
  const catTail = catObj.getObjectByName('catTail')!;
  const catBody = catObj.getObjectByName('catBody')!;
  const catEyesOpen = catObj.getObjectByName('catEyesOpen')!;
  const catEyesClosed = catObj.getObjectByName('catEyesClosed')!;
  const zTex = outlinedPixelTex(['#####', '...#.', '..#..', '.#...', '#####']);
  const zs: { s: THREE.Sprite; t: number; ph: number }[] = [];
  let zTimer = 1;
  let catT: number | null = null; // 깨어 있는 시간 (null = 자는 중)
  let catClock = 0;
  const CAT_AWAKE = 3.2;
  const catHeadPos = () => world.worldToLocal(catHead.getWorldPosition(new THREE.Vector3()));
  const catReact = () => {
    if (catT !== null) return;
    catT = 0;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthTest: false }));
    sp.renderOrder = 20;
    sp.position.copy(catHeadPos()).add(new THREE.Vector3(0, 0.5, 0.1));
    sp.scale.setScalar(0.001);
    world.add(sp);
    hearts.push({ s: sp, t: -0.35, vx: 0.05 });
  };
  const updateCat = (dt: number) => {
    catClock += dt;
    let lift = 0;
    if (catT !== null) {
      catT += dt;
      lift = Math.min(1, catT * 4) * Math.min(1, Math.max(0, (CAT_AWAKE - catT) * 2));
      if (catT > CAT_AWAKE) catT = null;
    }
    catHead.rotation.z = -0.5 * lift;
    catTail.rotation.y = lift * Math.sin(catClock * 11) * 0.35 + Math.sin(catClock * 0.9) * 0.04;
    catEyesOpen.visible = lift > 0.5;
    catEyesClosed.visible = !catEyesOpen.visible;
    catBody.scale.y = 0.62 * (1 + (1 - lift) * 0.035 * Math.sin(catClock * 2.2));
    // Z
    zTimer -= dt;
    if (catT === null && zTimer <= 0) {
      zTimer = 1.6;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex.t, transparent: true, depthTest: false }));
      sp.renderOrder = 20;
      sp.position.copy(catHeadPos()).add(new THREE.Vector3(0, 0.3, 0));
      sp.scale.setScalar(0.001);
      world.add(sp);
      zs.push({ s: sp, t: 0, ph: Math.random() * 6 });
    }
    for (let i = zs.length - 1; i >= 0; i--) {
      const z = zs[i];
      z.t += dt;
      const k = z.t / 2.4;
      z.s.position.y += dt * 0.32;
      z.s.position.x += Math.sin(z.t * 2.5 + z.ph) * dt * 0.12;
      z.s.scale.setScalar(0.1 + k * 0.14);
      (z.s.material as THREE.SpriteMaterial).opacity = Math.min(1, z.t * 4) * (1 - k);
      if (k >= 1 || catT !== null) {
        world.remove(z.s);
        z.s.material.dispose();
        zs.splice(i, 1);
      }
    }
  };

  // 스노우볼 안의 계절 입자: 겨울 눈 · 봄 꽃잎 · 여름 물방울 · 가을 낙엽
  /** ink 색 모양 + rim 색 테두리 1칸 */
  const pixelSprite = (mask: string[], ink: string, rim: string) => {
    const h = mask.length + 2;
    const w = Math.max(...mask.map((r) => r.length)) + 2;
    const on = (x: number, y: number) => mask[y - 1]?.[x - 1] === '#';
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (on(x, y)) g.fillStyle = ink;
        else if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => on(x + dx, y + dy)))) g.fillStyle = rim;
        else continue;
        g.fillRect(x, y, 1, 1);
      }
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const month = new Date().getMonth(); // 0=1월
  const season = month === 11 || month < 2 ? 'winter' : month < 5 ? 'spring' : month < 8 ? 'summer' : 'autumn';
  const SEASON = {
    winter: { fall: -0.12, size: 0.07, texs: [pixelSprite(['.#.', '###', '.#.'], '#fff', '#000'), pixelSprite(['##', '##'], '#fff', '#000')] },
    spring: { fall: -0.09, size: 0.085, texs: [pixelSprite(['.##', '###', '##.'], '#fff', '#000'), pixelSprite(['##.', '###', '.#.'], '#fff', '#000')] },
    summer: { fall: 0.1, size: 0.075, texs: [pixelSprite(['.##.', '#..#', '#..#', '.##.'], '#000', '#fff'), pixelSprite(['##', '##'], '#000', '#fff')] },
    autumn: { fall: -0.1, size: 0.09, texs: [pixelSprite(['..#..', '.###.', '#####', '.###.', '..#..'], '#000', '#fff'), pixelSprite(['.##', '###', '#..'], '#000', '#fff')] },
  }[season];
  const globeInner = lampObj.getObjectByName('globeInner')!;
  const globeRing = lampObj.getObjectByName('globeRing') as LineSegments2;
  const IN_R = GLOBE_R * 0.84; // 입자가 움직이는 구 반지름
  const FLOOR = -GLOBE_R * 0.55; // 바닥 (유리 중심 기준)
  const randomInGlobe = (top = false) => {
    for (;;) {
      const v = new THREE.Vector3((Math.random() * 2 - 1) * IN_R, (Math.random() * 2 - 1) * IN_R, (Math.random() * 2 - 1) * IN_R);
      if (top) v.y = Math.abs(v.y) * 0.6 + IN_R * 0.3;
      if (v.y > FLOOR && v.length() < IN_R) return v;
    }
  };
  const flakes = Array.from({ length: 26 }, () => {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: SEASON.texs[Math.random() < 0.6 ? 0 : 1], transparent: true, alphaTest: 0.5 }),
    );
    sp.position.copy(randomInGlobe());
    sp.scale.setScalar(SEASON.size * (0.8 + Math.random() * 0.4));
    sp.raycast = noRaycast;
    globeInner.add(sp);
    return { s: sp, v: new THREE.Vector3(0, SEASON.fall, 0), ph: Math.random() * 6, spin: (Math.random() - 0.5) * 3 };
  });
  let stir = 0; // 흔들었을 때 소용돌이 세기
  let shakeT = -1;
  const shakeGlobe = () => {
    shakeT = 0;
    stir = 1;
    for (const f of flakes) f.v.set((Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4);
  };
  const updateGlobe = (dt: number) => {
    // 흔들림 (받침 기준으로 좌우로 까딱까딱)
    if (shakeT >= 0) {
      shakeT += dt;
      lampObj.rotation.z = Math.sin(shakeT * 28) * 0.1 * Math.exp(-shakeT * 4);
      if (shakeT > 1.5) {
        shakeT = -1;
        lampObj.rotation.z = 0;
      }
    }
    stir *= Math.exp(-dt * 0.9);
    // 테두리는 늘 카메라를 향한 원
    globeRing.quaternion.copy(lampObj.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(camera.quaternion));
    globeRing.material = ditherUniforms.uNight.value > 0.5 ? lineWhite : lineBlack;
    for (const f of flakes) {
      const p = f.s.position;
      // 원래 속도(떨어지거나 떠오름)로 천천히 돌아감 + 소용돌이 + 살랑
      f.v.x += (0 - f.v.x) * dt * 1.2;
      f.v.z += (0 - f.v.z) * dt * 1.2;
      f.v.y += (SEASON.fall - f.v.y) * dt * 1.2;
      p.x += (f.v.x - p.z * stir * 2.2 + Math.sin(time * 1.3 + f.ph) * 0.03) * dt;
      p.z += (f.v.z + p.x * stir * 2.2) * dt;
      p.y += f.v.y * dt;
      (f.s.material as THREE.SpriteMaterial).rotation += f.spin * dt * (season === 'summer' ? 0 : 1);
      // 유리 밖으로 못 나가게
      const len = p.length();
      if (len > IN_R) p.multiplyScalar(IN_R / len);
      // 바닥에 닿으면 위에서 다시 (물방울은 위에 닿으면 바닥에서 다시)
      if (SEASON.fall < 0 && p.y < FLOOR && stir < 0.3) p.copy(randomInGlobe(true));
      if (SEASON.fall > 0 && p.y > IN_R * 0.8 && stir < 0.3) {
        p.copy(randomInGlobe());
        p.y = FLOOR + 0.02;
      }
      if (p.y < FLOOR) p.y = FLOOR;
    }
  };

  // 스노우볼 = 다크/라이트 모드 스위치. 켜면 방이 어두워지고 스노우볼에 불이 들어온다 (선택은 기억)
  const lampGlobe = lampObj.getObjectByName('lampGlobe')!;
  let nightTarget = localStorage.getItem('theme') === 'dark' ? 1 : 0;
  ditherUniforms.uNight.value = nightTarget;
  ditherUniforms.uLampOn.value = nightTarget;
  // 다크 모드에서는 이름표/연결선이 검은 배경에서도 보이게 (CSS)
  const markNight = () => document.documentElement.classList.toggle('night', nightTarget === 1);
  markNight();
  const toggleTheme = () => {
    shakeGlobe();
    nightTarget = nightTarget ? 0 : 1;
    localStorage.setItem('theme', nightTarget ? 'dark' : 'light');
    markNight();
  };
  // 불빛 줄기 (항상 카메라를 향하는 짧은 선들)
  const rays = (() => {
    const pos: number[] = [];
    const N = 10;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + 0.3;
      const r1 = 0.6;
      const r2 = i % 2 ? 0.78 : 0.9;
      pos.push(Math.cos(a) * r1, Math.sin(a) * r1, 0, Math.cos(a) * r2, Math.sin(a) * r2, 0);
    }
    const geo = new LineSegmentsGeometry();
    geo.setPositions(pos);
    const l = new LineSegments2(geo, lineBlack);
    l.raycast = noRaycast;
    l.renderOrder = 5;
    return l;
  })();
  world.add(rays);
  // 밤 배경 (선반 뒤 전체를 덮는 검은 배경)
  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(140, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { ...ditherUniforms },
      vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${DITHER_GLSL}
        uniform float uNight;
        void main() {
          if (uNight < 0.5) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        }`,
    }),
  );
  backdrop.position.y = 6;
  backdrop.renderOrder = -10;
  backdrop.raycast = noRaycast;
  scene.add(backdrop);

  const updateExtras = (dt: number) => {
    updateCat(dt);
    // 곰 고개
    bearTilt += ((hovered === bearObj ? 0.14 : 0) - bearTilt) * Math.min(1, dt * 8);
    let wiggle = 0;
    if (bearT !== null) bearT += dt;
    if (bearT !== null && bearT >= 0) {
      wiggle = Math.sin(bearT * 13) * 0.28 * Math.exp(-bearT * 2.6);
      if (bearT > 2) bearT = null;
    }
    bearHead.rotation.z = bearTilt + wiggle;
    bearHead.rotation.x = wiggle * 0.3;
    // 하트
    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i];
      h.t += dt;
      if (h.t < 0) continue;
      const k = Math.min(1, h.t * 7);
      h.s.scale.set(0.54 * k, 0.48 * k, 1);
      h.s.position.y += dt * 0.6;
      h.s.position.x += h.vx * dt;
      (h.s.material as THREE.SpriteMaterial).opacity = 1 - THREE.MathUtils.smoothstep(h.t, 0.8, 1.5);
      if (h.t > 1.5) {
        world.remove(h.s);
        h.s.material.dispose();
        hearts.splice(i, 1);
      }
    }
    // 라디오 음표
    if (playing) {
      noteTimer -= dt;
      if (noteTimer <= 0) {
        spawnNote();
        noteTimer = 0.42 + Math.random() * 0.35;
      }
    } else noteTimer = 0;
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      n.t += dt;
      // 뿅: 살짝 커졌다가 제자리
      const pop = n.t < 0.18 ? (n.t / 0.18) * 1.25 : n.t < 0.3 ? 1.25 - ((n.t - 0.18) / 0.12) * 0.25 : 1;
      const asp = n.s.userData.aspect as number;
      n.s.scale.set(n.size * asp * pop, n.size * pop, 1);
      n.s.position.y += dt * 0.7;
      n.s.position.x += (n.vx + Math.sin(n.t * 6 + n.ph) * 0.25) * dt;
      (n.s.material as THREE.SpriteMaterial).rotation = Math.sin(n.t * 5 + n.ph) * 0.25;
      (n.s.material as THREE.SpriteMaterial).opacity = 1 - THREE.MathUtils.smoothstep(n.t, 1.1, 1.6);
      if (n.t > 1.6) {
        world.remove(n.s);
        n.s.material.dispose();
        notes.splice(i, 1);
      }
    }
    updateGlobe(dt);
    // 다크 모드 / 램프
    const u = ditherUniforms;
    // 전환 애니메이션 없이 바로 바뀐다 (번지는 디더링 없음)
    u.uNight.value = nightTarget;
    u.uLampOn.value = nightTarget;
    lampGlobe.getWorldPosition(u.uLampPos.value);
    rays.position.copy(u.uLampPos.value);
    rays.quaternion.copy(camera.quaternion);
    const rk = u.uLampOn.value * GLOBE_SCALE * (1 + 0.05 * Math.sin(time * 3));
    rays.scale.setScalar(Math.max(0.001, rk));
    rays.visible = u.uLampOn.value > 0.03;
    rays.material = u.uNight.value > 0.5 ? lineWhite : lineBlack; // 검은 밤 배경에선 흰 빛줄기
  };

  /* 클로즈업 */
  let fly: { fromP: THREE.Vector3; fromT: THREE.Vector3; toP: THREE.Vector3; toT: THREE.Vector3; t: number; dur: number } | null = null;
  let saved: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  const flyTo = (toP: THREE.Vector3, toT: THREE.Vector3, dur = 1.1) => {
    intro = 1;
    fly = { fromP: camera.position.clone(), fromT: controls.target.clone(), toP, toT, t: 0, dur };
  };
  const closeUp = (obj: THREE.Group) => {
    const b = new THREE.Box3().setFromObject(obj);
    const center = b.getCenter(new THREE.Vector3());
    center.y -= obj.userData.lift ?? 0;
    const size = b.getSize(new THREE.Vector3()).length();
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const aspect = Math.max(0.6, Math.min(1.6, (width - Math.abs(panelOffsetTarget.x) * 2) / Math.max(1, height - Math.abs(panelOffsetTarget.y) * 2)));
    const dist = Math.max(3.2, (size * 0.95) / Math.tan(fov / 2) / Math.min(1, aspect));
    const az = obj.userData.closeAz ?? -0.32;
    const el = obj.userData.closeEl ?? 0.2; // 눕혀 둔 물건은 위에서 내려다보게
    const pos = new THREE.Vector3(
      center.x + dist * Math.cos(el) * Math.sin(az),
      center.y + dist * Math.sin(el),
      center.z + dist * Math.cos(el) * Math.cos(az),
    );
    flyTo(pos, center);
  };
  // 사용자가 직접 돌리면 이동 중단
  controls.addEventListener('start', () => (fly = null));

  /* 라디오 모드: 라디오 정면으로 확대 */
  const hitsRadio = (cx: number, cy: number) => {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o) {
      if (o === radio) return true;
      o = o.parent;
    }
    return false;
  };
  const radioView = () => {
    radio.updateMatrixWorld(true);
    const center = new THREE.Vector3(0, 0.6, 0.25);
    radio.localToWorld(center);
    center.y -= radio.userData.lift ?? 0;
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(radio.getWorldQuaternion(new THREE.Quaternion()));
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const aspect = width / height;
    const t = Math.tan(fov / 2);
    const dist = Math.max(1.9 / (0.62 * 2 * t * aspect), 1.25 / (0.5 * 2 * t), 3);
    const el = 0.32;
    const dir = front.clone().multiplyScalar(Math.cos(el)).add(new THREE.Vector3(0, Math.sin(el), 0)).normalize();
    return { p: center.clone().add(dir.multiplyScalar(dist)), t: center };
  };
  const enterRadio = () => {
    if (radioMode) return;
    radioSaved = fly
      ? { p: fly.toP.clone(), t: fly.toT.clone() } // 이동 중이면 도착할 시점을 기억
      : intro < 1
        ? { p: introTo.clone(), t: TARGET.clone() }
        : { p: camera.position.clone(), t: controls.target.clone() };
    radioMode = true;
    setHover(null);
    const v = radioView();
    flyTo(v.p, v.t);
    refreshStyles();
  };
  const exitRadio = (flyBack = true) => {
    if (!radioMode) return;
    radioMode = false;
    if (flyBack && radioSaved) flyTo(radioSaved.p, radioSaved.t);
    radioSaved = null;
    setHover(null);
    refreshStyles();
  };

  /* 루프 */
  const clock = new THREE.Clock();
  let raf = 0;
  let time = 0;
  const pulses: THREE.Object3D[] = [];
  world.traverse((c) => c.userData.pulse && pulses.push(c));
  const reels: THREE.Object3D[] = [];
  world.traverse((c) => c.userData.spin && reels.push(c));
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    time += dt;
    updateExtras(dt);
    // 클로즈업 이동
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / fly.dur);
      const k = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - Math.pow(-2 * fly.t + 2, 3) / 2;
      controls.target.lerpVectors(fly.fromT, fly.toT, k);
      // 타깃 기준 구면 보간 (선반을 뚫고 지나가지 않게)
      const a = fly.fromP.clone().sub(fly.fromT);
      const b = fly.toP.clone().sub(fly.toT);
      const sa = new THREE.Spherical().setFromVector3(a);
      const sb = new THREE.Spherical().setFromVector3(b);
      let dTheta = sb.theta - sa.theta;
      if (dTheta > Math.PI) dTheta -= Math.PI * 2;
      if (dTheta < -Math.PI) dTheta += Math.PI * 2;
      const sp = new THREE.Spherical(
        THREE.MathUtils.lerp(sa.radius, sb.radius, k),
        THREE.MathUtils.lerp(sa.phi, sb.phi, k),
        sa.theta + dTheta * k,
      );
      camera.position.setFromSpherical(sp).add(controls.target);
      if (fly.t >= 1) fly = null;
    }
    if (intro < 1) {
      intro = Math.min(1, intro + dt / 1.6);
      const k = 1 - Math.pow(1 - intro, 3);
      const p = introFrom.clone().lerp(introTo, k);
      p.sub(TARGET).setLength(THREE.MathUtils.lerp(introFrom.distanceTo(TARGET), introTo.distanceTo(TARGET), k)).add(TARGET);
      camera.position.copy(p);
    }
    // 패널 오프셋
    panelOffset.lerp(panelOffsetTarget, Math.min(1, dt * 7));
    if (panelOffset.length() > 0.5) camera.setViewOffset(width, height, panelOffset.x, panelOffset.y, width, height);
    else camera.clearViewOffset();
    // hover 살짝 들어올리기
    for (const c of clickable) {
      const isBtn = keyOf(c).startsWith('radio-');
      if (c.userData.press > 0) c.userData.press -= dt;
      const isBook = keyOf(c).startsWith('book-');
      let goal = c === hovered ? (isBtn ? 0.015 : isBook ? 0.16 : 0.08) : 0;
      if (c.userData.press > 0) goal = -0.035;
      if (c === radio && radioMode) goal = 0;
      c.userData.lift += (goal - c.userData.lift) * Math.min(1, dt * (isBtn ? 25 : 12));
      c.position.y = c.userData.baseY + c.userData.lift;
    }
    // 라디오 화면 + 카세트 릴
    radioScreen.draw(performance.now(), dt);
    if (playing) for (const r of reels) r.rotation.y += dt * 4;
    // 음악 재생 중: 스피커가 둥둥
    pulses.forEach((p, i) => {
      const k = playing ? 1 + 0.35 * Math.max(0, Math.sin(time * 9 + i * 1.7)) : 1;
      p.scale.set(k, 1, k); // 두께는 그대로 (뒤 링에 붙어 있게)
    });
    controls.update();
    renderer.render(scene, camera);
    if (hovered && !active) placeTag();
    drawLink();
  };
  tick();

  return {
    /** 현재 열린 게시판 표시 + 패널 폭만큼 씬을 옆으로 밀기 */
    setActive(board: BoardKey | null, panelW = 0, panelH = 0) {
      const next = board ? clickable.find((c) => c.userData.board === board) ?? null : null;
      panelOffsetTarget.set(panelW / 2, panelH / 2);
      if (next !== active) {
        if (next) {
          if (!active && radioMode) {
            // 라디오를 보던 중 게시판을 열면, 닫을 때 라디오 이전 시점으로
            saved = radioSaved;
            radioMode = false;
            radioSaved = null;
          } else if (!active)
            saved = fly
              ? { p: fly.toP.clone(), t: fly.toT.clone() } // 창을 닫고 돌아가는 중이면, 반쯤 다가간 곳이 아니라 돌아갈 곳을 기억
              : intro < 1
                ? { p: introTo.clone(), t: TARGET.clone() } // 첫 로딩 중이면 기본 시점으로 복귀
                : { p: camera.position.clone(), t: controls.target.clone() };
          closeUp(next);
        } else if (saved) {
          flyTo(saved.p, saved.t);
          saved = null;
        }
      }
      if (next !== active) {
        // 선이 다시 그려지는 애니메이션
        linkSvg.classList.remove('on', 'draw');
        void linkSvg.getBoundingClientRect();
        if (next) {
          setLinkAnchor(next);
          linkSvg.classList.add('draw');
        }
      }
      active = next;
      refreshStyles();
    },
    /** 창을 끄는 동안: 회전 잠금 (확대/축소만) */
    setRotateLocked(on: boolean) {
      controls.enableRotate = !on;
    },
    /** 휠 값으로 확대/축소 */
    zoomBy(deltaY: number) {
      fly = null;
      const k = Math.pow(0.95, -deltaY / 100);
      const off = camera.position.clone().sub(controls.target);
      const len = THREE.MathUtils.clamp(off.length() * k, controls.minDistance, controls.maxDistance);
      camera.position.copy(controls.target).add(off.setLength(len));
    },
    /** 게시판 외에 계속 선택 상태로 둘 물건 (예: 플레이어가 열린 라디오) */
    setPinned(key: ItemKey, on: boolean) {
      if (on) pinned.add(key);
      else pinned.delete(key);
      refreshStyles();
    },
    setPlaying(on: boolean) {
      playing = on;
    },
    /** 라디오 화면 내용 */
    setRadioState(st: RadioState) {
      playing = st.playing;
      radioScreen.set(st);
    },
    radioFlash(msg: string) {
      radioScreen.flash(msg);
    },
    enterRadio,
    exitRadio,
    isRadio: () => radioMode,
    resetView() {
      intro = 0;
      introFrom.copy(camera.position);
      placeCamera(fitDistance());
      introTo.copy(camera.position);
      camera.position.copy(introFrom);
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      tag.remove();
      tagSvg.remove();
      linkSvg.remove();
      renderer.dispose();
    },
  };
}
