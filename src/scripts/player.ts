/**
 * 라디오와 연결된 BGM 플레이어 (화면 UI 없음 — 곡 정보는 3D 라디오의 LCD에 나온다).
 * 페이지를 이동해도 계속 재생된다.
 * 음악 파일(mp3 등)과 유튜브 링크를 둘 다 틀 수 있다.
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

/** 유튜브 주소면 영상 ID, 아니면 null */
export function youtubeId(src: string): string | null {
  try {
    const u = new URL(src, location.href);
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]+)/);
      return m ? m[1] : null;
    }
  } catch {}
  return null;
}

interface Events {
  play: () => void;
  pause: () => void;
  ended: () => void;
  error: () => void;
}
interface Backend {
  load(src: string, autoplay: boolean): void;
  play(): void;
  pause(): void;
  stop(): void;
  isPlaying(): boolean;
  time(): number;
  restart(): void;
  setVolume(v: number): void;
}

function audioBackend(ev: Events): Backend {
  const audio = new Audio();
  audio.preload = 'none';
  audio.addEventListener('play', ev.play);
  audio.addEventListener('pause', ev.pause);
  audio.addEventListener('ended', ev.ended);
  audio.addEventListener('error', () => audio.getAttribute('src') && ev.error());
  return {
    load(src, autoplay) {
      audio.src = src;
      if (autoplay) audio.play().catch(ev.pause);
    },
    play: () => void audio.play().catch(ev.pause),
    pause: () => audio.pause(),
    stop() {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    },
    isPlaying: () => !audio.paused,
    time: () => audio.currentTime,
    restart: () => void (audio.currentTime = 0),
    setVolume: (v) => void (audio.volume = v),
  };
}

/* ---------- 유튜브 (숨겨진 IFrame 플레이어) ---------- */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}
let ytApi: Promise<any> | null = null;
function loadYouTubeApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return ytApi;
}

function youtubeBackend(ev: Events): Backend {
  let player: any = null;
  let ready: Promise<any> | null = null;
  let playing = false;
  let volume = 0.5;

  const ensure = () => {
    if (ready) return ready;
    ready = loadYouTubeApi().then(
      (YT) =>
        new Promise((resolve) => {
          // 페이지 이동(body 교체)에도 안 끊기게 <body> 밖에 둔다
          const host = document.createElement('div');
          host.setAttribute('aria-hidden', 'true');
          host.style.cssText =
            'position:fixed;left:-10000px;top:0;width:200px;height:200px;opacity:0;pointer-events:none;';
          const slot = document.createElement('div');
          host.appendChild(slot);
          document.documentElement.appendChild(host);
          player = new YT.Player(slot, {
            width: 200,
            height: 200,
            playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0 },
            events: {
              onReady: () => {
                player.setVolume(volume * 100);
                resolve(player);
              },
              onStateChange: (e: { data: number }) => {
                if (e.data === 1) {
                  playing = true;
                  ev.play();
                } else if (e.data === 2) {
                  playing = false;
                  ev.pause();
                } else if (e.data === 0) {
                  playing = false;
                  ev.ended();
                }
              },
              onError: () => {
                playing = false;
                ev.error();
              },
            },
          });
        }),
    );
    return ready;
  };

  return {
    load(src, autoplay) {
      const id = youtubeId(src)!;
      ensure().then((p) => (autoplay ? p.loadVideoById(id) : p.cueVideoById(id)));
    },
    play: () => void ensure().then((p) => p.playVideo()),
    pause: () => void ensure().then((p) => p.pauseVideo()),
    stop() {
      playing = false;
      player?.stopVideo?.();
    },
    isPlaying: () => playing,
    time: () => player?.getCurrentTime?.() ?? 0,
    restart: () => player?.seekTo?.(0, true),
    setVolume(v) {
      volume = v;
      player?.setVolume?.(v * 100);
    },
  };
}

export function createPlayer(tracksIn: Track[], shuffle: boolean, onChange: (s: PlayerState) => void) {
  const tracks = tracksIn.filter((t) => t.src);
  const order = tracks.map((_, i) => i);
  if (shuffle) order.sort(() => Math.random() - 0.5);
  let idx = 0;
  let started = false;
  let failed = false;
  let resumedAt = -1e9;

  const saved = Number(localStorage.getItem('bgm-volume'));
  let volume = VOLUMES.includes(saved) ? saved : 0.5;

  const events: Events = {
    play: () => emit(),
    pause: () => emit(),
    ended: () => load(idx + 1, true),
    error: () => {
      failed = true;
      emit();
    },
  };
  let audio: Backend | null = null;
  let yt: Backend | null = null;
  let cur: Backend | null = null;
  const backendFor = (src: string) =>
    youtubeId(src) ? (yt ??= youtubeBackend(events)) : (audio ??= audioBackend(events));

  const state = (): PlayerState => {
    const t = tracks[order[idx]];
    return {
      title: failed ? '재생할 수 없는 곡이에요' : t?.title ?? '',
      artist: failed ? '' : t?.artist ?? '',
      index: idx,
      total: tracks.length,
      playing: !!cur?.isPlaying(),
      volume,
    };
  };
  const emit = () => onChange(state());

  function load(i: number, autoplay: boolean) {
    if (!tracks.length) return;
    idx = (i + order.length) % order.length;
    failed = false;
    const src = tracks[order[idx]].src;
    const next = backendFor(src);
    if (cur && cur !== next) cur.stop();
    cur = next;
    cur.setVolume(volume);
    cur.load(src, autoplay);
    started = true;
    emit();
  }

  return {
    state,
    emit,
    /** 라디오를 처음 열었을 때: 아직 안 틀었으면 재생 */
    start() {
      if (!started && tracks.length) load(0, true);
      else emit();
    },
    /**
     * 페이지에 들어오자마자 재생. 브라우저가 소리 자동재생을 막으면
     * 방문자가 처음 클릭/키를 누르는 순간 이어서 튼다.
     */
    autoplay() {
      if (!tracks.length || started) return;
      load(0, true);
      const kick = () => {
        window.removeEventListener('pointerdown', kick, true);
        window.removeEventListener('keydown', kick, true);
        if (cur && !cur.isPlaying()) {
          resumedAt = performance.now();
          cur.play();
        }
      };
      window.addEventListener('pointerdown', kick, true);
      window.addEventListener('keydown', kick, true);
    },
    playPause() {
      if (!tracks.length) return;
      // 첫 클릭이 바로 재생 버튼이면, 방금 자동으로 틀어준 걸 다시 끄지 않게
      if (performance.now() - resumedAt < 800) return emit();
      if (!started || !cur) return load(idx, true);
      if (cur.isPlaying()) cur.pause();
      else cur.play();
    },
    next() {
      load(idx + 1, true);
    },
    prev() {
      // 3초 넘게 들었으면 처음부터, 아니면 이전 곡
      if (started && cur && cur.time() > 3) return cur.restart();
      load(idx - 1, true);
    },
    /** 볼륨 단계 순환. 표시용 문구를 돌려준다 */
    cycleVolume() {
      const i = VOLUMES.findIndex((v) => Math.abs(v - volume) < 0.01);
      volume = VOLUMES[(i + 1) % VOLUMES.length];
      cur?.setVolume(volume);
      localStorage.setItem('bgm-volume', String(volume));
      const n = VOLUMES.indexOf(volume) + 1;
      return `VOLUME  ${'■'.repeat(n)}${'□'.repeat(VOLUMES.length - n)}  ${Math.round(volume * 100)}%`;
    },
  };
}
