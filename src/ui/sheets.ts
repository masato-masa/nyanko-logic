// 遊びかた・設定・開発者メニュー。素の DOM で、開くときに作って body に足し、閉じるときに外す。
import { CARD_NAME, type Card } from '../engine.ts';
import { cardHtml } from './art.ts';
import { isOn, setOn } from './sfx.ts';
import type { Progress } from './storage.ts';

function openSheet(body: string, wire?: (root: HTMLElement, close: () => void) => void): void {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="sheet">${body}</div>`;
  document.body.appendChild(overlay);
  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    if (t === overlay || t.closest('.sheet-close')) close();
  });
  wire?.(overlay, close);
}

export function openHelpSheet(): void {
  const row = (c: Card, how: string): string => `<li class="help-row"><span class="help-pic">${cardHtml(c)}</span><span><b>${CARD_NAME[c]}</b>　${how}</span></li>`;
  openSheet(
    `<h2 class="sheet-title">遊び方</h2>
     <ul class="help-list">
       <li>手札のカードをタップして横に並べ、「じっこう」。猫が左から順に動きます。</li>
       <li>カードはなくなりません。止まった所から、何回かに分けて進みます。</li>
       <li>じっこうするたびに、おなかが 1 へります。おなかがあるうちに、おうちにぴったり止まればクリア。</li>
     </ul>
     <ul class="help-list help-cards">
       ${row('F', '前に 1 マス。岩・盤の外・上りの段差には進めず、その場にとどまる。')}
       ${row('R', 'その場で右を向く。')}
       ${row('L', 'その場で左を向く。')}
       ${row('X2', 'それより前のカードを、ぜんぶでもう 1 回（×3 なら 3 回ぶん）。')}
       ${row('J', '前に 1 マス。1 段上の段差にも上れる。')}
     </ul>
     <p class="help-extra">盤のカードは通ると拾えて、次のじっこうから使えます。魚を通るとおなかが 1 回復。</p>
     <button class="sheet-btn sheet-close" type="button">閉じる</button>`,
  );
}

export function openSettingsSheet(): void {
  openSheet(
    `<h2 class="sheet-title">設定</h2>
     <div class="sheet-row static">
       <span>効果音</span>
       <button class="switch mute-toggle" type="button" role="switch" aria-checked="${isOn()}" aria-label="効果音の入切"></button>
     </div>
     <button class="sheet-btn sheet-close" type="button">閉じる</button>`,
    (root) => {
      const t = root.querySelector<HTMLButtonElement>('.mute-toggle')!;
      t.addEventListener('click', () => {
        const next = !isOn();
        setOn(next);
        t.setAttribute('aria-checked', String(next));
      });
    },
  );
}

export function openDevSheet(store: Progress, refresh: () => void): void {
  openSheet(
    `<h2 class="sheet-title">テストツール</h2>
     <p class="dev-note">本番では使わない、動作確認用のボタンです。</p>
     <button class="sheet-row unlock-all" type="button">全ステージ開放</button>
     <button class="sheet-row danger clear-all" type="button">記録を全部消す</button>
     <p class="dev-status"></p>
     <button class="sheet-link sheet-close" type="button">閉じる</button>`,
    (root) => {
      const status = root.querySelector<HTMLElement>('.dev-status')!;
      root.querySelector('.unlock-all')!.addEventListener('click', () => {
        store.unlockAll();
        status.textContent = '全ステージを開放しました。';
        refresh();
      });
      root.querySelector('.clear-all')!.addEventListener('click', () => {
        if (!window.confirm('記録を全部消しますか？')) return;
        store.clear();
        status.textContent = '記録を消しました。';
        refresh();
      });
    },
  );
}
