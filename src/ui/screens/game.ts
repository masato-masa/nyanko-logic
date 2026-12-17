import { type Card, type Level, type State, type Step, CARD_NAME, checkCount, compile, handCard, handOf, initialState, isCheck, isClear, isInf, itemLeft, nextForm, placedForm, run, runEx } from '../../engine.ts';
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
/** 床の色（0: 平地、1〜3: 段の高さ。高いほど濃い緑） */
const TOP = ['#f4ead6', '#d4e8b8', '#b4d792', '#93c271'];
const SIDE = ['#d9c7a6', '#adc791', '#8fb070', '#719853'];
/** ドラッグと見なす指の移動（px） */
const DRAG_PX = 7;
/** ∞ の並びの 1 歩の速さ（ms）。止めるまで同じ速さで回り続ける */
const INF_MS = 170;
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
  /** ループ・チェックのカード（手札の何枚目か）に選んだ数。ループは ×2・×3・∞、チェックは 1・2・3 */
  const form = new Map<number, Card>();
  /** 並べたカードの、実際の形 */
  const shown = (i: number): Card => {
    const c = hand()[i]!;
    return c === 'LP' || c === 'CK' ? (form.get(i) ?? placedForm(c)) : c;
  };
  /** 列の並び（カード） */
  const prog = (): Card[] => row.map(shown);
  const restoreRow = (p: Card[]): void => {
    const h = hand();
    const used = new Set<number>();
    row = [];
    form.clear();
    for (const c of p) {
      const want = handCard(c);
      const i = h.findIndex((x, k) => x === want && !used.has(k));
      if (i < 0) continue;
      used.add(i);
      row.push(i);
      if (want !== c) form.set(i, c);
    }
  };
  if (hist.length) restoreRow(hist.at(-1)!.prog);
  /** 実行のあとに並べ替えた跡（戻すで 1 手ずつ戻る）。実行・戻す・最初から・ヒントで空にする */
  let edits: { row: number[]; form: [number, Card][] }[] = [];
  const saveEdit = (): void => {
    edits.push({ row: [...row], form: [...form] });
  };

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
        <button class="tool undo-btn" type="button" aria-label="一つ前に戻す">${iconUndo()}</button>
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
  /** ドラッグ中の見た目（列に入れたときの並びを先に見せる） */
  let preview: { row: number[]; at: number } | null = null;
  /** 実行中の見た目: 動いているカードの位置と、その様子 */
  let act: { k: number; cls: string } | null = null;
  const drawDeck = (): void => {
    const h = hand();
    const slots = h.length;
    const r = preview ? preview.row : row;
    const p = r.map(shown);
    // チェックが守る範囲（縁を赤く光らせる）。まだカードの無い空欄のマスも含める
    const guarded = new Set<number>();
    p.forEach((c, k) => {
      if (!isCheck(c)) return;
      for (let j = k + 1; j <= k + checkCount(c) && j < slots; j++) guarded.add(j);
    });
    let ph = '';
    for (let k = 0; k < slots; k++) {
      const i = r[k];
      if (i === undefined) {
        ph += `<span class="slot empty${guarded.has(k) ? ' in-check' : ''}" role="listitem"></span>`;
        continue;
      }
      const c = shown(i);
      const cls = ['slot', 'card'];
      if (guarded.has(k)) cls.push('in-check');
      if (preview && k === preview.at) cls.push('ghost');
      if (act && act.k === k) cls.push(act.cls);
      const tip = nextForm(c) ? '押すと数が変わる・ドラッグで動かす' : 'ドラッグで動かす・外す';
      ph += `<button class="${cls.join(' ')}" type="button" data-k="${k}" aria-label="${CARD_NAME[c]}（${tip}）">${cardHtml(c)}</button>`;
    }
    progEl.innerHTML = ph;
    progEl.style.setProperty('--n', String(slots));
    let hh = '';
    h.forEach((c, i) => {
      const used = r.includes(i);
      hh += `<button class="hcard card${used ? ' used' : ''}${fresh.has(i) ? ' new' : ''}" type="button" data-i="${i}" ${used ? 'disabled' : ''} aria-label="${CARD_NAME[c]}（ドラッグして上の列に置く）">${cardHtml(c)}</button>`;
    });
    handEl.innerHTML = hh;
    handEl.style.setProperty('--n', String(h.length));
  };
  const drawStatus = (): void => {
    const belly = q<HTMLElement>('.belly');
    const n = cur.hunger;
    belly.innerHTML = n > 0 ? Array.from({ length: Math.min(n, 9) }, () => '<span class="belly-dot"></span>').join('') + `<span class="stat-num">${n}</span>` : '<span class="stat-num empty">0</span>';
    q<HTMLButtonElement>('.undo-btn').disabled = busy || (edits.length === 0 && hist.length === 0);
    q<HTMLButtonElement>('.retry-btn').disabled = busy || (hist.length === 0 && row.length === 0);
    goBtn.textContent = busy ? '止める' : '実行';
    goBtn.classList.toggle('stop', busy);
    goBtn.disabled = busy ? false : row.length === 0 || cur.hunger <= 0 || isClear(L, cur);
    q<HTMLButtonElement>('.hint-btn').disabled = busy || isClear(L, cur);
  };
  const persist = (): void => deps.store.setProgress(level.id, { a: encode(hist.map((x) => x.prog)), h: hints });

  // ---- 実行 ----
  /** 実行中の回（止めるとき元に戻すため） */
  let running: { before: State; p: Card[] } | null = null;
  let tickId = 0;
  const execute = (): void => {
    if (busy) return;
    const p = prog();
    if (!p.length || cur.hunger <= 0) return;
    const before = cur;
    const trace: Step[] = [];
    const res = runEx(L, cur, p, trace);
    busy = true;
    running = { before, p };
    fresh = new Set();
    // ∞ は止めるまで同じ速さで回る。そうでなければ全体が 3.6 秒ほどに収まる速さ
    const inf = p.some(isInf);
    const ms = fast ? 40 : inf ? INF_MS : Math.max(40, Math.min(300, 3600 / Math.max(1, trace.length)));
    cur = { ...before, hunger: before.hunger - 1 };
    drawStatus();
    sfx.resetSteps();
    let i = 0;
    const tick = (): void => {
      if (i >= trace.length) {
        act = null;
        if (res.state) return finish(before, p, res.state);
        // 止め役（100 周しても家に着かない）。体力は減らさずに元に戻す
        cancelRun('100回くり返しても着かないので止めました（体力は減りません）');
        return;
      }
      const st = trace[i]!;
      act = { k: st.i, cls: st.kind === 'skip' ? 'skipped' : st.kind === 'check' ? (st.hit ? 'on hit' : 'on miss') : 'on' };
      drawDeck();
      placeCat(st.pos, st.dir, true);
      if (st.kind === 'check' || st.kind === 'skip' || st.kind === 'loop') {
        // 動かない（チェックが外れたら後ろのカードは飛ばされる）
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
      const wait = st.kind === 'skip' || st.kind === 'loop' ? ms * 0.35 : st.kind === 'check' ? ms * 0.5 : ms;
      tickId = window.setTimeout(() => {
        timers.delete(tickId);
        if (!disposed && running) tick();
      }, wait);
      timers.add(tickId);
    };
    tickId = window.setTimeout(() => {
      timers.delete(tickId);
      if (!disposed && running) tick();
    }, 120);
    timers.add(tickId);
  };
  /** 実行を途中で止める。猫・拾った物・体力をこの回の前に戻す（止めた回は数えない） */
  const cancelRun = (msg: string): void => {
    if (!running) return;
    window.clearTimeout(tickId);
    timers.delete(tickId);
    cur = running.before;
    running = null;
    busy = false;
    act = null;
    sfx.back();
    refresh();
    toast(msg);
  };
  const finish = (before: State, p: Card[], after: State): void => {
    running = null;
    const oldHand = handOf(L, before).length;
    hist.push({ s: before, prog: p });
    edits = [];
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
    if (cur.hunger <= 0) {
      sfx.empty();
      toast('体力がなくなりました。下のボタンで 1 回戻すか、最初からやり直せます');
    }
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
    if (busy) return;
    // 並べ替えた跡があれば、まずそれを 1 手戻す
    const e = edits.pop();
    if (e) {
      row = e.row;
      form.clear();
      for (const [i, c] of e.form) form.set(i, c);
      sfx.back();
      drawDeck();
      drawStatus();
      return;
    }
    if (!hist.length) return;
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
    edits = [];
    fresh = new Set();
    svg.classList.remove('solved');
    deps.store.dropSave(level.id);
    sfx.back();
    refresh();
  };
  /** ヒント用。最初の状態から一度だけ解き、以後はその結果を使う */
  let solved: Map<number, Node> | null = null;
  /** 作ったときの想定の並び（plan）。今までの実行がその通りなら、次の回を教える */
  const plan = level.plan ?? [];
  const onPlan = (k: number): boolean => k <= plan.length && hist.slice(0, k).every((x, j) => encode([x.prog]) === encode([plan[j]!]));
  const hint = (): void => {
    if (busy || isClear(L, cur)) return;
    let p: Card[] | null = null;
    if (plan.length && hist.length < plan.length && onPlan(hist.length)) p = plan[hist.length]!;
    if (!p) {
      solved ??= solve(L, initialState(L)).memo;
      p = nextProgram(L, cur, solved);
    }
    if (!p && plan.length) {
      // 体力が尽きた・行き詰まった: 想定の並びどおりの所まで戻ってから教える
      while (hist.length && !(hist.length < plan.length && onPlan(hist.length))) hist.pop();
      cur = initialState(L);
      for (const x of hist) cur = run(L, cur, x.prog) ?? cur;
      p = plan[hist.length]!;
    }
    if (!p) return;
    hints++;
    fresh = new Set();
    edits = [];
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
  // カードはドラッグで置く・並べ替える・外す。置いたループ・チェックを押すと数が変わる。手札を押しても何も置かない。
  type Drag = { from: 'hand' | 'row'; i: number; k: number; x0: number; y0: number; id: number; el: HTMLElement; ghost: HTMLElement | null };
  let drag: Drag | null = null;
  /** 列の上で離したら、何枚目に入るか（列の外なら -1） */
  const dropIndex = (x: number, y: number, base: number[]): number => {
    const box = progEl.getBoundingClientRect();
    const m = 28;
    if (x < box.left - m || x > box.right + m || y < box.top - m * 1.6 || y > box.bottom + m) return -1;
    const cards = [...progEl.querySelectorAll<HTMLElement>('.slot')];
    let at = 0;
    for (let k = 0; k < base.length; k++) {
      const r = cards[k]?.getBoundingClientRect();
      if (r && x > r.left + r.width / 2) at = k + 1;
    }
    return at;
  };
  const onDown = (ev: PointerEvent): void => {
    if (busy || !overlay.hidden || drag || ev.button > 0) return;
    const el = ev.target as HTMLElement;
    const hc = el.closest<HTMLElement>('.hcard');
    const sl = el.closest<HTMLElement>('.slot.card');
    if (hc && !hc.hasAttribute('disabled')) drag = { from: 'hand', i: Number(hc.dataset.i), k: -1, x0: ev.clientX, y0: ev.clientY, id: ev.pointerId, el: hc, ghost: null };
    else if (sl) {
      const k = Number(sl.dataset.k);
      drag = { from: 'row', i: row[k]!, k, x0: ev.clientX, y0: ev.clientY, id: ev.pointerId, el: sl, ghost: null };
    } else return;
    ev.preventDefault();
  };
  const onMove = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x0;
    const dy = ev.clientY - drag.y0;
    if (!drag.ghost) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      // ドラッグ開始: 指についてくるカードを作る
      const face = drag.el.querySelector('.card-face')!;
      const r = drag.el.getBoundingClientRect();
      const g = document.createElement('div');
      g.className = 'drag-ghost';
      g.style.width = `${r.width}px`;
      g.style.height = `${r.height}px`;
      g.style.setProperty('--card', `${r.width}px`);
      g.innerHTML = cardHtml(drag.from === 'row' ? shown(drag.i) : hand()[drag.i]!);
      void face;
      document.body.appendChild(g);
      drag.ghost = g;
      fresh.delete(drag.i);
      sfx.step();
    }
    const g = drag.ghost;
    const r = drag.el.getBoundingClientRect();
    g.style.transform = `translate(${ev.clientX - r.width / 2}px, ${ev.clientY - r.height * 0.7}px)`;
    const base = drag.from === 'row' ? row.filter((_, k) => k !== drag!.k) : row;
    const at = dropIndex(ev.clientX, ev.clientY, base);
    const was = preview ? `${preview.at}` : 'x';
    if (at < 0) {
      // 列の外: 列から持ち出したカードは外す見た目
      preview = drag.from === 'row' ? { row: base, at: -1 } : null;
    } else {
      const nr = [...base];
      nr.splice(at, 0, drag.i);
      preview = { row: nr, at };
    }
    if (was !== (preview ? `${preview.at}` : 'x') || at < 0) {
      drawDeck();
      // 持ち上げ中の手札は薄く見せる
      handEl.querySelector<HTMLElement>(`.hcard[data-i="${drag.i}"]`)?.classList.add('lifting');
    }
  };
  const endDrag = (ev: PointerEvent, cancel = false): void => {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.ghost) {
      preview = null;
      if (cancel) return;
      // 指を動かさずに離した = タップ
      if (d.from === 'row') {
        const nx = nextForm(shown(d.i));
        if (nx) {
          saveEdit();
          form.set(d.i, nx);
          sfx.step();
          drawDeck();
          drawStatus();
        } else wiggle(d.el);
      } else {
        wiggle(d.el);
        toast('カードは上の列までドラッグして置きます');
      }
      return;
    }
    d.ghost.remove();
    const base = d.from === 'row' ? row.filter((_, k) => k !== d.k) : row;
    const at = cancel ? -1 : dropIndex(ev.clientX, ev.clientY, base);
    preview = null;
    if (at >= 0) {
      const nr = [...base];
      nr.splice(at, 0, d.i);
      if (nr.join() !== row.join()) saveEdit();
      row = nr;
      if (d.from === 'hand') {
        const c = hand()[d.i]!;
        if (c === 'LP' || c === 'CK') form.set(d.i, placedForm(c));
      }
      sfx.step();
    } else if (d.from === 'row' && !cancel) {
      saveEdit();
      row = base;
      form.delete(d.i);
      sfx.back();
    }
    drawDeck();
    drawStatus();
  };
  const wiggle = (el: HTMLElement): void => {
    el.classList.remove('wiggle');
    void el.offsetWidth;
    el.classList.add('wiggle');
  };
  const onUp = (ev: PointerEvent): void => endDrag(ev);
  const onCancel = (ev: PointerEvent): void => endDrag(ev, true);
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
    if (!overlay.hidden) return;
    if (el.closest('.go-btn')) return busy ? cancelRun('止めました（体力は減りません）') : execute();
    if (busy) return;
    if (el.closest('.undo-btn')) return undo();
    if (el.closest('.retry-btn')) return reset();
    if (el.closest('.hint-btn')) return hint();
  };
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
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
    root.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    drag?.ghost?.remove();
  };
}
