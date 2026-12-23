type Child = Node | string | null | undefined | false;

/** Builds an element: tag, then attributes or properties, then children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'class') {
      element.className = String(value);
    } else if (key in element) {
      (element as unknown as Record<string, unknown>)[key] = value;
    } else {
      element.setAttribute(key, String(value));
    }
  }
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}

export const CHEVRON_LEFT = 'M10 3.5 5.5 8l4.5 4.5';
export const CHEVRON_DOWN = 'M3.5 6 8 10.5 12.5 6';

/** A small line icon drawn from one path on a 16 by 16 grid. It takes the color of the text beside it. */
export function icon(path: string): SVGElement {
  const space = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(space, 'svg');
  const line = document.createElementNS(space, 'path');
  const looks = { class: 'icon', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
  for (const [name, value] of Object.entries(looks)) svg.setAttribute(name, value);
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}

const SURE_MS = 4000;

/** A button for something that cannot be undone: the first click asks, the second one does it. */
export function carefulButton(text: string, sureText: string, action: () => void, extraClass = ''): HTMLButtonElement {
  let timer = 0;
  const button = el('button', { class: `quiet danger ${extraClass}` }, text);
  const settle = () => {
    window.clearTimeout(timer);
    button.textContent = text;
    button.classList.remove('sure');
  };
  button.addEventListener('click', () => {
    if (button.classList.contains('sure')) {
      settle();
      action();
      return;
    }
    button.textContent = sureText;
    button.classList.add('sure');
    timer = window.setTimeout(settle, SURE_MS);
  });
  return button;
}

/** Sizes a canvas for sharp drawing and returns its size in CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement): { width: number; height: number; pen: CanvasRenderingContext2D } {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const pen = canvas.getContext('2d')!;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height, pen };
}
