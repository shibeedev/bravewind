type Child = Node | string | null | false | undefined;
type Props = Record<string, string | boolean | ((e: Event) => void) | undefined>;

/** Makes an element. Functions become listeners, everything else an attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') e.addEventListener(name.replace(/^on/, ''), value);
    else if (value !== undefined && value !== false) e.setAttribute(name, value === true ? '' : value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';
/** A drawing in the colour of the text around it. */
export function shape(size: string, path: string, kind = '') {
  const [svg, line] = [document.createElementNS(SVG, 'svg'), document.createElementNS(SVG, 'path')];
  svg.setAttribute('viewBox', `0 0 ${size}`);
  svg.setAttribute('class', kind);
  svg.setAttribute('aria-hidden', 'true');
  line.setAttribute('d', path);
  line.setAttribute('fill', 'currentColor');
  svg.append(line);
  return svg;
}

/** Changes text only when it differs, so the page is not laid out again for nothing. */
export function say(e: HTMLElement, text: string) {
  if (e.textContent !== text) e.textContent = text;
}
export function css(e: HTMLElement | SVGElement, name: string, value: string) {
  if (e.style.getPropertyValue(name) !== value) e.style.setProperty(name, value);
}
