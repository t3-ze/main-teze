/**
 * 라디오와 연결된 BGM 플레이어 (화면 UI 없음 — 곡 정보는 3D 라디오의 LCD에 나온다).
 * 페이지를 이동해도 계속 재생된다.
 */
export interface Track {
  title: string;
  artist: string;
  src: string;
}
export interface PlayerState {
  title: string;
  artist: string;
  index: number;
  total: number;
  playing: boolean;
  volume: number;
}

const VOLUMES = [0.25, 0.5, 0.75, 1];

export function createPlayer(tracksIn: Track[], shuffle: boolean, onChange: (s: PlayerState) => void) {
  const audio = new Audio();
  audio.preload = 'none';
  const tracks = tracksIn.filter((t) => t.src);
  const order = tracks.map((_, i) => i);
  if (shuffle) order.sort(() => Math.random() - 0.5);
  let idx = 0;
  let started = false;
  let failed = false;

  const saved = Number(localStorage.getItem('bgm-volume'));
  audio.volume = VOLUMES.includes(saved) ? saved : 0.5;

  const state = (): PlayerState => {
    const t = tracks[order[idx]];
    return {
      title: failed ? '재생할 수 없는 파일이에요' : t?.title ?? '',
      artist: failed ? '' : t?.artist ?? '',
      index: idx,
      total: tracks.length,
      playing: !audio.paused,
      volume: audio.volume,
    };
  };
  const emit = () => onChange(state());

  function load(i: number, autoplay: boolean) {
    if (!tracks.length) return;
    idx = (i + order.length) % order.length;
    failed = false;
    audio.src = tracks[order[idx]].src;
    started = true;
    if (autoplay) audio.play().catch(() => emit());
    emit();
  }

  audio.addEventListener('play', emit);
  audio.addEventListener('pause', emit);
  audio.addEventListener('ended', () => load(idx + 1, true));
  audio.addEventListener('error', () => {
    failed = true;
    emit();
  });

  return {
    state,
    emit,
    /** 라디오를 처음 열었을 때: 아직 안 틀었으면 재생 */
    start() {
      if (!started && tracks.length) load(0, true);
      else emit();
    },
    playPause() {
      if (!tracks.length) return;
      if (!started) return load(idx, true);
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
    },
    next() {
      load(idx + 1, true);
    },
    prev() {
      // 3초 넘게 들었으면 처음부터, 아니면 이전 곡
      if (started && audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
      }
      load(idx - 1, true);
    },
    /** 볼륨 단계 순환. 표시용 문구를 돌려준다 */
    cycleVolume() {
      const cur = VOLUMES.findIndex((v) => Math.abs(v - audio.volume) < 0.01);
      const v = VOLUMES[(cur + 1) % VOLUMES.length];
      audio.volume = v;
      localStorage.setItem('bgm-volume', String(v));
      const n = VOLUMES.indexOf(v) + 1;
      return `VOLUME  ${'■'.repeat(n)}${'□'.repeat(VOLUMES.length - n)}  ${Math.round(v * 100)}%`;
    },
  };
}
