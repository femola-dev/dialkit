// The element inspector: pick any element on the page and tune it with DialKit's own controls.
//
// Picking draws an outline over whatever is under the pointer (its tag, classes and size beside it); a click selects it,
// ArrowUp / ArrowDown walk to the parent and back. Picking stays on after a selection, so clicking another element
// switches to it (the previous one is deselected and put back as it was); the button stops picking and leaves the selected
// element's panel open, and Escape deselects the element too, back to the default. The selected element becomes an ordinary DialKit panel,
// built from its computed styles: size, spacing, shape, type and colour, each as the control that suits it (sliders,
// a select for weight, colour pickers). Moving a dial styles the element live, inline and only for the properties that
// changed; closing the panel puts the element back exactly as it was. Copy parameters hands over the changed CSS with
// enough context (selector, React component, text) for a person or an agent to find the element in the codebase.
//
// Framework-neutral: it talks to the DOM and DialStore only, so every binding can offer it.
import { DialStore } from '../store/DialStore';
import type { DialConfig, DialValue } from '../store/DialStore';

type Unit = 'px' | 'unitless' | 'color' | 'keyword';
type Prop = { css: string; unit: Unit };
type Session = {
  el: HTMLElement;
  panelId: string;
  props: Map<string, Prop>;           // dial path → the CSS property it drives
  initial: Record<string, DialValue>; // dial path → the value it opened with
  saved: Map<string, { value: string; priority: string }>; // the element's own inline styles, to restore
  hadStyle: boolean;                  // whether it had a style attribute at all
  info: ElementInfo;
  stop: () => void;
};
export type ElementInfo = { label: string; selector: string; component: string | null; text: string };

const LAYER = 'dialkit-inspect-layer';
const OWN = '.dialkit-root, .dialkit-inspect-layer, .dialkit-dropdown, [data-dialkit-portal]';
const PANEL_PREFIX = 'dialkit-inspect-';
let nextId = 0;

/** Whether a registered panel is an inspector panel (one per selected element), as opposed to a panel the app registered. */
export const isInspectPanel = (id: string) => id.startsWith(PANEL_PREFIX);

// ── Describing an element ──

