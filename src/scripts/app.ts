/**
 * 사이트 전역 스크립트. 페이지 이동(ClientRouter) 중 이 모듈이 다시 실행돼도
 * 3D 장면·플레이어·이벤트가 한 번만 만들어지도록 window 플래그로 막는다.
 */
import { navigate } from 'astro:transitions/client';
import { createShelfScene, type BoardKey } from './shelf';
import { createPlayer, type Track } from './player';
import { makeWindow } from './windows';
import { playClick, primeClick } from './sfx';

const w = window as unknown as { __tezeBooted?: boolean };
if (!w.__tezeBooted) {
  w.__tezeBooted = true;
  boot();
}

function boot() {
  primeClick();
  // 링크·버튼을 누르면 딸깍 (3D 물건은 shelf.ts에서)
  document.addEventListener(
    'click',
    (e) => {
      if ((e.target as HTMLElement).closest('a[href], button, [role="button"], summary, label, [data-zoom]')) playClick();
    },
    true,
  );
  type Scene = ReturnType<typeof createShelfScene>;
  let scene: Scene | null = null;
  let player: ReturnType<typeof createPlayer> | null = null;
  let pendingRadio = false;

  const openRadio = () => {
    if (document.querySelector('main.panel')) {
      // 게시판 창이 열려 있으면 닫고 나서 라디오로
      pendingRadio = true;
      navigate(document.querySelector<HTMLAnchorElement>('[data-close]')!.href);
      return;
    }
    scene?.enterRadio();
    player?.start();
  };

  function init() {
    const stage = document.getElementById('stage');
    if (!stage || scene || stage.querySelector('canvas')) return;
    try {
      const tracks: Track[] = JSON.parse(stage.dataset.tracks || '[]');
      player = createPlayer(tracks, !!stage.dataset.shuffle, (st) => scene?.setRadioState(st));
      if (stage.dataset.autoplay) player.autoplay();
      const items = JSON.parse(stage.dataset.items || '{}');
      // 액자: 날짜마다 캐릭터 한 명 (같은 날엔 누구에게나 같은 캐릭터)
      const cast: { name: string; src: string; href: string }[] = JSON.parse(stage.dataset.cast || '[]');
      const today = cast.length ? cast[dailyIndex(cast.length)] : null;
      if (today) items.frame = { label: today.name, sub: 'today', href: today.href };
      // 아크릴 스탠드: 들어올 때마다 랜덤으로 한 장
      const stands: { src: string; name: string }[] = JSON.parse(stage.dataset.stands || '[]');
      const stand = stands.length ? stands[Math.floor(Math.random() * stands.length)] : null;
      scene = createShelfScene(stage, {
        items,
        books: JSON.parse(stage.dataset.books || '[]'),
        frame: today?.src,
        stand: stand?.src,
        onSelect: (key) => {
          switch (key) {
            case 'bgm':
              return openRadio();
            case 'radio-play':
              return player?.playPause();
            case 'radio-next':
              return player?.next();
            case 'radio-prev':
              return player?.prev();
            case 'radio-vol':
              if (player) scene?.radioFlash(player.cycleVolume());
              return;
            case 'radio-exit':
              return scene?.exitRadio();
          }
          if (items[key]?.href) navigate(items[key].href);
        },
      });
      player.emit();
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
        // 물건이 창 옆에 일정 거리(gap)를 두고 붙어 있게 씬을 민다
        // (씬을 w만큼 밀면 물건 중심이 (vw - w) / 2 로 간다)
        const gap = window.innerHeight * 0.25;
        if (r.left + r.width / 2 > vw / 2) w = vw - 2 * Math.max(gap, r.left - gap);
        else w = vw - 2 * Math.min(vw - gap, r.right + gap);
      } else h = panel.offsetHeight + 10;
    }
    scene?.setActive(board, w, h);
  }

  document.addEventListener('astro:page-load', () => {
    init();
    const panel = document.querySelector<HTMLElement>('main.panel');
    // 창을 옮기거나 키워도 3D는 그대로 (연결선만 따라감)
    if (panel) makeWindow(panel, 'panel');
    // 창을 닫고 나오면(게시판이 없는 첫 화면) 옮겨 둔 위치·크기를 잊는다
    else localStorage.removeItem('win:panel');
    syncPanel();
    if (pendingRadio && !panel) {
      pendingRadio = false;
      scene?.enterRadio();
      player?.start();
    }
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
    // 블러 처리한 이미지는 첫 클릭에 가림막만 걷는다
    const veiled = t.closest<HTMLElement>('.shot.veiled');
    if (veiled) {
      veiled.classList.remove('veiled');
      veiled.querySelector('.veil')?.remove();
      return;
    }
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
    if (scene?.isRadio()) return scene.exitRadio();
    const close = document.querySelector<HTMLAnchorElement>('[data-close]');
    if (close) navigate(close.href);
  });
}

/** 오늘 날짜(이 기기 기준)로 0..n-1 중 하나. 날이 바뀌면 다른 값이 나오도록 섞는다 */
function dailyIndex(n: number) {
  const d = new Date();
  let h = d.getFullYear() * 400 + d.getMonth() * 31 + d.getDate();
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return (h >>> 0) % n;
}
