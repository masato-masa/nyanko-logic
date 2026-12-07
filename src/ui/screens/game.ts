import { type Card, type Level, type State, type Step, CARD_NAME, compile, expandIdx, handOf, initialState, isClear, run } from '../../engine.ts';
import { ALL_LEVELS, getLevel, nextLevelId } from '../../levels.ts';
import { nextProgram } from '../../solver.ts';
import { BAND_TEACH, FIRST_OF_BAND } from '../../texts.ts';
import { cardHtml, cardItemArt, catArt, fishArt, homeArt, loadArt, rockArt } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';

const SVGNS = 'http://www.w3.org/2000/svg';
const PAD = 6;
/** 段差 1 段ぶんの持ち上げ（マスの大きさに対する割合） */
const LIFT = 0.16;
const TOP = ['#f4ead6', '#cfe3b4', '#9fcb8a'];
const SIDE = ['#d9c7a6', '#a9c48e', '#77a865'];
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const encode = (runs: Card[][]): string => runs.map((p) => p.join('.')).join('|');
const decode = (s: string): Card[][] => (s ? s.split('|').map((p) => p.split('.') as Card[]) : []);

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const level = getLevel(levelId);
  if (!level) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const L: Level = compile(level);
  const next = nextLevelId(level.id);
  const no = ALL_LEVELS.indexOf(level) + 1;
  const fast = reduced();

  // ---- 状態 ----
  let cur: State = initialState(L);
  /** 実行前の状態と、その回の並び */
  let hist: { s: State; prog: Card[] }[] = [];
  /** 並べる列（手札の何枚目かを持つ） */
  let row: number[] = [];
  let busy = false;
  let disposed = false;
  let hints = 0;
  let fresh = new Set<number>(); // 拾ったばかりの手札（NEW）
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  // 途中から
  const saved = deps.store.progress(level.id);
  if (saved) {
    for (const prog of decode(saved.a)) {
      const n = run(L, cur, prog);
      if (!n || isClear(L, n)) break;
      hist.push({ s: cur, prog });
      cur = n;
    }
    hints = saved.h;
  }
  const hand = (): Card[] => handOf(L, cur);
  /** 列の並び（カード） */
  const prog = (): Card[] => row.map((i) => hand()[i]!);
  const restoreRow = (p: Card[]): void => {
    const h = hand();
    const used = new Set<number>();
    row = [];
    for (const c of p) {
      const i = h.findIndex((x, k) => x === c && !used.has(k));
      if (i < 0) continue;
      used.add(i);
      row.push(i);
    }
  };
  if (hist.length) restoreRow(hist.at(-1)!.prog);

  // ---- DOM ----
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${no}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">おなか</span><span class="belly" aria-live="polite"></span></span>
          <span class="stat"><span class="stat-label">じっこう</span><span class="stat-num runs-now">0</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="stage"><svg class="board" xmlns="${SVGNS}" role="img" aria-label="盤"></svg></div></div>
      <p class="msg" aria-live="polite"></p>
      <section class="deck">
        <div class="row-label">ならべる</div>
        <div class="prog" role="list" aria-label="ならべたカード"></div>
        <div class="row-label">てふだ</div>
        <div class="hand" role="list" aria-label="手札"></div>
      </section>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="ひとつ前のじっこうに戻す">${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="最初から">${iconReset()}</button>
        <button class="go-btn" type="button">じっこう</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <svg class="message-pic" viewBox="0 0 220 120" width="200" height="110" aria-hidden="true">
            <g transform="translate(120 6) scale(1)">${homeArt()}</g><g transform="translate(40 30) scale(.8)">${catArt()}</g>
          </svg>
          <p class="message-title">おうちについた！</p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends Element>(sel: string): T => root.querySelector<T>(sel)!;
  const svg = q<SVGSVGElement>('.board');
  const stageEl = q<HTMLElement>('.stage');
  const wrap = q<HTMLElement>('.board-wrap');
  const msg = q<HTMLElement>('.msg');
  const progEl = q<HTMLElement>('.prog');
  const handEl = q<HTMLElement>('.hand');
  const goBtn = q<HTMLButtonElement>('.go-btn');
  const overlay = q<HTMLElement>('.game-message');
  if (!next) q<HTMLElement>('.next-btn').hidden = true;

  // ---- 盤 ----
  let t = 48;
  const lift = (): number => t * LIFT;
  const cx = (p: number): number => PAD + (p % L.w) * t;
  const cy = (p: number): number => PAD + Math.floor(p / L.w) * t + 2 * lift() - Math.max(0, L.height[p]!) * lift();
  let catG: SVGGElement;
  let catIn: SVGGElement;
  const itemEls = new Map<number, SVGGElement>();
  const layout = (): void => {
    const W = wrap.clientWidth - 8;
    const H = wrap.clientHeight - 8;
    t = Math.max(24, Math.min(72, Math.floor(Math.min((W - PAD * 2) / L.w, (H - PAD * 2) / (L.h + 2 * LIFT)))));
    const w = L.w * t + PAD * 2;
    const h = L.h * t + 2 * lift() + PAD * 2;
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    stageEl.style.width = `${w}px`;
    stageEl.style.height = `${h}px`;
    drawBoard();
  };
  const drawBoard = (): void => {
    const s = t / 100;
    let out = '';
    for (let r = 0; r < L.h; r++)
      for (let c = 0; c < L.w; c++) {
        const p = r * L.w + c;
        const hh = L.height[p]!;
        const x = cx(p);
        if (hh < 0) {
          const y = PAD + r * t + 2 * lift();
          out += `<rect x="${x + 1}" y="${y + 1}" width="${t - 2}" height="${t - 2}" rx="${t * 0.12}" fill="#e7dccb"/>`;
          out += `<g transform="translate(${x} ${y}) scale(${s})">${rockArt()}</g>`;
          continue;
        }
        const y = cy(p);
        const side = hh * lift() + 2;
        if (hh > 0) out += `<rect x="${x + 1}" y="${y + 1}" width="${t - 2}" height="${t - 2 + side}" rx="${t * 0.12}" fill="${SIDE[hh]}"/>`;
        out += `<rect x="${x + 1}" y="${y + 1}" width="${t - 2}" height="${t - 2}" rx="${t * 0.12}" fill="${TOP[hh]}" stroke="#00000010"/>`;
        if (hh > 0) out += `<text x="${x + t - 6}" y="${y + 13}" text-anchor="end" font-size="${Math.max(9, t * 0.2)}" font-weight="700" fill="#4f7a3e" opacity=".55">${hh}</text>`;
      }
    // 家は段差より手前に描く（手前の高い段に隠れないように）
    out += `<g transform="translate(${cx(L.home)} ${cy(L.home)}) scale(${s})">${homeArt()}</g>`;
    svg.innerHTML = out;
    itemEls.clear();
    level.items.forEach((it, i) => {
      if (cur.got & (1 << i)) return;
      const p = it.r * L.w + it.c;
      const g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('transform', `translate(${cx(p)} ${cy(p)}) scale(${s})`);
      g.innerHTML = it.kind === 'fish' ? fishArt() : cardItemArt(it.card!);
      g.classList.add('item');
      svg.appendChild(g);
      itemEls.set(i, g);
    });
    catG = document.createElementNS(SVGNS, 'g');
    catG.classList.add('cat');
    catIn = document.createElementNS(SVGNS, 'g');
    catIn.classList.add('cat-in');
    catIn.innerHTML = `<g class="cat-dir"><path d="M50 2 L60 13 L40 13 Z" fill="#9179d1"/></g><g class="cat-body">${catArt()}</g>`;
    catG.appendChild(catIn);
    svg.appendChild(catG);
    placeCat(cur.pos, cur.dir, false);
  };
  const placeCat = (pos: number, dir: number, anim: boolean): void => {
    const s = t / 100;
    catG.style.transition = anim && !fast ? 'transform 0.2s ease' : 'none';
    catG.style.transform = `translate(${cx(pos)}px, ${cy(pos)}px) scale(${s})`;
    const dirG = catIn.querySelector<SVGGElement>('.cat-dir')!;
    dirG.setAttribute('transform', `rotate(${dir * 90} 50 50)`);
  };
  const bounce = (cls: string): void => {
    catIn.classList.remove('bump', 'hop', 'turn');
    void catIn.getBoundingClientRect();
    catIn.classList.add(cls);
  };

  // ---- 列と手札 ----
  const drawDeck = (active = -1): void => {
    const h = hand();
    const slots = h.length;
    let ph = '';
    for (let k = 0; k < slots; k++) {
      const i = row[k];
      if (i === undefined) ph += `<span class="slot empty" role="listitem"></span>`;
      else ph += `<button class="slot card${k === active ? ' on' : ''}" type="button" data-k="${k}" aria-label="${CARD_NAME[h[i]!]}（はずす）">${cardHtml(h[i]!)}</button>`;
    }
    progEl.innerHTML = ph;
    progEl.style.setProperty('--n', String(slots));
    let hh = '';
    h.forEach((c, i) => {
      const used = row.includes(i);
      hh += `<button class="hcard card${used ? ' used' : ''}${fresh.has(i) ? ' new' : ''}" type="button" data-i="${i}" ${used ? 'disabled' : ''} aria-label="${CARD_NAME[c]}">${cardHtml(c)}</button>`;
    });
    handEl.innerHTML = hh;
    handEl.style.setProperty('--n', String(h.length));
  };
  const drawStatus = (): void => {
    const belly = q<HTMLElement>('.belly');
    const n = cur.hunger;
    belly.innerHTML = n > 0 ? Array.from({ length: Math.min(n, 9) }, () => '<span class="belly-dot"></span>').join('') + `<span class="stat-num">${n}</span>` : '<span class="stat-num empty">0</span>';
    q<HTMLElement>('.runs-now').textContent = String(hist.length);
    q<HTMLButtonElement>('.undo-btn').disabled = busy || hist.length === 0;
    q<HTMLButtonElement>('.retry-btn').disabled = busy || hist.length === 0;
    goBtn.disabled = busy || row.length === 0 || cur.hunger <= 0 || isClear(L, cur);
    q<HTMLButtonElement>('.hint-btn').disabled = busy || isClear(L, cur);
  };
  const teach = (): string => {
    const band = FIRST_OF_BAND[level.id];
    return band ? BAND_TEACH[band]! : '';
  };
  const setMsg = (s: string, note = false): void => {
    msg.textContent = s;
    msg.classList.toggle('note', note);
  };
  const idleMsg = (): void => {
    if (cur.hunger <= 0 && !isClear(L, cur)) setMsg('おなかがぺこぺこ… ひとつ戻すか、最初からやり直そう', true);
    else setMsg(hist.length === 0 ? teach() || `おなか ${cur.hunger} 回ぶんで、おうちにぴったり止まろう` : '');
  };
  const persist = (): void => deps.store.setProgress(level.id, { a: encode(hist.map((x) => x.prog)), h: hints });

  // ---- 実行 ----
  const execute = (): void => {
    if (busy) return;
    const p = prog();
    if (!p.length || cur.hunger <= 0) return;
    busy = true;
    fresh = new Set();
    const before = cur;
    const trace: Step[] = [];
    const after = run(L, cur, p, trace)!;
    const idx = expandIdx(p);
    const ms = fast ? 60 : Math.max(110, Math.min(300, 3600 / Math.max(1, trace.length)));
    cur = { ...before, hunger: before.hunger - 1 };
    drawStatus();
    setMsg('');
    let i = 0;
    const tick = (): void => {
      if (i >= trace.length) return finish(before, p, after);
      const st = trace[i]!;
      drawDeck(idx[i]!);
      placeCat(st.pos, st.dir, true);
      if (st.kind === 'bump') {
        bounce('bump');
        sfx.cat();
      } else if (st.kind === 'jump') {
        bounce('hop');
        sfx.warp();
      } else if (st.kind === 'turn') {
        bounce('turn');
        sfx.back();
      } else sfx.step();
      if (st.pick >= 0) {
        const el = itemEls.get(st.pick);
        el?.classList.add('picked');
        later(() => el?.remove(), 300);
        if (level.items[st.pick]!.kind === 'fish') sfx.cheese();
        else sfx.sw();
      }
      cur = { ...cur, hunger: st.hunger };
      drawStatus();
      i++;
      later(tick, ms);
    };
    later(tick, 120);
  };
  const finish = (before: State, p: Card[], after: State): void => {
    const oldHand = handOf(L, before).length;
    hist.push({ s: before, prog: p });
    cur = after;
    // 拾ったカードは手札の後ろに増える
    const h = hand();
    for (let k = oldHand; k < h.length; k++) fresh.add(k);
    restoreRow(p);
    busy = false;
    drawDeck();
    drawStatus();
    if (isClear(L, cur)) {
      deps.store.record(level.id, hints, hist.length);
      sfx.clear();
      svg.classList.add('solved');
      q<HTMLElement>('.message-sub').textContent = `${hist.length} 回のじっこうで とうちゃく`;
      later(() => (overlay.hidden = false), fast ? 100 : 700);
      return;
    }
    persist();
    if (fresh.size) setMsg(`カードをひろった！ 次のじっこうから使える`, true);
    else idleMsg();
    if (cur.hunger <= 0) sfx.caught();
  };

  const undo = (): void => {
    if (busy || !hist.length) return;
    const last = hist.pop()!;
    cur = last.s;
    fresh = new Set();
    restoreRow(last.prog);
    sfx.back();
    persist();
    refresh();
  };
  const reset = (): void => {
    if (busy) return;
    cur = initialState(L);
    hist = [];
    row = [];
    fresh = new Set();
    svg.classList.remove('solved');
    deps.store.dropSave(level.id);
    sfx.back();
    refresh();
  };
  const hint = (): void => {
    if (busy || isClear(L, cur)) return;
    let s = cur;
    // おなかが尽きた・行き詰まったなら、届く所まで戻ってから教える
    while (!nextProgram(L, s) && hist.length) {
      const last = hist.pop()!;
      s = last.s;
    }
    cur = s;
    const p = nextProgram(L, cur);
    if (!p) return;
    hints++;
    restoreRow(p);
    persist();
    sfx.hint();
    refresh();
    setMsg('ヒント: この並びでじっこうしてみよう', true);
  };
  const refresh = (): void => {
    drawBoard();
    drawDeck();
    drawStatus();
    idleMsg();
  };

  // ---- 入力 ----
  const onClick = (ev: Event): void => {
    const el = ev.target as HTMLElement;
    if (el.closest('.back-btn')) return deps.go({ screen: 'home' });
    if (el.closest('.help-btn')) return openHelpSheet();
    if (el.closest('.settings-btn')) return openSettingsSheet();
    if (el.closest('.next-btn') && next) return deps.go({ screen: 'play', levelId: next });
    if (el.closest('.again-btn')) {
      overlay.hidden = true;
      return reset();
    }
    if (el.closest('.select-btn')) return deps.go({ screen: 'select' });
    if (busy || !overlay.hidden) return;
    const hc = el.closest<HTMLElement>('.hcard');
    if (hc && !hc.hasAttribute('disabled')) {
      const i = Number(hc.dataset.i);
      if (!row.includes(i) && row.length < hand().length) {
        row.push(i);
        fresh.delete(i);
        sfx.step();
        drawDeck();
        drawStatus();
      }
      return;
    }
    const sl = el.closest<HTMLElement>('.slot.card');
    if (sl) {
      row.splice(Number(sl.dataset.k), 1);
      sfx.back();
      drawDeck();
      drawStatus();
      return;
    }
    if (el.closest('.go-btn')) return execute();
    if (el.closest('.undo-btn')) return undo();
    if (el.closest('.retry-btn')) return reset();
    if (el.closest('.hint-btn')) return hint();
  };
  root.addEventListener('click', onClick);
  const ro = new ResizeObserver(() => layout());
  ro.observe(wrap);
  loadArt(() => !disposed && drawBoard());
  layout();
  drawDeck();
  drawStatus();
  idleMsg();
  return () => {
    disposed = true;
    for (const id of timers) window.clearTimeout(id);
    ro.disconnect();
    root.removeEventListener('click', onClick);
  };
}
