import { heroHtml, loadArt } from '../art.ts';
import { iconGear, iconHelp } from '../icons.ts';
import { TRIAL_LEVELS } from '../../levels.ts';
import { openStageSheet } from '../shared/stage-list.ts';
import { openDevSheet, openHelpSheet, openSettingsSheet, openTrialSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero">${heroHtml()}</div>
          <h1 class="home-title">にゃんこロジック</h1>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? '続きから' : '始める'}</button>
            <button class="home-btn select-btn" type="button">ステージを選ぶ</button>
            <button class="home-btn trial-btn" type="button">おためし（回転カード）</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
  };
  draw();
  let alive = true;
  loadArt(() => alive && draw());
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.trial-btn'))
      // おためし: 先に新しいカードの説明、そのあと 3 面の一覧
      openTrialSheet(() =>
        openStageSheet({
          title: 'おためし',
          items: TRIAL_LEVELS.map((l, i) => ({ id: l.id, no: i + 1, open: true, cleared: store.isCleared(l.id) })),
          onPick: (id) => deps.go({ screen: 'play', levelId: id }),
        }),
      );
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => {
    alive = false;
    root.removeEventListener('click', onClick);
  };
}
