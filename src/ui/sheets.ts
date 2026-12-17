// 遊びかた・設定・開発者メニュー。素の DOM で、開くときに作って body に足し、閉じるときに外す。
import { CARD_NAME, type Card } from '../engine.ts';
import { cardHtml } from './art.ts';
import { isBgmOn, isOn, setBgmOn, setOn } from './sfx.ts';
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

/** trial = おためしの面（向きを変えるカードは回転 1 種類） */
export function openHelpSheet(trial = false): void {
  const row = (c: Card, how: string): string => `<li class="help-row"><span class="help-pic">${cardHtml(c)}</span><span><b>${CARD_NAME[c].replace(/×\d/, '').replace(/ 次の?\d枚$/, '').replace('もし岩なら', 'もし岩なら（if）')}</b>　${how}</span></li>`;
  openSheet(
    `<h2 class="sheet-title">遊び方</h2>
     <div class="help-list help-body">
     <ul class="help-steps">
       <li>手札のカードを上の列までドラッグして並べ、「実行」を押すと、猫が左から順に動きます。並べたカードはドラッグで並べ替えられ、列の外へ出すと外れます。</li>
       <li>使ったカードは無くなりません。実行が終わるとカードは手札に戻り、止まった場所から、何回かに分けて進みます。</li>
       <li>戻すボタンは、置いたカードを全部手札に戻します。全部手札にあるときに押すと、1 つ前の実行の前に戻ります。</li>
       <li>実行する度に体力が 1 減ります。体力が残っている内に、お家にぴったり止まればクリアです。動いている間は「止める」で止められます（体力は減りません）。</li>
     </ul>
     <ul class="help-cards">
       ${row('F', '向いている方へ 1 マス進む。段差は下りられるが上れない。岩・盤の外・上りの段差には進めず、その場に留まる。')}
       ${
         trial
           ? row('RT', 'その場で向きを変える。カードを押すと 右 → 後ろ → 左 と向きが変わる。')
           : `${row('MR', '向きは変えずに、右手の方へ 1 マス進む。')}
       ${row('ML', '向きは変えずに、左手の方へ 1 マス進む。')}
       ${row('MB', '向きは変えずに、背中の方へ 1 マス進む。')}
       ${row('R', 'その場で右を向く。')}
       ${row('L', 'その場で左を向く。')}
       ${row('U', 'その場で後ろを向く。')}`
       }
       ${row('J', '目の前が 1 段だけ高いときだけ、その段に登る。それ以外のときは動かない。')}
       ${row('LP', 'それより前に並べたカード全部を、選んだ回数くり返す。カードを押すと（手札でも、置いた後でも）×2 → ×3 → ∞ と回数が変わる。∞ はお家に着くまでずっと繰り返す（着かないときは「止める」で止める）。')}
       ${row('CK', '目の前が障害物（岩・上れない段差・盤の端）のときだけ、後ろのカードを決めた枚数ぶん実行する。そうでなければその枚数ぶん飛ばす。カードを押すと（手札でも、置いた後でも）1 → 2 → 3 枚と変わり、対象のカードは赤く光る。')}
     </ul>
     <p class="help-extra">盤の上のカードは、通ると拾えて次の実行から使えます（猫は止まった場所から次の実行を始めます）。色の枠が付いた同じ色のカードは 2 択で、どちらか 1 つしか取れません（取ると、もう片方は消えます）。緑の濃いマスは 1 段高い段差です。下りられますが、上るにはジャンプします。</p>
     </div>
     <button class="sheet-btn sheet-close" type="button">閉じる</button>`,
  );
}

/** おためしの説明。読んだら next（3 面の一覧）を開く */
export function openTrialSheet(next: () => void): void {
  openSheet(
    `<h2 class="sheet-title">おためし（回転カード）</h2>
     <div class="help-list help-body">
     <ul class="help-steps">
       <li>向きを変えるカードを「回転」1 種類にした、ためしの 3 面です。本編の 50 面とは別です。</li>
       <li>進むカードは前に進むだけ。横・後ろへ進むカードはありません。</li>
     </ul>
     <ul class="help-cards">
       <li class="help-row"><span class="help-pic">${cardHtml('RT')}</span><span><b>回転</b>　その場で向きを変える。カードを押すと 右 → 後ろ → 左 と向きが変わる（手札でも、置いた後でも）。</span></li>
     </ul>
     </div>
     <button class="sheet-btn trial-go" type="button">3 面を選ぶ</button>
     <button class="sheet-btn quiet sheet-close" type="button">閉じる</button>`,
    (root, close) => {
      root.querySelector('.trial-go')!.addEventListener('click', () => {
        close();
        next();
      });
    },
  );
}

export function openSettingsSheet(): void {
  openSheet(
    `<h2 class="sheet-title">設定</h2>
     <div class="sheet-row static">
       <span>効果音</span>
       <button class="switch sfx-toggle" type="button" role="switch" aria-checked="${isOn()}" aria-label="効果音の入切"></button>
     </div>
     <div class="sheet-row static">
       <span>BGM</span>
       <button class="switch bgm-toggle" type="button" role="switch" aria-checked="${isBgmOn()}" aria-label="BGM の入切"></button>
     </div>
     <button class="sheet-btn sheet-close" type="button">閉じる</button>`,
    (root) => {
      const t = root.querySelector<HTMLButtonElement>('.sfx-toggle')!;
      t.addEventListener('click', () => {
        const next = !isOn();
        setOn(next);
        t.setAttribute('aria-checked', String(next));
      });
      const b = root.querySelector<HTMLButtonElement>('.bgm-toggle')!;
      b.addEventListener('click', () => {
        const next = !isBgmOn();
        setBgmOn(next);
        b.setAttribute('aria-checked', String(next));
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
