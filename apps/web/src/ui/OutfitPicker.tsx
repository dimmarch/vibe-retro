import {
  BOTTOM_KINDS,
  PALETTE,
  TOP_KINDS,
  randomOutfit,
  type BottomKind,
  type ColorId,
  type Outfit,
  type TopKind,
} from '@campfire/shared';
import { Button } from './Button';

const KIND_LABELS: Record<TopKind | BottomKind, string> = {
  tshirt: 'Футболка',
  hoodie: 'Худи',
  sweater: 'Свитер',
  jacket: 'Куртка',
  vest: 'Жилетка',
  jeans: 'Джинсы',
  shorts: 'Шорты',
  pants: 'Штаны',
};

const COLOR_LABELS: Record<ColorId, string> = {
  red: 'красный',
  orange: 'оранжевый',
  yellow: 'жёлтый',
  green: 'зелёный',
  teal: 'бирюзовый',
  blue: 'синий',
  purple: 'фиолетовый',
  pink: 'розовый',
  brown: 'коричневый',
  gray: 'серый',
};

function cycle<T>(items: readonly T[], current: T, step: 1 | -1): T {
  const i = items.indexOf(current);
  return items[(i + step + items.length) % items.length]!;
}

type PartProps<K extends TopKind | BottomKind> = {
  title: string;
  colorTitle: string;
  kinds: readonly K[];
  kind: K;
  color: ColorId;
  onKind(k: K): void;
  onColor(c: ColorId): void;
};

function Part<K extends TopKind | BottomKind>({ title, colorTitle, kinds, kind, color, onKind, onColor }: PartProps<K>) {
  return (
    <div className="stack outfit-part">
      <div className="kind-switch">
        <span className="field-label">{title}</span>
        <Button aria-label={`${title}: предыдущий`} onClick={() => onKind(cycle(kinds, kind, -1))}>
          ◀
        </Button>
        <span className="kind-name">{KIND_LABELS[kind]}</span>
        <Button aria-label={`${title}: следующий`} onClick={() => onKind(cycle(kinds, kind, 1))}>
          ▶
        </Button>
      </div>
      <div className="palette">
        {PALETTE.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`swatch${c.id === color ? ' active' : ''}`}
            style={{ background: c.hex }}
            aria-label={`${colorTitle}: ${COLOR_LABELS[c.id]}`}
            aria-pressed={c.id === color}
            onClick={() => onColor(c.id)}
          />
        ))}
      </div>
    </div>
  );
}

type Props = { outfit: Outfit; onChange(o: Outfit): void };

export function OutfitPicker({ outfit, onChange }: Props) {
  return (
    <div className="stack">
      <Part
        title="Верх"
        colorTitle="Цвет верха"
        kinds={TOP_KINDS}
        kind={outfit.top}
        color={outfit.topColor}
        onKind={(top) => onChange({ ...outfit, top })}
        onColor={(topColor) => onChange({ ...outfit, topColor })}
      />
      <Part
        title="Низ"
        colorTitle="Цвет низа"
        kinds={BOTTOM_KINDS}
        kind={outfit.bottom}
        color={outfit.bottomColor}
        onKind={(bottom) => onChange({ ...outfit, bottom })}
        onColor={(bottomColor) => onChange({ ...outfit, bottomColor })}
      />
      <Button onClick={() => onChange(randomOutfit())}>Случайно</Button>
    </div>
  );
}