const cssEscape = (s: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&'));

function segment(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id) return `${tag}#${cssEscape(el.id)}`;
  const classes = [...el.classList].filter((c) => !c.startsWith('dialkit-')).slice(0, 2);
  if (classes.length) return `${tag}.${classes.map(cssEscape).join('.')}`;
  const parent = el.parentElement;
  if (!parent) return tag;
  const same = [...parent.children].filter((c) => c.tagName === el.tagName);
  return same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(el) + 1})` : tag;
}

// Components that only wrap what they're given (Motion's motion.* elements and its presence helpers, React's forwardRef
// and memo shells), never where the element's own code lives.
const WRAPPER = /^(Motion(DOM)?Component|PresenceChild|PopChild|AnimatePresence|LayoutGroup|MotionConfig|LazyMotion|ForwardRef|Memo|Anonymous)$/;

type Fiber = { type?: unknown; name?: string; return?: Fiber | null; _debugOwner?: Fiber | null };
function componentName(f: Fiber): string | null {
  // A server component's owner record carries just its name.
  if (typeof f.name === 'string' && !f.type) return f.name;
  const t = f.type as { displayName?: string; name?: string; render?: { name?: string }; type?: { name?: string } } | string | undefined;
  if (!t || typeof t === 'string') return null;
  return t.displayName || t.name || t.render?.name || t.type?.name || null;
}
const useful = (name: string | null): name is string => !!name && /^[A-Z]/.test(name) && !WRAPPER.test(name);

/** The React component whose code renders the element. React's development build records on every element the component
 * whose render created it (_debugOwner); following that past wrappers (a motion.header's MotionDOMComponent) reaches the
 * component you'd open to change it. Without that record (production builds), the nearest named ancestor stands in. */
function reactComponent(el: Element): string | null {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  const fiber = key ? ((el as unknown as Record<string, Fiber>)[key] ?? null) : null;
  if (!fiber) return null;
  for (let owner = fiber._debugOwner ?? null, hops = 0; owner && hops < 25; owner = owner._debugOwner ?? null, hops++) {
    const name = componentName(owner);
    if (useful(name)) return name;
  }
  for (let f: Fiber | null = fiber; f; f = f.return ?? null) {
    const name = componentName(f);
    if (useful(name)) return name;
  }
  return null;
}

export function describeElement(el: HTMLElement): ElementInfo {
  const path: string[] = [];
  for (let n: Element | null = el; n && n !== document.body && path.length < 4; n = n.parentElement) {
    path.unshift(segment(n));
    if (n.id) break;   // an id is unique: the path can start there
  }
  const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ');
  return { label: segment(el), selector: path.join(' > '), component: reactComponent(el), text: text.length > 60 ? `${text.slice(0, 57)}…` : text };
}

// ── Building the dials ──

const px = (v: string) => (Number.isFinite(parseFloat(v)) ? Math.round(parseFloat(v) * 100) / 100 : 0);
const slider = (v: number, min: number, max: number, step: number): [number, number, number, number] =>
  [Math.min(max, Math.max(min, v)), min, max, step];
const WEIGHTS = ['100', '200', '300', '400', '500', '600', '700', '800', '900'];

function hasOwnText(el: HTMLElement) {
  return [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) ||
    ['INPUT', 'TEXTAREA', 'BUTTON', 'A', 'LABEL'].includes(el.tagName);
}

/** A DialKit config for the element's styles, and which CSS property each dial drives. */
export function buildInspectConfig(el: HTMLElement): { config: DialConfig; props: Map<string, Prop> } {
  const cs = getComputedStyle(el);
  const props = new Map<string, Prop>();
  const config: DialConfig = {};
  const add = (folder: DialConfig, path: string, key: string, css: string, unit: Unit, value: DialConfig[string]) => {
    folder[key] = value;
    props.set(path, { css, unit });
  };

  const size: DialConfig = {};
  if (cs.display !== 'inline') {
    const w = px(cs.width), h = px(cs.height);
    add(size, 'size.width', 'width', 'width', 'px', slider(w, 0, Math.max(Math.ceil(w * 2), 200), 1));
    add(size, 'size.height', 'height', 'height', 'px', slider(h, 0, Math.max(Math.ceil(h * 2), 200), 1));
    config.size = size;
  }

  const spacing: DialConfig = {};
  const sides = ['top', 'right', 'bottom', 'left'] as const;
  const padding: DialConfig = { _collapsed: true };
  for (const s of sides) {
    const v = px(cs.getPropertyValue(`padding-${s}`));
    add(padding, `spacing.padding.${s}`, s, `padding-${s}`, 'px', slider(v, 0, Math.max(Math.ceil(v * 2), 64), 1));
  }
  const margin: DialConfig = { _collapsed: true };
  for (const s of sides) {
    const v = px(cs.getPropertyValue(`margin-${s}`)), r = Math.max(Math.ceil(Math.abs(v) * 2), 64);
    add(margin, `spacing.margin.${s}`, s, `margin-${s}`, 'px', slider(v, -r, r, 1));
  }
  spacing.padding = padding;
  spacing.margin = margin;
  if (/flex|grid/.test(cs.display)) {
    const g = px(cs.columnGap !== 'normal' ? cs.columnGap : cs.rowGap);
    add(spacing, 'spacing.gap', 'gap', 'gap', 'px', slider(g, 0, Math.max(Math.ceil(g * 2), 64), 1));
  }
  config.spacing = spacing;

  const shape: DialConfig = {};
  const radius = px(cs.borderTopLeftRadius), border = px(cs.borderTopWidth);
  add(shape, 'shape.radius', 'radius', 'border-radius', 'px', slider(radius, 0, Math.max(Math.ceil(radius * 2), 48), 1));
  add(shape, 'shape.border', 'border', 'border-width', 'px', slider(border, 0, Math.max(Math.ceil(border * 2), 8), 0.5));
  add(shape, 'shape.opacity', 'opacity', 'opacity', 'unitless', slider(parseFloat(cs.opacity) || 0, 0, 1, 0.01));
  config.shape = shape;

  if (hasOwnText(el)) {
    const type: DialConfig = {};
    const fs = px(cs.fontSize);
    const lh = cs.lineHeight === 'normal' ? Math.round(fs * 1.2 * 10) / 10 : px(cs.lineHeight);
    const ls = cs.letterSpacing === 'normal' ? 0 : px(cs.letterSpacing);
    const weight = String(Math.round(parseFloat(cs.fontWeight) || 400));
    add(type, 'type.size', 'size', 'font-size', 'px', slider(fs, 6, Math.max(Math.ceil(fs * 2), 64), 0.5));
    add(type, 'type.weight', 'weight', 'font-weight', 'keyword',
      { type: 'select', options: WEIGHTS.includes(weight) ? WEIGHTS : [...WEIGHTS, weight].sort((a, b) => +a - +b), default: weight });
    add(type, 'type.lineHeight', 'lineHeight', 'line-height', 'px', slider(lh, 0, Math.max(Math.ceil(lh * 2), 80), 0.5));
    const lsRange = Math.max(5, Math.ceil(Math.abs(ls) * 3));
    add(type, 'type.letterSpacing', 'letterSpacing', 'letter-spacing', 'px', slider(ls, -lsRange, lsRange, 0.05));
    config.type = type;
  }

  const colour: DialConfig = {};
  if (hasOwnText(el)) add(colour, 'colour.text', 'text', 'color', 'color', { type: 'color', default: cs.color });
  add(colour, 'colour.fill', 'fill', 'background-color', 'color', { type: 'color', default: cs.backgroundColor });
  if (border > 0) add(colour, 'colour.border', 'border', 'border-color', 'color', { type: 'color', default: cs.borderTopColor });
  config.colour = colour;

  config.actions = { _collapsed: false, pick: { type: 'action', label: 'Pick another' }, reset: { type: 'action', label: 'Reset' }, close: { type: 'action', label: 'Close' } } as DialConfig;
  return { config, props };
}

// ── Applying and copying ──

const format = (v: DialValue, unit: Unit) => (unit === 'px' ? `${v}px` : String(v));
const same = (a: DialValue | undefined, b: DialValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

function apply(s: Session) {
  if (!s.el.isConnected) return;
  const values = DialStore.getValues(s.panelId);
  for (const [path, { css, unit }] of s.props) {
    const v = values[path];
    if (v === undefined || same(v, s.initial[path])) {
      // Back to where it started: the element's own inline style (if any) again.
      const own = s.saved.get(css);
      if (own?.value) s.el.style.setProperty(css, own.value, own.priority);
      else s.el.style.removeProperty(css);
    } else {
      s.el.style.setProperty(css, format(v, unit), 'important');
    }
  }
}

export function buildInspectCopy(info: ElementInfo, props: Map<string, Prop>, initial: Record<string, DialValue>, values: Record<string, DialValue>): string {
  const changes = [...props].filter(([path]) => values[path] !== undefined && !same(values[path], initial[path]));
  const where = [
    `- Element: \`${info.label}\``,
    `- Selector: \`${info.selector}\``,
    info.component ? `- React component: \`${info.component}\`` : '',
    info.text ? `- Text: "${info.text}"` : '',
  ].filter(Boolean).join('\n');
  if (!changes.length) return `No changes yet for this element (DialKit inspector):\n\n${where}`;
  const css = changes.map(([path, { css, unit }]) => `  ${css}: ${format(values[path], unit)}; /* was ${format(initial[path], unit)} */`).join('\n');
  return `Update the styles of this element, picked and tuned with DialKit's inspector:

${where}

\`\`\`css
${info.label} {
${css}
}
\`\`\`

Make these the element's styles in the codebase (its stylesheet or component, wherever these properties are set now), not inline styles. Keep everything else about the element as it is.`;
}

