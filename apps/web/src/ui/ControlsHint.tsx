import { cursorVisible, useUi } from '../state/ui';
import { interactionLabel } from '../scene/interaction';

const HINTS: [key: string, action: string][] = [
  ['Мышь', 'обзор'],
  ['WASD', 'идти'],
  ['F', 'действие'],
  ['1–4', 'инвентарь'],
  ['Space', 'встать'],
  ['Shift / Esc', 'курсор'],
  ['H', 'скрыть подсказки'],
];

/** Crosshair with the F-action prompt, the "click to look around" fallback and the controls panel. */
export function ControlsHint({ lockFailed = false }: { lockFailed?: boolean }) {
  const hidden = useUi((s) => s.hintsHidden);
  const showCursor = useUi(cursorVisible);
  const aim = useUi((s) => s.aim);

  return (
    <>
      {!showCursor && (
        <div className="crosshair" aria-hidden="true">
          <span className="crosshair-dot" />
          {aim && <span className="aim-label">{interactionLabel(aim)}</span>}
        </div>
      )}
      {lockFailed && <div className="lock-hint">Кликни по сцене, чтобы вернуть обзор</div>}
      <div className="controls-hint" aria-label="Подсказки по управлению">
        {hidden ? (
          <span className="controls-hint-line">
            <kbd>H</kbd> — подсказки
          </span>
        ) : (
          <ul>
            {HINTS.map(([key, action]) => (
              <li key={key}>
                <kbd>{key}</kbd> — {action}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
