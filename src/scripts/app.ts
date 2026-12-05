/**
 * 사이트 전역 스크립트. 페이지 이동(ClientRouter) 중 이 모듈이 다시 실행돼도
 * 3D 장면·플레이어·이벤트가 한 번만 만들어지도록 window 플래그로 막는다.
 */
import { navigate } from 'astro:transitions/client';
import { createShelfScene, type BoardKey } from './shelf';
import { createPlayer } from './player';
import { makeWindow } from './windows';

const w = window as unknown as { __tezeBooted?: boolean };
if (!w.__tezeBooted) {
  w.__tezeBooted = true;
  boot();
}

function boot() {
  type Scene = ReturnType<typeof createShelfScene>;
  let scene: Scene | null = null;
  const player = createPlayer({
    onOpen: (open) => scene?.setPinned('bgm', open),
    onPlaying: (on) => scene?.setPlaying(on),
  });

  function init() {
    const stage = document.getElementById('stage');
    if (!stage || scene || stage.querySelector('canvas')) return;
    try {
      scene = createShelfScene(stage, {
        items: JSON.parse(stage.dataset.items || '{}'),
        onSelect: (key) => {
          if (key === 'bgm') return player.toggle();
          const items = JSON.parse(stage.dataset.items || '{}');
          navigate(items[key].href);
        },
      });
    } catch (err) {
      console.error(err);
      stage.innerHTML = '<p style="padding:90px 26px;font:12px monospace">3D를 불러올 수 없어요. 위 메뉴를 이용해주세요.</p>';
    }
  }

  function syncPanel() {
    const panel = document.querySelector<HTMLElement>('main.panel');
    const board = (panel?.dataset.board as BoardKey) || null;
    let w = 0;
    let h = 0;
    if (panel) {
      const vw = window.innerWidth;
      const r = panel.getBoundingClientRect();
      if (vw > 760) {
        // 창이 오른쪽에 있으면 씬을 왼쪽으로, 왼쪽에 있으면 오른쪽으로 밀어서 빈 공간 가운데에 물건이 오게
        if (r.left + r.width / 2 > vw / 2) w = Math.max(0, vw - r.left + 10);
        else w = -Math.max(0, r.right + 10);
      } else h = panel.offsetHeight + 10;
    }
    scene?.setActive(board, w, h);
  }

  document.addEventListener('astro:page-load', () => {
    init();
    const panel = document.querySelector<HTMLElement>('main.panel');
    // 창을 옮기거나 키워도 3D는 그대로 (연결선만 따라감)
    if (panel) makeWindow(panel, 'panel');
    const playerEl = document.querySelector<HTMLElement>('[data-player]');
    if (playerEl) makeWindow(playerEl, 'player');
    syncPanel();
  });
  window.addEventListener('resize', syncPanel);

  // 창을 끄는 동안 3D는 회전 잠금, 휠 확대/축소만 허용
  const onDragWheel = (e: WheelEvent) => {
    e.preventDefault();
    scene?.zoomBy(e.deltaY);
  };
  window.addEventListener('win:drag', (e) => {
    const on = (e as CustomEvent<boolean>).detail;
    scene?.setRotateLocked(on);
    if (on) window.addEventListener('wheel', onDragWheel, { passive: false });
    else window.removeEventListener('wheel', onDragWheel);
  });

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const img = t.closest<HTMLImageElement>('[data-zoom]');
    const lb = document.querySelector<HTMLElement>('[data-lightbox]');
    if (img && lb) {
      lb.querySelector('img')!.src = img.dataset.full || img.src;
      lb.querySelector('p')!.textContent = img.dataset.caption || '';
      lb.classList.add('on');
    } else if (t.closest('[data-lightbox]')) lb?.classList.remove('on');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const lb = document.querySelector('[data-lightbox].on');
    if (lb) return lb.classList.remove('on');
    if (player.isOpen()) return player.toggle(false);
    const close = document.querySelector<HTMLAnchorElement>('[data-close]');
    if (close) navigate(close.href);
  });
}