// ── The picker ──

type State = { picking: boolean; selected: ElementInfo | null };
const listeners = new Set<() => void>();
let state: State = { picking: false, selected: null };
let session: Session | null = null;
let stopPicking: (() => void) | null = null;
const setState = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
  syncEscape();
};

// Escape resets the inspector, whether an element is selected or picking is on: the element goes back as it was, picking
// stops, and the root is back to its default. It only listens while there is something to reset, and yields to any
// control (a dropdown, say) that has already handled the key.
const onEscape = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  e.preventDefault();
  closeInspector();
  cancelPicking();
};
function syncEscape() {
  if (typeof window === 'undefined') return;
  if (state.picking || session) window.addEventListener('keydown', onEscape);
  else window.removeEventListener('keydown', onEscape);
}

function layer() {
  let root = document.querySelector<HTMLElement>(`.${LAYER}`);
  if (!root) {
    root = document.createElement('div');
    root.className = LAYER;
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '<div class="dialkit-inspect-box" data-kind="hover"><span class="dialkit-inspect-tag"></span></div><div class="dialkit-inspect-box" data-kind="selected"></div>';
    document.body.appendChild(root);
  }
  return root;
}

// A ring always stays whole: it's held a couple of pixels inside the viewport, so an element that runs off the screen
// gets a ring around the part that's visible, never one with a side cut off. Its corners follow the element's own
// radius, unless it had to be held in, when they go square-ish.
const EDGE = 2;

