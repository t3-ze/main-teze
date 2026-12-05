/** 라디오와 연결된 BGM 플레이리스트. 페이지 이동해도 계속 재생된다(플레이어 DOM은 transition:persist). */
interface Track {
  title: string;
  artist: string;
  src: string;
}
interface PlayerOptions {
  onOpen: (open: boolean) => void;
  onPlaying: (playing: boolean) => void;
}

const fmt = (s: number) => {
  if (!isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

export function createPlayer(opts: PlayerOptions) {
  const audio = new Audio();
  audio.preload = 'none';
  let tracks: Track[] = [];
  let order: number[] = [];
  let idx = 0;
  let started = false;
  let root: HTMLElement | null = null;

  const vol = Number(localStorage.getItem('bgm-volume') ?? '0.6');
  audio.volume = isFinite(vol) ? vol : 0.6;

  const $ = <T extends HTMLElement>(sel: string) => root?.querySelector<T>(sel) ?? null;

  function bind() {
    const el = document.querySelector<HTMLElement>('[data-player]');
    if (!el || el === root) return;
    root = el;
    tracks = JSON.parse(el.dataset.tracks || '[]');
    order = tracks.map((_, i) => i);
    if (el.dataset.shuffle) order.sort(() => Math.random() - 0.5);
    const v = $<HTMLInputElement>('[data-volume]');
    if (v) {
      v.value = String(audio.volume);
      v.addEventListener('input', () => {
        audio.volume = Number(v.value);
        localStorage.setItem('bgm-volume', v.value);
      });
    }
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-player-close]')) toggle(false);
      else if (t.closest('[data-play]')) playPause();
      else if (t.closest('[data-next]')) step(1);
      else if (t.closest('[data-prev]')) step(-1);
      else {
        const b = t.closest<HTMLElement>('[data-track]');
        if (b) load(order.indexOf(Number(b.dataset.track)), true);
      }
    });
    const seek = $('[data-seek]');
    seek?.addEventListener('click', (e) => {
      if (!audio.duration) return;
      const r = seek.getBoundingClientRect();
      audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration;
    });
    render();
  }

  function render() {
    if (!root) return;
    const t = tracks[order[idx]];
    const title = $('[data-now-title]');
    const artist = $('[data-now-artist]');
    if (t && title && artist) {
      title.textContent = t.title;
      artist.textContent = t.artist;
    }
    const play = $('[data-play]');
    if (play) {
      play.textContent = audio.paused ? '▶' : '❚❚';
      play.setAttribute('aria-label', audio.paused ? '재생' : '일시정지');
    }
    root.querySelectorAll<HTMLElement>('[data-track]').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.track) === order[idx]);
    });
    root.classList.toggle('playing', !audio.paused);
  }

  function load(i: number, autoplay: boolean) {
    if (!tracks.length) return;
    idx = (i + order.length) % order.length;
    audio.src = tracks[order[idx]].src;
    started = true;
    if (autoplay) audio.play().catch(() => render());
    render();
  }
  function playPause() {
    if (!tracks.length) return;
    if (!started) return load(idx, true);
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }
  function step(d: number) {
    load(idx + d, true);
  }
  function toggle(force?: boolean) {
    bind();
    if (!root) return;
    const open = force ?? root.hidden;
    root.hidden = !open;
    opts.onOpen(open);
    // 라디오를 처음 눌렀을 때 바로 재생
    if (open && !started && tracks.length) load(0, true);
  }

  audio.addEventListener('play', () => (render(), opts.onPlaying(true)));
  audio.addEventListener('pause', () => (render(), opts.onPlaying(false)));
  audio.addEventListener('ended', () => step(1));
  audio.addEventListener('error', () => {
    const title = $('[data-now-title]');
    if (title) title.textContent = '재생할 수 없는 파일이에요';
    opts.onPlaying(false);
  });
  audio.addEventListener('timeupdate', () => {
    const fill = $('[data-seek-fill]');
    if (fill) fill.style.width = audio.duration ? `${(audio.currentTime / audio.duration) * 100}%` : '0';
    const time = $('[data-time]');
    if (time) time.textContent = fmt(audio.currentTime);
  });

  document.addEventListener('astro:page-load', bind);

  return {
    toggle,
    isOpen: () => !!root && !root.hidden,
  };
}
