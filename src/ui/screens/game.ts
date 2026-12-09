import { type Card, type Level, type State, type Step, CARD_NAME, compile, handOf, initialState, isClear, isInf, isLoop, itemLeft, run } from '../../engine.ts';
import { ALL_LEVELS, getLevel, nextLevelId } from '../../levels.ts';
import { type Node, nextProgram, solve } from '../../solver.ts';
import { cardHtml, cardItemArt, catArt, homeArt, loadArt, rockArt } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';

const SVGNS = 'http://www.w3.org/2000/svg';
const PAD = 10;
/** 段差 1 段ぶんの持ち上げ（マスの大きさに対する割合） */
const LIFT = 0.16;
/** 床の色（0: 平地、1: 段差。段差は 1 段だけ） */
const TOP = ['#f4ead6', '#cfe3b4'];
const SIDE = ['#d9c7a6', '#a9c48e'];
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
  /** ループのカード（手札の何枚目か）に選んだ回数。×2・×3・∞ */
  const loopSel = new Map<number, Card>();
  /** 並べたカードの、実際の形（ループは選んだ回数の X2・X3・IN） */
  const shown = (i: number): Card => (hand()[i] === 'LP' ? (loopSel.get(i) ?? 'X2') : hand()[i]!);
  /** 列の並び（カード） */
  const prog = (): Card[] => row.map(shown);
  const restoreRow = (p: Card[]): void => {
    const h = hand();
    const used = new Set<number>();
    row = [];
    loopSel.clear();
    for (const c of p) {
      const want: Card = isLoop(c) ? 'LP' : c;
      const i = h.findIndex((x, k) => x === want && !used.has(k));
      if (i < 0) continue;
      used.add(i);
      row.push(i);
      if (isLoop(c)) loopSel.set(i, c);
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
          <span class="stat"><span class="stat-label">体力</span><span class="belly" aria-live="polite"></span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="stage"><svg class="board" xmlns="${SVGNS}" role="img" aria-label="盤"></svg></div></div>
      <section class="deck">
        <div class="prog" role="list" aria-label="並べたカード"></div>
        <div class="hand" role="list" aria-label="手札"></div>
      </section>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="一つ前の実行に戻す">${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="最初から">${iconReset()}</button>
        <button class="go-btn" type="button">実行</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <svg class="message-pic" viewBox="0 0 220 120" width="200" height="110" aria-hidden="true">
            <g transform="translate(120 6) scale(1)">${homeArt()}</g><g transform="translate(40 30) scale(.8)">${catArt(2)}</g>
          </svg>
          <p class="message-title">お家に着いた！</p>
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
  const progEl = q<HTMLElement>('.prog');
  const handEl = q<HTMLElement>('.hand');
  const goBtn = q<HTMLButtonElement>('.go-btn');
  const overlay = q<HTMLElement>('.game-message');
  if (!next) q<HTMLElement>('.next-btn').hidden = true;

  // ---- 盤 ----
  let t = 48;
  const lift = (): number => t * LIFT;
  const cx = (p: number): number => PAD + (p % L.w) * t;
  /** 段差がある面だけ、いちばん高い段のぶん上を空ける */
  const topH = Math.max(0, ...L.height);
  const cy = (p: number): number => PAD + Math.floor(p / L.w) * t + topH * lift() - Math.max(0, L.height[p]!) * lift();
  let catG: SVGGElement;
  let catIn: SVGGElement;
  const itemEls = new Map<number, SVGGElement>();
  const layout = (): void => {
    const W = wrap.clientWidth - 8;
    const H = wrap.clientHeight - 8;
    t = Math.max(24, Math.min(72, Math.floor(Math.min((W - PAD * 2) / L.w, (H - PAD * 2) / (L.h + topH * LIFT)))));
    const w = L.w * t + PAD * 2;
    const h = L.h * t + topH * lift() + PAD * 2;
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
          const y = PAD + r * t + topH * lift();
          out += `<rect x="${x + 1}" y="${y + 1}" width="${t - 2}" height="${t - 2}" rx="${t * 0.12}" fill="#e7dccb"/>`;
          out += `<g transform="translate(${x} ${y}) scale(${s})">${rockArt()}</g>`;
          continue;
        }
        const y = cy(p);
        const side = hh * lift() + 2;
        if (hh > 0) out += `<rect x="${x + 1}" y="${y + 1}" width="${t - 2}" height="${t - 2 + side}" rx="${t * 0.12}" fill="${SIDE[hh]}"/>`;
        out += `<rect x="${x + 1}" y="${y + 1}" width="${t - 2}" height="${t - 2}" rx="${t * 0.12}" fill="${TOP[hh]}" stroke="#00000010"/>`;
        // 段差は 1 段だけなので、高さの数字は出さない（色と側面の厚みで分かる）
      }
    // 家は段差より手前に描く（手前の高い段に隠れないように）
    out += `<g transform="translate(${cx(L.home)} ${cy(L.home)}) scale(${s})">${homeArt()}</g>`;
    svg.innerHTML = out;
    itemEls.clear();
    level.items.forEach((it, i) => {
      if (!itemLeft(L, cur.got, i)) return;
      const p = it.r * L.w + it.c;
      const g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('transform', `translate(${cx(p)} ${cy(p)}) scale(${s})`);
      g.innerHTML = cardItemArt(it.card, it.group ?? -1);
      g.classList.add('item');
      svg.appendChild(g);
      itemEls.set(i, g);
    });
    catG = document.createElementNS(SVGNS, 'g');
    catG.classList.add('cat');
    catIn = document.createElementNS(SVGNS, 'g');
    catIn.classList.add('cat-in');
    catIn.innerHTML = `<g class="cat-body">${catArt(cur.dir)}</g>`;
    catG.appendChild(catIn);
    svg.appendChild(catG);
    placeCat(cur.pos, cur.dir, false);
  };
  const placeCat = (pos: number, dir: number, anim: boolean): void => {
    const s = t / 100;
    catG.style.transition = anim && !fast ? 'transform 0.2s ease' : 'none';
    catG.style.transform = `translate(${cx(pos)}px, ${cy(pos)}px) scale(${s})`;
    // 向きごとの絵に差し替える（同じ向きなら描き直さない）
    if (catIn.dataset.dir !== String(dir)) {
      catIn.dataset.dir = String(dir);
      catIn.querySelector('.cat-body')!.innerHTML = catArt(dir);
    }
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
      else ph += `<button class="slot card${k === active ? ' on' : ''}" type="button" data-k="${k}" aria-label="${CARD_NAME[shown(i)]}（${h[i] === 'LP' ? '押すと回数が変わる' : 'はずす'}）">${cardHtml(shown(i))}</button>`;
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
    q<HTMLButtonElement>('.undo-btn').disabled = busy || hist.length === 0;
    q<HTMLButtonElement>('.retry-btn').disabled = busy || hist.length === 0;
    goBtn.disabled = busy || row.length === 0 || cur.hunger <= 0 || isClear(L, cur);
    q<HTMLButtonElement>('.hint-btn').disabled = busy || isClear(L, cur);
  };
  const persist = (): void => deps.store.setProgress(level.id, { a: encode(hist.map((x) => x.prog)), h: hints });

  // ---- 実行 ----
  const execute = (): void => {
    if (busy) return;
    const p = prog();
    if (!p.length || cur.hunger <= 0) return;
    const before = cur;
    const trace: Step[] = [];
    const after = run(L, cur, p, trace);
    if (!after) {
      // 無限ループが家に着けないまま同じ所に戻る。動かさず、体力も減らさない
      sfx.bump();
      toast('止まらない並びです。家に着けません');
      return;
    }
    busy = true;
    fresh = new Set();
    const ms = fast ? 40 : Math.max(40, Math.min(300, 3600 / Math.max(1, trace.length)));
    cur = { ...before, hunger: before.hunger - 1 };
    drawStatus();
    sfx.resetSteps();
    let i = 0;
    const tick = (): void => {
      if (i >= trace.length) return finish(before, p, after);
      const st = trace[i]!;
      drawDeck(st.i);
      placeCat(st.pos, st.dir, true);
      if (st.kind === 'check') {
        // チェックは動かない（条件が合わなければ、後ろの命令は飛ばされる）
      } else if (st.kind === 'bump') {
        bounce('bump');
        sfx.bump();
      } else if (st.kind === 'jump') {
        bounce('hop');
        sfx.jump();
      } else if (st.kind === 'turn') {
        bounce('turn');
        sfx.turn();
      } else sfx.step();
      if (st.pick >= 0) {
        const el = itemEls.get(st.pick);
        el?.classList.add('picked');
        later(() => el?.remove(), 300);
        // 2 択の相手は、このとき取れなくなって消える
        level.items.forEach((o, k) => {
          if (k !== st.pick && o.group !== undefined && o.group === level.items[st.pick]!.group) {
            const oe = itemEls.get(k);
            oe?.classList.add('picked');
            later(() => oe?.remove(), 300);
          }
        });
        sfx.pick();
      }
      cur = { ...cur, hunger: st.hunger };
      drawStatus();
      i++;
      later(tick, st.kind === 'check' ? ms * 0.4 : ms);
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
      q<HTMLElement>('.message-sub').textContent = `${hist.length} 回の実行で到着`;
      later(() => (overlay.hidden = false), fast ? 100 : 700);
      return;
    }
    persist();
    if (cur.hunger <= 0) sfx.empty();
  };

  const toast = (text: string): void => {
    wrap.querySelector('.toast')?.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.textContent = text;
    wrap.appendChild(el);
    later(() => el.remove(), 2300);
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
  /** ヒント用。最初の状態から一度だけ解き、以後はその結果を使う */
  let solved: Map<number, Node> | null = null;
  const hint = (): void => {
    if (busy || isClear(L, cur)) return;
    solved ??= solve(L, initialState(L)).memo;
    let s = cur;
    // おなかが尽きた・行き詰まったなら、届く所まで戻ってから教える
    while (!nextProgram(L, s, solved) && hist.length) {
      const last = hist.pop()!;
      s = last.s;
    }
    cur = s;
    const p = nextProgram(L, cur, solved);
    if (!p) return;
    hints++;
    restoreRow(p);
    persist();
    sfx.hint();
    refresh();
  };
  const refresh = (): void => {
    drawBoard();
    drawDeck();
    drawStatus();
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
      // ∞ の後ろには置けない（そこから先は動かないため）
      if (row.some((k) => isInf(shown(k)))) {
        toast('∞ のループは列の最後に置きます');
        return;
      }
      if (!row.includes(i) && row.length < hand().length) {
        row.push(i);
        if (hand()[i] === 'LP') loopSel.set(i, 'X2');
        fresh.delete(i);
        sfx.step();
        drawDeck();
        drawStatus();
      }
      return;
    }
    const sl = el.closest<HTMLElement>('.slot.card');
    if (sl) {
      const k = Number(sl.dataset.k);
      const hi = row[k]!;
      // ループは押すたびに ×2 → ×3 → ∞ → 外す
      if (hand()[hi] === 'LP' && loopSel.get(hi) !== 'IN') {
        const nx: Card = loopSel.get(hi) === 'X3' ? 'IN' : 'X3';
        if (nx === 'IN' && k !== row.length - 1) {
          toast('∞ のループは列の最後に置きます');
          return;
        }
        loopSel.set(hi, nx);
        sfx.step();
        drawDeck();
        drawStatus();
        return;
      }
      loopSel.delete(hi);
      row.splice(k, 1);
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
  return () => {
    disposed = true;
    for (const id of timers) window.clearTimeout(id);
    ro.disconnect();
    root.removeEventListener('click', onClick);
  };
}