function place(box: HTMLElement, el: Element | null, tag?: string) {
  if (!el) { box.style.display = 'none'; return; }
  const r = el.getBoundingClientRect();
  const left = Math.max(r.left, EDGE);
  const top = Math.max(r.top, EDGE);
  const right = Math.min(r.right, innerWidth - EDGE);
  const bottom = Math.min(r.bottom, innerHeight - EDGE);
  if (right - left < 1 || bottom - top < 1) { box.style.display = 'none'; return; }
  const held = left !== r.left || top !== r.top || right !== r.right || bottom !== r.bottom;
  Object.assign(box.style, {
    display: 'block', left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`,
    borderRadius: held ? '' : getComputedStyle(el).borderRadius,
  });
  const label = box.querySelector<HTMLElement>('.dialkit-inspect-tag');
  if (label && tag !== undefined) {
    label.textContent = `${tag}  ${Math.round(r.width)} × ${Math.round(r.height)}`;
    // Above the ring, or inside its top edge when there's no room above it.
    if (top < 28) label.dataset.below = ''; else delete label.dataset.below;
  }
}

/** Start picking: the next click on the page selects an element. */
export function startPicking() {
  if (typeof window === 'undefined' || state.picking) return;
  const root = layer();
  const hoverBox = root.querySelector<HTMLElement>('[data-kind="hover"]')!;
  let hovered: HTMLElement | null = null;
  const trail: HTMLElement[] = [];   // ArrowUp's path, so ArrowDown can come back
  const own = (t: EventTarget | null) => !(t instanceof Element) || !!t.closest(OWN);
  const show = (el: HTMLElement | null) => { hovered = el; place(hoverBox, el, el ? segment(el) : ''); };

  const move = (e: PointerEvent) => {
    if (own(e.target)) { show(null); return; }
    const el = e.target as HTMLElement;
    if (el !== hovered && !trail.includes(el)) { trail.length = 0; show(el); }
  };
  const block = (e: Event) => {
    if (own(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  const click = (e: MouseEvent) => {
    if (own(e.target)) return;
    block(e);
    // What was clicked, unless ArrowUp has stepped out to one of its parents: then that parent.
    const target = e.target as HTMLElement;
    const el = hovered && hovered !== target && hovered.contains(target) ? hovered : target;
    // Picking stays on: the next click switches to another element, deselecting this one.
    trail.length = 0;
    inspect(el);
  };
  const key = (e: KeyboardEvent) => {
    if (!hovered) return;
    if (e.key === 'ArrowUp' && hovered.parentElement && hovered.parentElement !== document.documentElement) {
      e.preventDefault(); trail.push(hovered); show(hovered.parentElement);
    } else if (e.key === 'ArrowDown' && trail.length) {
      e.preventDefault(); show(trail.pop()!);
    } else if (e.key === 'Enter') {
      e.preventDefault(); trail.length = 0; inspect(hovered);
    }
  };
  const reflow = () => place(hoverBox, hovered, hovered ? segment(hovered) : '');
  // Every frame, so the ring stays on its element through transforms and animations, which scroll and resize don't cover.
  let frame = 0;
  const track = () => { reflow(); frame = requestAnimationFrame(track); };

  window.addEventListener('pointermove', move, true);
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const) window.addEventListener(t, block, true);
  window.addEventListener('click', click, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('scroll', reflow, true);
  frame = requestAnimationFrame(track);
  document.documentElement.classList.add('dialkit-inspecting');
  function stop() {
    window.removeEventListener('pointermove', move, true);
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const) window.removeEventListener(t, block, true);
    window.removeEventListener('click', click, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('scroll', reflow, true);
    cancelAnimationFrame(frame);
    document.documentElement.classList.remove('dialkit-inspecting');
    hoverBox.style.display = 'none';
    stopPicking = null;
    setState({ picking: false });
  }
  stopPicking = stop;
  setState({ picking: true });
}

export function cancelPicking() { stopPicking?.(); }
export function togglePicking() { if (state.picking) cancelPicking(); else startPicking(); }

/** Open (or replace) the inspector panel for an element. */
export function inspect(el: HTMLElement) {
  closeInspector();
  const { config, props } = buildInspectConfig(el);
  const info = describeElement(el);
  const panelId = `${PANEL_PREFIX}${++nextId}`;
  const saved = new Map<string, { value: string; priority: string }>();
  for (const { css } of props.values()) saved.set(css, { value: el.style.getPropertyValue(css), priority: el.style.getPropertyPriority(css) });
  const hadStyle = el.hasAttribute('style');

  let current: Session | null = null;
  DialStore.registerPanel(panelId, `Inspect · ${info.label}`, config, undefined, {
    copy: (values) => buildInspectCopy(info, props, current?.initial ?? {}, values),
  });
  const initial = { ...DialStore.getValues(panelId) };

  const selectedBox = layer().querySelector<HTMLElement>('[data-kind="selected"]')!;
  const follow = () => place(selectedBox, el.isConnected ? el : null);
  const ro = new ResizeObserver(follow);
  ro.observe(el);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', follow);
  follow();
  // Every frame, so the ring keeps to the element through transforms and animations.
  let frame = 0;
  const track = () => { follow(); frame = requestAnimationFrame(track); };
  frame = requestAnimationFrame(track);

  const unsubscribe = DialStore.subscribe(panelId, () => { if (current) { apply(current); follow(); } });
  const unAction = DialStore.subscribeActions(panelId, (action) => {
    if (action === 'actions.close') closeInspector();
    else if (action === 'actions.reset') DialStore.resetValues(panelId);
    else if (action === 'actions.pick') startPicking();
  });
  current = {
    el, panelId, props, initial, saved, hadStyle, info,
    stop: () => {
      unsubscribe(); unAction(); ro.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      selectedBox.style.display = 'none';
    },
  };
  session = current;
  DialStore.setPanelOpen(panelId, true);
  setState({ selected: info });
}

/** Close the inspector panel and put the element back exactly as it was. */
export function closeInspector() {
  const s = session;
  if (!s) return;
  session = null;
  s.stop();
  for (const [css, own] of s.saved) {
    if (own.value) s.el.style.setProperty(css, own.value, own.priority);
    else s.el.style.removeProperty(css);
  }
  if (!s.hadStyle && !s.el.getAttribute('style')) s.el.removeAttribute('style');
  DialStore.unregisterPanel(s.panelId);
  setState({ selected: null });
}

export const InspectorStore = {
  getState: () => state,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};
