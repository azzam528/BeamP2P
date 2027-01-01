import type { SessionState } from '../../session/types.ts';
import { el } from '../dom.ts';
import {
  createCrtComputerSprite,
  createLandscapeHorizonSvg,
  createPixelCloud,
  createPixelFlower,
  createPixelMoon,
  createPixelPacket,
  createPixelPine,
  createPixelStar,
  type ComputerMood,
} from '../pixelArt/sprites.ts';
import { svgEl } from '../pixelArt/sprite.ts';

export interface LandscapeController {
  readonly element: HTMLElement;
  readonly update: (state: SessionState) => void;
}

const STAR_POSITIONS: ReadonlyArray<readonly [number, number, boolean]> = [
  [8, 12, true], [14, 28, false], [22, 8, false], [29, 22, true],
  [37, 14, false], [44, 6, false], [56, 18, false], [63, 9, true],
  [71, 24, false], [78, 13, false], [85, 31, true], [92, 16, false],
  [18, 42, false], [68, 38, false], [33, 34, false], [82, 46, false],
];

const SPARKLE_POSITIONS: ReadonlyArray<readonly [number, number, string]> = [
  [44, 15, '0s'], [51, 11, '0.6s'], [48, 7, '1.2s'],
  [54, 5, '0.3s'], [42, 4, '1.6s'], [58, 9, '0.9s'],
];

const FLOWER_POSITIONS: ReadonlyArray<
  readonly ['left' | 'right', number, number, 'yellow' | 'pink' | 'cream', string]
> = [
  ['left', 3, 4, 'yellow', '0s'],
  ['left', 8, 7, 'cream', '0.5s'],
  ['left', 14, 3, 'yellow', '1.1s'],
  ['left', 18, 10, 'pink', '0.3s'],
  ['left', 22, 5, 'yellow', '0.8s'],
  ['right', 3, 5, 'yellow', '0.4s'],
  ['right', 9, 8, 'pink', '0.9s'],
  ['right', 13, 3, 'cream', '0.2s'],
  ['right', 18, 9, 'yellow', '1.2s'],
  ['right', 23, 4, 'yellow', '0.6s'],
];

const FIREFLY_POSITIONS: ReadonlyArray<readonly [number, number, string]> = [
  [10, 62, '0s'], [18, 74, '1.4s'], [26, 66, '2.3s'],
  [74, 68, '0.7s'], [82, 76, '1.9s'], [90, 64, '2.8s'],
  [46, 84, '1.1s'], [58, 79, '2.1s'],
];

export function resolveSceneMood(state: SessionState): ComputerMood {
  return state.phase;
}

/**
 * Membangun latar lanskap pixel-art 16-bit full-viewport sekali saja.
 * Pembaruan progres transfer (~500 ms) hanya mengubah atribut data/ekspresi
 * tanpa pernah membangun ulang seluruh pohon DOM lanskap.
 */
