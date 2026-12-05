/**
 * 창 이동 + 크기 조절.
 * - 제목 표시줄(.panel-bar)을 잡고 드래그 → 이동
 * - 양쪽 아래 모서리 손잡이 → 크기 조절
 * - 제목 표시줄 더블클릭 → 원래 위치/크기로
 * 위치와 크기는 localStorage에 저장돼서 다른 게시판을 열어도 유지된다.
 */
interface Geom {
  x: number;
  y: number;
  w: number;
  h?: number; // 없으면 내용 높이에 맞춤
}

const MIN_W = 280;
const MIN_H = 150;
const MOBILE = 760;
const isMobile = () => window.innerWidth <= MOBILE;

function load(key: string): Geom | null {
  try {
    const g = JSON.parse(localStorage.getItem(`win:${key}`) || 'null');
    return g && typeof g.x === 'number' ? g : null;
  } catch {
    return null;
  }
}
function save(key: string, g: Geom | null) {
  if (g) localStorage.setItem(`win:${key}`, JSON.stringify(g));
  else localStorage.removeItem(`win:${key}`);
}

/** 화면 밖으로 완전히 나가지 않게 (제목 표시줄은 항상 잡을 수 있게) */
function clamp(g: Geom): Geom {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(Math.max(MIN_W, g.w), vw - 20);
  const h = g.h === undefined ? undefined : Math.min(Math.max(MIN_H, g.h), vh - 20);
  const x = Math.min(Math.max(10 - w + 80, g.x), vw - 80);
  const y = Math.min(Math.max(10, g.y), vh - 44);
  return { x, y, w, h };
}

function apply(el: HTMLElement, g: Geom | null) {
  const s = el.style;
  if (!g || isMobile()) {
    for (const p of ['left', 'top', 'right', 'bottom', 'width', 'height', 'maxHeight', 'margin'] as const) s[p] = '';
    el.classList.remove('sized', 'placed');
    return;
  }
  const c = clamp(g);
  s.left = `${c.x}px`;
  s.top = `${c.y}px`;
  s.right = 'auto';
  s.bottom = 'auto';
  s.margin = '0';
  s.width = `${c.w}px`;
  if (c.h !== undefined) {
    s.height = `${c.h}px`;
    s.maxHeight = 'none';
  } else {
    s.height = '';
    s.maxHeight = `${window.innerHeight - c.y - 10}px`;
  }
  el.classList.add('placed');
  el.classList.toggle('sized', c.h !== undefined);
}

export function makeWindow(el: HTMLElement, key: string, onChange?: () => void) {
  if (el.dataset.win) return;
  el.dataset.win = key;
  apply(el, load(key));

  const bar = el.querySelector<HTMLElement>('.panel-bar');
  for (const side of ['sw', 'se'] as const) {
    const grip = document.createElement('span');
    grip.className = `win-grip win-grip-${side}`;
    grip.setAttribute('aria-hidden', 'true');
    el.appendChild(grip);
    grip.addEventListener('pointerdown', (e) => startDrag(e, side));
  }
  bar?.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('a, button, input')) return;
    startDrag(e, 'move');
  });
  bar?.addEventListener('dblclick', (e) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    save(key, null);
    apply(el, null);
    onChange?.();
  });

  function startDrag(e: PointerEvent, mode: 'move' | 'sw' | 'se') {
    if (isMobile() || e.button !== 0) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const start = { px: e.clientX, py: e.clientY, x: r.left, y: r.top, w: r.width, h: r.height };
    const keepAutoHeight = mode === 'move' && !el.classList.contains('sized');
    el.classList.add('dragging');
    document.body.classList.add('win-dragging');
    window.dispatchEvent(new CustomEvent('win:drag', { detail: true }));
    let g: Geom = { x: r.left, y: r.top, w: r.width, h: keepAutoHeight ? undefined : r.height };

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.px;
      const dy = ev.clientY - start.py;
      if (mode === 'move') g = { ...g, x: start.x + dx, y: start.y + dy };
      else if (mode === 'se') g = { x: start.x, y: start.y, w: start.w + dx, h: start.h + dy };
      else {
        const w = Math.max(MIN_W, start.w - dx);
        g = { x: start.x + start.w - w, y: start.y, w, h: start.h + dy };
      }
      apply(el, g);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.classList.remove('dragging');
      document.body.classList.remove('win-dragging');
      window.dispatchEvent(new CustomEvent('win:drag', { detail: false }));
      save(key, clamp(g));
      onChange?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  const onResize = () => {
    if (!el.isConnected) return window.removeEventListener('resize', onResize);
    apply(el, load(key));
  };
  window.addEventListener('resize', onResize);
}
