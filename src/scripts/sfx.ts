/**
 * 효과음. Web Audio로 미리 디코딩해 두고 누를 때마다 바로 재생한다
 * (연타해도 겹쳐서 나고, <audio>보다 지연이 적다).
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const SOUNDS = {
  click: `${BASE}/audio/click.wav`, // 링크·버튼·선반 물건
  radio: `${BASE}/audio/radio-click.wav`, // 라디오 버튼 (이전·재생·다음·볼륨)
};
type Sound = keyof typeof SOUNDS;
const VOLUME = 0.5;

let ctx: AudioContext | null = null;
const bufs: Partial<Record<Sound, AudioBuffer>> = {};
let loading: Promise<unknown> | null = null;

function load() {
  if (loading) return loading;
  ctx = new AudioContext();
  loading = Promise.all(
    (Object.keys(SOUNDS) as Sound[]).map((k) =>
      fetch(SOUNDS[k])
        .then((r) => r.arrayBuffer())
        .then((a) => ctx!.decodeAudioData(a))
        .then((b) => void (bufs[k] = b))
        .catch(() => {}),
    ),
  );
  return loading;
}

export function playClick(sound: Sound = 'click') {
  load();
  const buf = bufs[sound];
  if (!ctx || !buf) return;
  if (ctx.state === 'suspended') ctx.resume();
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = VOLUME;
  src.buffer = buf;
  src.connect(gain).connect(ctx.destination);
  src.start();
}

/** 미리 불러 두고, 첫 입력 때 소리를 켠다 (브라우저는 사용자 입력 전엔 소리를 막는다) */
export function primeClick() {
  load(); // 받아서 디코딩까지는 입력 전에도 된다
  const go = () => {
    load().then(() => ctx?.state === 'suspended' && ctx.resume());
  };
  window.addEventListener('pointerdown', go, { once: true, capture: true });
  window.addEventListener('keydown', go, { once: true, capture: true });
}
