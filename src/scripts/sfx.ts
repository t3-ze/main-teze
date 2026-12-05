/**
 * 클릭 효과음. Web Audio로 미리 디코딩해 두고 누를 때마다 바로 재생한다
 * (연타해도 겹쳐서 나고, <audio>보다 지연이 적다).
 */
const SRC = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/audio/click.wav`;
const VOLUME = 0.5;

let ctx: AudioContext | null = null;
let buf: AudioBuffer | null = null;
let loading: Promise<void> | null = null;

function load() {
  if (loading) return loading;
  ctx = new AudioContext();
  loading = fetch(SRC)
    .then((r) => r.arrayBuffer())
    .then((a) => ctx!.decodeAudioData(a))
    .then((b) => void (buf = b))
    .catch(() => {});
  return loading;
}

export function playClick() {
  load();
  if (!ctx || !buf) return;
  if (ctx.state === 'suspended') ctx.resume();
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = VOLUME;
  src.buffer = buf;
  src.connect(gain).connect(ctx.destination);
  src.start();
}

/** 첫 입력 때 미리 불러 둔다 (브라우저는 사용자 입력 전엔 소리를 막는다) */
export function primeClick() {
  load(); // 받아서 디코딩까지는 입력 전에도 된다
  const go = () => {
    load().then(() => ctx?.state === 'suspended' && ctx.resume());
  };
  window.addEventListener('pointerdown', go, { once: true, capture: true });
  window.addEventListener('keydown', go, { once: true, capture: true });
}