export function createLandscape(): LandscapeController {
  let currentMood: ComputerMood | null = null;

  // Sky layer
  const starsLayer = el(
    'div',
    { className: 'scene-stars' },
    ...STAR_POSITIONS.map(([left, top, isLg], idx) => {
      const star = el('span', {
        className: isLg ? 'scene-star scene-star-lg scene-anim' : 'scene-star scene-anim',
      });
      star.style.left = `${left}%`;
      star.style.top = `${top}%`;
      star.style.animationDelay = `${(idx * 0.37) % 2.4}s`;
      return star;
    }),
  );

  const cloud1 = el('div', { className: 'scene-cloud scene-cloud-1 scene-anim' }, createPixelCloud('large'));
  const cloud2 = el('div', { className: 'scene-cloud scene-cloud-2 scene-anim' }, createPixelCloud('med'));
  const cloud3 = el('div', { className: 'scene-cloud scene-cloud-3 scene-anim' }, createPixelCloud('small'));
  const cloud4 = el('div', { className: 'scene-cloud scene-cloud-4 scene-anim' }, createPixelCloud('small'));

  const skyLayer = el(
    'div',
    { className: 'scene-sky' },
    starsLayer,
    el('div', { className: 'scene-sun' }),
    el('div', { className: 'scene-moon' }, createPixelMoon()),
    cloud1,
    cloud2,
    cloud3,
    cloud4,
  );

  // Horizon layer (mountains + pine ridge + meadow + winding river)
  const horizonLayer = el('div', { className: 'scene-horizon' }, createLandscapeHorizonSvg());

  // Framing pine trees
  const pines = [
    el('div', { className: 'scene-pine scene-pine-left-sm' }, createPixelPine()),
    el('div', { className: 'scene-pine scene-pine-right-sm' }, createPixelPine()),
    el('div', { className: 'scene-pine scene-pine-left' }, createPixelPine()),
    el('div', { className: 'scene-pine scene-pine-right' }, createPixelPine()),
  ];

  // River sparkles
  const sparkles = SPARKLE_POSITIONS.map(([left, bottom, delay]) => {
    const sp = el('span', { className: 'scene-sparkle scene-anim' });
    sp.style.left = `${left}%`;
    sp.style.bottom = `${bottom}%`;
    sp.style.animationDelay = delay;
    return sp;
  });

  // Pixel flowers
  const flowers = FLOWER_POSITIONS.map(([side, offset, bottom, color, delay]) => {
    const fl = el('div', { className: 'scene-flower scene-anim' }, createPixelFlower(color));
    fl.style[side] = `${offset}%`;
    fl.style.bottom = `${bottom}%`;
    fl.style.animationDelay = delay;
    return fl;
  });

  // Night mode fireflies
  const fireflies = el(
    'div',
    { className: 'scene-fireflies' },
    ...FIREFLY_POSITIONS.map(([left, top, delay]) => {
      const f = el('span', { className: 'scene-firefly scene-anim' });
      f.style.left = `${left}%`;
      f.style.top = `${top - 40}%`;
      f.style.animationDelay = delay;
      return f;
    }),
  );

  // Connection arc between sender (left) & receiver (right) CRT computers
  const arcSvg = svgEl(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      class: 'scene-arc-svg',
      viewBox: '0 0 1000 180',
      preserveAspectRatio: 'none',
    },
    svgEl('path', {
      class: 'scene-arc-path scene-anim',
      d: 'M 40 165 Q 500 20 960 165',
    }),
  );

  const arcLayer = el(
    'div',
    { className: 'scene-arc-layer' },
    arcSvg,
    el('div', { className: 'scene-arc-star scene-arc-star-left scene-anim' }, createPixelStar()),
    el('div', { className: 'scene-arc-star scene-arc-star-right scene-anim' }, createPixelStar()),
    el('div', { className: 'scene-packet scene-anim' }, createPixelPacket()),
  );

  // Left (Sender) & Right (Receiver) CRT Computers
  const leftComputer = el('div', { className: 'scene-computer scene-computer-left' });
  const rightComputer = el('div', { className: 'scene-computer scene-computer-right' });

  const root = el(
    'div',
    {
      className: 'pixel-scene',
      attrs: {
        'aria-hidden': 'true',
        'data-scene-mood': 'idle',
        'data-scene-role': 'sender',
      },
    },
    skyLayer,
    horizonLayer,
    ...pines,
    ...sparkles,
    ...flowers,
    fireflies,
    arcLayer,
    leftComputer,
    rightComputer,
  );

  const update = (state: SessionState): void => {
    const mood = resolveSceneMood(state);
    const reconnecting = Boolean(state.transfer?.reconnecting);

    root.setAttribute('data-scene-role', state.role);
    root.setAttribute('data-scene-reconnecting', reconnecting ? 'true' : 'false');

    if (currentMood === mood) return;
    currentMood = mood;
    root.setAttribute('data-scene-mood', mood);

    leftComputer.replaceChildren(
      createCrtComputerSprite(mood, { facing: 'right' }),
    );
    rightComputer.replaceChildren(
      createCrtComputerSprite(mood, { facing: 'left' }),
    );
  };

  return { element: root, update };
}
