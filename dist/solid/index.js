// src/solid/createDialKit.ts
import { createEffect, onCleanup, createUniqueId, untrack } from "solid-js";
import { isServer } from "solid-js/web";
import { createStore, reconcile } from "solid-js/store";

// src/numeric.ts
function decimalsForStep(step, min = 0, max = 0) {
  return Math.min(100, Math.max(...[step, min, max].map((value) => {
    const [coefficient, exponent = "0"] = String(value).toLowerCase().split("e");
    return Math.max(0, (coefficient.split(".")[1]?.length ?? 0) - Number(exponent));
  })));
}
function roundValue(value, step, min, max) {
  const lower = min ?? -Infinity;
  const upper = max ?? Infinity;
  const clamped = Math.max(lower, Math.min(upper, value));
  if (clamped === lower || clamped === upper || !Number.isFinite(step) || step <= 0) return clamped;
  const origin = min ?? 0;
  const snapped = origin + Math.round((clamped - origin) / step) * step;
  return Math.max(lower, Math.min(upper, Number(snapped.toPrecision(14))));
}

// src/color.ts
var clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n));
var wrapHue = (h) => (h % 360 + 360) % 360;
var multiply = (m, v) => m.map((row) => row.reduce((n, x, i) => n + x * v[i], 0));
var linearize = (v) => Math.abs(v) <= 0.04045 ? v / 12.92 : Math.sign(v) * ((Math.abs(v) + 0.055) / 1.055) ** 2.4;
var encode = (v) => Math.abs(v) <= 31308e-7 ? 12.92 * v : Math.sign(v) * (1.055 * Math.abs(v) ** (1 / 2.4) - 0.055);
var RGB_XYZ = [[0.4123907993, 0.3575843394, 0.1804807884], [0.2126390059, 0.7151686788, 0.0721923154], [0.0193308187, 0.1191947798, 0.9505321522]];
var P3_XYZ = [[0.4865709486, 0.2656676932, 0.1982172852], [0.2289745641, 0.6917385218, 0.0792869141], [0, 0.0451133819, 1.0439443689]];
var XYZ_RGB = [[3.2409699419, -1.5373831776, -0.4986107603], [-0.9692436363, 1.8759675015, 0.0415550574], [0.0556300797, -0.2039769589, 1.0569715142]];
var XYZ_P3 = [[2.4934969119, -0.9313836179, -0.4027107845], [-0.8294889696, 1.7626640603, 0.0236246858], [0.0358458302, -0.0761723893, 0.956884524]];
function rgbToColor(rgb, a = 1, space = "srgb") {
  const xyz = multiply(space === "p3" ? P3_XYZ : RGB_XYZ, rgb.map(linearize));
  const [l, m, s] = multiply([[0.819022438, 0.3619062601, -0.1288737815], [0.0329836539, 0.9292868616, 0.0361446664], [0.0481771894, 0.2642395318, 0.6335478285]], xyz).map(Math.cbrt);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(A, B);
  return { l: clamp(L), c: c < 1e-7 ? 0 : c, h: c < 1e-7 ? 0 : wrapHue(Math.atan2(B, A) * 180 / Math.PI), a: clamp(a) };
}
function colorToRgb(color, space = "srgb") {
  const a = color.c * Math.cos(color.h * Math.PI / 180);
  const b = color.c * Math.sin(color.h * Math.PI / 180);
  const lms = [
    (color.l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (color.l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (color.l - 0.0894841775 * a - 1.291485548 * b) ** 3
  ];
  const xyz = multiply([[1.2268798734, -0.5578149966, 0.2813910502], [-0.0405757626, 1.1122868294, -0.0717110667], [-0.0763729497, -0.421493324, 1.5869240244]], lms);
  return multiply(space === "p3" ? XYZ_P3 : XYZ_RGB, xyz).map(encode);
}
function inGamut(color, space = "srgb") {
  return colorToRgb(color, space).every((n) => n >= -1e-5 && n <= 1.00001);
}
function fitGamut(color, space = "srgb") {
  if (inGamut(color, space)) return color;
  let lo = 0;
  let hi = color.c;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut({ ...color, c: mid }, space)) lo = mid;
    else hi = mid;
  }
  return { ...color, c: lo };
}
function maxChroma(l, h, space = "srgb") {
  if (l <= 0 || l >= 1) return 0;
  return fitGamut({ l, c: 0.5, h, a: 1 }, space).c;
}
function colorFormat(value) {
  return /^oklch\(/i.test(value.trim()) ? "oklch" : /^color\(display-p3\s/i.test(value.trim()) ? "p3" : "hex";
}
var round = (v, digits = 4) => Number(v.toFixed(digits));
function formatColor(color, format) {
  const alpha = color.a < 1 ? ` / ${round(color.a)}` : "";
  if (format === "oklch") return `oklch(${round(color.l)} ${round(color.c)} ${round(color.h, 2)}${alpha})`;
  const rgb = colorToRgb(fitGamut(color, format === "p3" ? "p3" : "srgb"), format === "p3" ? "p3" : "srgb");
  if (format === "p3") return `color(display-p3 ${rgb.map((n) => round(clamp(n), 5)).join(" ")}${alpha})`;
  const bytes = rgb.map((n) => Math.round(clamp(n) * 255));
  if (color.a < 1) bytes.push(Math.round(color.a * 255));
  return "#" + bytes.map((n) => n.toString(16).padStart(2, "0")).join("");
}
var NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(%|deg|grad|rad|turn)?$/i;
function number(value, percentScale = 1, hue = false) {
  const match = value.match(NUMBER);
  if (!match) return null;
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return null;
  const unit = match[1]?.toLowerCase();
  if (hue) return unit === "rad" ? n * 180 / Math.PI : unit === "turn" ? n * 360 : unit === "grad" ? n * 0.9 : !unit || unit === "deg" ? n : null;
  return unit === "%" ? n * percentScale / 100 : !unit ? n : null;
}
function parseColor(value) {
  const text = value.trim().toLowerCase();
  if (text === "transparent") return { l: 0, c: 0, h: 0, a: 0 };
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(text)) {
    let hex = text.slice(1);
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join("");
    const bytes = hex.match(/../g).map((c) => parseInt(c, 16) / 255);
    return rgbToColor(bytes.slice(0, 3), bytes[3] ?? 1);
  }
  const match = text.match(/^(oklch|rgb|rgba|hsl|hsla|color)\(([^()]*)\)$/);
  if (!match) return null;
  const kind = match[1];
  let body = match[2].trim();
  const p3 = kind === "color";
  if (p3) {
    if (!body.startsWith("display-p3 ")) return null;
    body = body.slice(11).trim();
  }
  const legacy = body.includes(",");
  if (legacy && (p3 || kind === "oklch" || body.includes("/"))) return null;
  const parts = legacy ? body.split(",").map((x) => x.trim()) : body.split(/\s*\/\s*/);
  if (!legacy && parts.length > 2) return null;
  const channels = legacy ? parts.slice(0, 3) : parts[0].split(/\s+/);
  if (channels.length !== 3 || legacy && parts.length !== 3 && parts.length !== 4) return null;
  if (legacy && kind.startsWith("rgb") && channels.some((c) => c.endsWith("%")) && !channels.every((c) => c.endsWith("%"))) return null;
  const alphaText = legacy ? parts[3] : parts[1];
  const alpha = alphaText === void 0 ? 1 : number(alphaText);
  if (alpha === null) return null;
  if (kind === "oklch") {
    const l = number(channels[0]);
    const c = number(channels[1], 0.4);
    const h = number(channels[2], 1, true);
    return l === null || c === null || h === null ? null : { l: clamp(l), c: Math.max(0, c), h: wrapHue(h), a: clamp(alpha) };
  }
  if (kind.startsWith("hsl")) {
    const h = number(channels[0], 1, true);
    const s = number(channels[1]);
    const l = number(channels[2]);
    if (h === null || s === null || l === null || !channels[1].endsWith("%") || !channels[2].endsWith("%")) return null;
    const sat = clamp(s), light = clamp(l);
    const a = sat * Math.min(light, 1 - light);
    const f = (n) => {
      const k = (n + wrapHue(h) / 30) % 12;
      return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return rgbToColor([f(0), f(8), f(4)], alpha);
  }
  const values = channels.map((c) => number(c, p3 ? 1 : 255));
  if (values.some((n) => n === null)) return null;
  return rgbToColor(values.map((n) => p3 ? n : clamp(n / 255)), alpha, p3 ? "p3" : "srgb");
}

// src/dial-pad.ts
var PAD_GRID_DIVISIONS = 6;
function padGridIntersection(x, y, width, height) {
  if (width <= 0 || height <= 0) return void 0;
  const column = Math.round(x / width * PAD_GRID_DIVISIONS);
  const row = Math.round(y / height * PAD_GRID_DIVISIONS);
  if (column < 1 || column >= PAD_GRID_DIVISIONS || row < 1 || row >= PAD_GRID_DIVISIONS) return void 0;
  const target = { x: column / PAD_GRID_DIVISIONS * width, y: row / PAD_GRID_DIVISIONS * height };
  return Math.abs(x - target.x) <= 8 && Math.abs(y - target.y) <= 8 ? target : void 0;
}
function resolvePadAxis(config = [0, -1, 1, 0.01]) {
  const [initial, min, max, suppliedStep] = config;
  const step = suppliedStep ?? (max - min) / 200;
  if (![initial, min, max, step, max - min].every(Number.isFinite) || max <= min || step <= 0) {
    throw new RangeError("DialPad axes need finite [default, min, max, step?] values, min < max, and a positive step.");
  }
  const axis = { default: initial, min, max, step };
  axis.default = snapPadAxis(initial, axis);
  return axis;
}
function snapPadAxis(value, axis) {
  if (!Number.isFinite(value)) return axis.default;
  const clamped = Math.max(axis.min, Math.min(axis.max, value));
  if (clamped === axis.min || clamped === axis.max) return clamped;
  const snapped = axis.min + Math.round((clamped - axis.min) / axis.step) * axis.step;
  return Math.max(axis.min, Math.min(axis.max, Number(snapped.toPrecision(12))));
}
function normalizePadValue(value, config = {}) {
  const axes = { x: resolvePadAxis(config.x), y: resolvePadAxis(config.y) };
  const input = typeof value === "object" && value !== null ? value : {};
  return {
    x: typeof input.x === "number" ? snapPadAxis(input.x, axes.x) : axes.x.default,
    y: typeof input.y === "number" ? snapPadAxis(input.y, axes.y) : axes.y.default
  };
}
function padValueFromPoint(x, y, config = {}) {
  const horizontal = resolvePadAxis(config.x);
  const vertical = resolvePadAxis(config.y);
  return {
    x: snapPadAxis(horizontal.min + x * (horizontal.max - horizontal.min), horizontal),
    y: snapPadAxis(vertical.max - y * (vertical.max - vertical.min), vertical)
  };
}
function padValueFromKey(value, key, shift, config = {}) {
  const axis = key === "ArrowLeft" || key === "ArrowRight" ? "x" : key === "ArrowUp" || key === "ArrowDown" ? "y" : void 0;
  if (!axis) return void 0;
  const range = resolvePadAxis(config[axis]);
  const direction = key === "ArrowRight" || key === "ArrowUp" ? 1 : -1;
  return { ...value, [axis]: snapPadAxis(value[axis] + direction * range.step * (shift ? 10 : 1), range) };
}

// src/store/shared.ts
function pageSingleton(name, create) {
  const registry = globalThis;
  const key = /* @__PURE__ */ Symbol.for(`dialkit.v2.${name}`);
  return registry[key] ?? (registry[key] = create());
}
var warned = /* @__PURE__ */ new Set();
function warnOnce(message) {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[dialkit] ${message}`);
}
function callListeners(listeners, ...args) {
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(...args);
    } catch (error) {
      console.error("[dialkit] A subscriber threw:", error);
    }
  }
}

// src/store/DialStore.ts
var EMPTY_VALUES = Object.freeze({});
function resolveDialValues(config, flatValues) {
  return resolveConfigValues(config, flatValues, "");
}
function flattenDialValueUpdates(config, updates) {
  const values = {};
  if (typeof updates === "object" && updates !== null) {
    flattenConfigUpdates(config, updates, "", values);
  }
  return values;
}
function resolveConfigValues(config, flatValues, prefix) {
  const result = {};
  for (const [key, configValue] of Object.entries(config)) {
    if (key === "_collapsed") continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (isLeafConfigValue(configValue)) {
      result[key] = flatValues[path] ?? configDefaultValue(configValue);
    } else if (typeof configValue === "object" && configValue !== null && !Array.isArray(configValue)) {
      result[key] = resolveConfigValues(configValue, flatValues, path);
    }
  }
  return result;
}
function flattenConfigUpdates(config, updates, prefix, values) {
  for (const [key, configValue] of Object.entries(config)) {
    if (key === "_collapsed" || !(key in updates)) continue;
    const nextValue = updates[key];
    if (nextValue === void 0) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (isActionConfigValue(configValue)) {
      continue;
    }
    if (isLeafConfigValue(configValue)) {
      values[path] = nextValue;
      continue;
    }
    if (typeof configValue === "object" && configValue !== null && !Array.isArray(configValue) && typeof nextValue === "object" && nextValue !== null && !Array.isArray(nextValue)) {
      flattenConfigUpdates(configValue, nextValue, path, values);
    }
  }
}
function isLeafConfigValue(value) {
  return isSliderTuple(value) || typeof value === "number" || typeof value === "boolean" || typeof value === "string" || isSpringConfigValue(value) || isEasingConfigValue(value) || isActionConfigValue(value) || isSelectConfigValue(value) || isColorConfigValue(value) || isImageConfigValue(value) || isTextConfigValue(value) || isPadConfigValue(value);
}
function configDefaultValue(value) {
  if (typeof value === "number" || Array.isArray(value)) return sliderRange(value).initial;
  if (isSelectConfigValue(value)) return value.default ?? getFirstOptionValue(value.options);
  if (isColorConfigValue(value)) return value.default ?? "#000000";
  if (isImageConfigValue(value)) return value.default ?? getFirstOptionValue(value.options ?? []);
  if (isTextConfigValue(value)) return value.default ?? "";
  if (isPadConfigValue(value)) return normalizePadValue(void 0, value);
  return value;
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function cloneDialValue(value) {
  if (Array.isArray(value)) return value.map(cloneDialValue);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [key, cloneDialValue(nested)])
  );
}
function sameDialValue(previous, next) {
  if (Object.is(previous, next)) return true;
  if (typeof previous !== "object" || typeof next !== "object" || previous === null || next === null) return false;
  const previousKeys = Object.keys(previous);
  if (previousKeys.length !== Object.keys(next).length) return false;
  return previousKeys.every((key) => key in next && sameDialValue(previous[key], next[key]));
}
function hasType(value, type) {
  return typeof value === "object" && value !== null && "type" in value && value.type === type;
}
function isSpringConfigValue(value) {
  return hasType(value, "spring");
}
function isEasingConfigValue(value) {
  return hasType(value, "easing");
}
var SPRING_DEFAULTS = {
  stiffness: 100,
  damping: 10,
  mass: 1,
  visualDuration: 0.3,
  bounce: 0.3
};
function isPhysicsSpring(transition) {
  return transition.type === "spring" && (transition.stiffness !== void 0 || transition.damping !== void 0 || transition.mass !== void 0);
}
function transitionModeOf(transition) {
  if (transition.type === "easing") return "easing";
  return isPhysicsSpring(transition) ? "advanced" : "simple";
}
function isValidTransition(value) {
  const finiteOrMissing = (part) => part === void 0 || typeof part === "number" && Number.isFinite(part);
  if (isEasingConfigValue(value)) {
    return typeof value.duration === "number" && Number.isFinite(value.duration) && Array.isArray(value.ease) && value.ease.length === 4 && value.ease.every(Number.isFinite);
  }
  return isSpringConfigValue(value) && [value.stiffness, value.damping, value.mass, value.visualDuration, value.bounce].every(finiteOrMissing);
}
function isHexColor(value) {
  return /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value);
}
function formatLabel(key) {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (str) => str.toUpperCase()).trim();
}
function inferStep(min, max) {
  const range = max - min;
  if (range <= 1) return 0.01;
  if (range <= 10) return 0.1;
  if (range <= 100) return 1;
  return 10;
}
function isSliderTuple(value) {
  return Array.isArray(value) && value.length <= 4 && typeof value[0] === "number";
}
function inferRange(value) {
  if (value >= 0 && value <= 1) return { min: 0, max: 1, step: 0.01 };
  if (value >= 0 && value <= 10) return { min: 0, max: value * 3 || 10, step: 0.1 };
  if (value >= 0 && value <= 100) return { min: 0, max: value * 3 || 100, step: 1 };
  if (value >= 0) return { min: 0, max: value * 3 || 1e3, step: 10 };
  return { min: value * 3, max: -value * 3, step: 1 };
}
function sliderRange(value, report) {
  const isFinite = (part) => typeof part === "number" && Number.isFinite(part);
  const raw = typeof value === "number" ? [value] : value;
  const seed = isFinite(raw[0]) ? raw[0] : 0;
  const inferred = inferRange(seed);
  if (typeof value === "number") return { initial: seed, ...inferred };
  let min = isFinite(raw[1]) ? raw[1] : inferred.min;
  let max = isFinite(raw[2]) ? raw[2] : inferred.max;
  if (!isFinite(raw[1]) || !isFinite(raw[2])) report?.("needs a finite min and max, so its range was inferred");
  if (min > max) {
    [min, max] = [max, min];
    report?.("has min above max, so they were swapped");
  } else if (min === max) {
    max = min + 1;
    report?.(`has an empty range, so ${min}-${max} is used`);
  }
  const explicitStep = raw[3];
  const validStep = isFinite(explicitStep) && explicitStep > 0;
  if (explicitStep !== void 0 && !validStep) report?.("needs a positive step, so one was inferred");
  const initial = Math.max(min, Math.min(max, seed));
  if (initial !== seed) report?.(`has default ${seed} outside ${min}-${max}, so ${initial} is used`);
  return { initial, min, max, step: validStep ? explicitStep : inferStep(min, max) };
}
var CONTROL_FIELDS = {
  action: ["label"],
  select: ["options", "default"],
  color: ["default"],
  image: ["options", "default"],
  text: ["default", "placeholder"],
  pad: ["x", "y", "labels"]
};
function coerceControlValue(value, control) {
  switch (control.type) {
    case "slider":
      if (typeof value !== "number" || !Number.isFinite(value)) return void 0;
      return roundValue(value, control.step ?? 0, control.min, control.max);
    case "toggle":
      return typeof value === "boolean" ? value : void 0;
    case "pad":
      return normalizePadValue(value, control.pad);
    case "select": {
      if (typeof value !== "string") return void 0;
      const options = control.options ?? [];
      return options.some((option) => (typeof option === "string" ? option : option.value) === value) ? value : void 0;
    }
    case "color":
    case "image":
    case "text":
      return typeof value === "string" ? value : void 0;
    case "transition":
      return isValidTransition(value) ? value : void 0;
    default:
      return void 0;
  }
}
function isActionConfigValue(value) {
  return hasType(value, "action");
}
function isSelectConfigValue(value) {
  return hasType(value, "select") && "options" in value && Array.isArray(value.options);
}
function isColorConfigValue(value) {
  return hasType(value, "color");
}
function isImageConfigValue(value) {
  return hasType(value, "image");
}
function isTextConfigValue(value) {
  return hasType(value, "text");
}
function isPadConfigValue(value) {
  return hasType(value, "pad");
}
function getFirstOptionValue(options) {
  const first = options[0];
  if (first === void 0) return "";
  return typeof first === "string" ? first : first.value;
}
var DialStoreClass = class {
  constructor() {
    this.panelOpenListeners = /* @__PURE__ */ new Set();
    this.panelOpenStates = /* @__PURE__ */ new Map();
    this.panels = /* @__PURE__ */ new Map();
    this.controlsByPanel = /* @__PURE__ */ new WeakMap();
    this.panelsSnapshot = [];
    this.standardPanelsSnapshot = [];
    this.timelinePanelsSnapshot = [];
    this.listeners = /* @__PURE__ */ new Map();
    this.globalListeners = /* @__PURE__ */ new Set();
    this.snapshots = /* @__PURE__ */ new Map();
    this.actionListeners = /* @__PURE__ */ new Map();
    this.presets = /* @__PURE__ */ new Map();
    this.activePreset = /* @__PURE__ */ new Map();
    this.baseValues = /* @__PURE__ */ new Map();
    this.baseNames = /* @__PURE__ */ new Map();
    this.defaultValues = /* @__PURE__ */ new Map();
    this.registrationCounts = /* @__PURE__ */ new Map();
    this.retainedPanels = /* @__PURE__ */ new Set();
    this.persistConfigs = /* @__PURE__ */ new Map();
    this.configSignatures = /* @__PURE__ */ new Map();
    /** Storage keys holding data from a newer DialKit, which this one must not overwrite. */
    this.frozenStorageKeys = /* @__PURE__ */ new Set();
    this.listeningToOtherTabs = false;
    /** Another tab saved this panel: show its state rather than overwrite it on our next write. */
    this.handleStorageEvent = (event) => {
      if (event.newValue === null) return;
      for (const [id, config] of this.persistConfigs) {
        if (event.key !== config.key || event.storageArea !== this.getStorage(config.storage)) continue;
        const persisted = this.loadPersistedPanel(id);
        if (persisted) this.adoptPersisted(id, persisted);
      }
    };
  }
  registerPanel(id, name, config, shortcuts, options = {}) {
    const { controls, controlsByPath, defaultValues } = this.parseConfig(config, shortcuts);
    if (!this.panelOpenStates.has(id) && options.defaultCollapsed !== void 0) {
      this.panelOpenStates.set(id, !options.defaultCollapsed);
    }
    const existingPanel = this.panels.get(id);
    if (existingPanel && existingPanel.kind !== options.kind) {
      console.warn(
        `[dialkit] Panel id "${id}" cannot be shared by a timeline and a standard panel; the most recent registration controls where it renders.`
      );
    }
    const signature = configSignature(config);
    if (existingPanel && this.configSignatures.get(id) !== signature) {
      warnOnce(`Panel id "${id}" is registered with different configs; the most recent one is used. Keep their configs consistent.`);
    }
    this.configSignatures.set(id, signature);
    const keyChanged = this.configurePanelRetention(id, name, options);
    this.registrationCounts.set(id, (this.registrationCounts.get(id) ?? 0) + 1);
    const persisted = this.loadPersistedPanel(id);
    const moved = keyChanged ? persisted : null;
    const previousValues = moved?.values ?? this.panels.get(id)?.values ?? this.snapshots.get(id) ?? persisted?.values ?? {};
    const values = this.reconcileValues(defaultValues, previousValues, controlsByPath);
    const previousBaseValues = moved?.baseValues ?? this.baseValues.get(id) ?? persisted?.baseValues ?? persisted?.values ?? {};
    const baseValues = this.reconcileValues(defaultValues, previousBaseValues, controlsByPath);
    const panel = { id, name, controls, values, shortcuts: shortcuts ?? {}, kind: options.kind, copy: options.copy };
    this.panels.set(id, panel);
    this.controlsByPanel.set(panel, controlsByPath);
    this.snapshots.set(id, { ...values });
    this.baseValues.set(id, baseValues);
    this.defaultValues.set(id, defaultValues);
    const existingPresets = moved?.presets ?? this.presets.get(id) ?? persisted?.presets;
    if (existingPresets) {
      this.presets.set(id, this.reconcilePresets(existingPresets, defaultValues, controlsByPath));
    }
    if (moved || !this.activePreset.has(id) && persisted?.activePresetId !== void 0) {
      this.activePreset.set(id, persisted?.activePresetId ?? null);
    }
    if (persisted?.baseName && (moved || !this.baseNames.has(id))) {
      this.baseNames.set(id, persisted.baseName);
    }
    this.warnShortcutConflicts(id, shortcuts);
    this.persistPanel(id);
    this.notify(id);
    this.notifyGlobal();
  }
  /** Updates a registered panel. An unregistered id stays unregistered: a late
   * update must not bring back a panel nothing is left to release. */
  updatePanel(id, name, config, shortcuts, options = {}) {
    const existing = this.panels.get(id);
    if (!existing) return;
    const { controls, controlsByPath, defaultValues } = this.parseConfig(config, shortcuts ?? existing.shortcuts);
    this.configSignatures.set(id, configSignature(config));
    const moved = this.configurePanelRetention(id, name, options) ? this.loadPersistedPanel(id) : null;
    const nextValues = this.reconcileValues(defaultValues, moved?.values ?? existing.values, controlsByPath);
    const nextPanel = { id, name, controls, values: nextValues, shortcuts: shortcuts ?? existing.shortcuts, kind: options.kind ?? existing.kind, copy: options.copy ?? existing.copy };
    this.panels.set(id, nextPanel);
    this.controlsByPanel.set(nextPanel, controlsByPath);
    this.snapshots.set(id, { ...nextValues });
    this.baseValues.set(id, this.reconcileValues(defaultValues, moved?.baseValues ?? this.baseValues.get(id) ?? {}, controlsByPath));
    this.defaultValues.set(id, defaultValues);
    this.presets.set(id, this.reconcilePresets(moved?.presets ?? this.presets.get(id) ?? [], defaultValues, controlsByPath));
    if (moved) {
      this.activePreset.set(id, moved.activePresetId ?? null);
      if (moved.baseName) this.baseNames.set(id, moved.baseName);
    }
    this.warnShortcutConflicts(id, shortcuts);
    this.persistPanel(id);
    this.notify(id);
    this.notifyGlobal();
  }
  unregisterPanel(id) {
    const nextCount = (this.registrationCounts.get(id) ?? 1) - 1;
    if (nextCount > 0) {
      this.registrationCounts.set(id, nextCount);
      return;
    }
    this.registrationCounts.delete(id);
    this.panels.delete(id);
    this.configSignatures.delete(id);
    if (this.listeners.get(id)?.size === 0) this.listeners.delete(id);
    if (this.actionListeners.get(id)?.size === 0) this.actionListeners.delete(id);
    if (!this.retainedPanels.has(id)) {
      this.panelOpenStates.delete(id);
      this.snapshots.delete(id);
      this.baseValues.delete(id);
      this.baseNames.delete(id);
      this.defaultValues.delete(id);
      this.presets.delete(id);
      this.activePreset.delete(id);
      this.persistConfigs.delete(id);
    }
    this.notifyGlobal();
  }
  /** Undefined delegates the initial state to DialRoot.defaultOpen. */
  getPanelOpen(panelId) {
    return this.panelOpenStates.get(panelId);
  }
  isPanelOpen(panelId) {
    return this.panelOpenStates.get(panelId) ?? true;
  }
  togglePanelOpen(panelId) {
    this.setPanelOpen(panelId, !this.isPanelOpen(panelId));
  }
  /** Applies a host component's own default; no-op once the panel has state. */
  initPanelOpen(panelId, open) {
    if (!this.panels.has(panelId) || this.panelOpenStates.has(panelId)) return;
    this.panelOpenStates.set(panelId, open);
    this.notify(panelId);
  }
  /** Observe open requests so a containing toolkit can reveal its requested panel. */
  subscribePanelOpen(listener) {
    this.panelOpenListeners.add(listener);
    return () => {
      this.panelOpenListeners.delete(listener);
    };
  }
  setPanelOpen(panelId, open) {
    if (!this.panels.has(panelId)) return;
    if (this.panelOpenStates.get(panelId) !== open) {
      this.panelOpenStates.set(panelId, open);
      this.notify(panelId);
    }
    callListeners(this.panelOpenListeners, panelId, open);
  }
  updateValue(panelId, path, value) {
    this.updateValues(panelId, { [path]: value });
  }
  updateValues(panelId, updates) {
    const panel = this.panels.get(panelId);
    if (!panel) return;
    const controls = this.controlsByPanel.get(panel);
    let changed = false;
    for (const [path, value] of Object.entries(updates)) {
      const control = controls?.get(path);
      if (!control || control.type === "action" || !Object.prototype.hasOwnProperty.call(panel.values, path)) {
        continue;
      }
      const next = coerceControlValue(value, control);
      if (next === void 0) {
        warnOnce(`Ignored a value that doesn't fit ${control.type} control "${path}".`);
        continue;
      }
      if (sameDialValue(panel.values[path], next)) continue;
      panel.values[path] = next;
      changed = true;
    }
    if (changed) this.commit(panelId);
  }
  resetValues(panelId) {
    const panel = this.panels.get(panelId);
    const defaults = this.defaultValues.get(panelId);
    if (!panel || !defaults) return;
    this.writeEditsToVersion(panelId);
    panel.values = cloneDialValue(defaults);
    this.baseValues.set(panelId, cloneDialValue(defaults));
    this.activePreset.set(panelId, null);
    this.commit(panelId);
  }
  /** @deprecated The mode follows the value. Write the transition to change it. */
  updateSpringMode(_panelId, _path, _mode) {
  }
  getSpringMode(panelId, path) {
    const mode = this.getTransitionMode(panelId, path);
    if (mode === "easing") return "simple";
    return mode;
  }
  /** @deprecated The mode follows the value. Write the transition to change it. */
  updateTransitionMode(_panelId, _path, _mode) {
  }
  getTransitionMode(panelId, path) {
    const value = this.panels.get(panelId)?.values[path];
    return isValidTransition(value) ? transitionModeOf(value) : "simple";
  }
  getValue(panelId, path) {
    const panel = this.panels.get(panelId);
    return panel?.values[path];
  }
  getValues(panelId) {
    return this.snapshots.get(panelId) ?? EMPTY_VALUES;
  }
  getPanels(kind) {
    if (kind === "panel") return this.standardPanelsSnapshot;
    if (kind === "timeline") return this.timelinePanelsSnapshot;
    return this.panelsSnapshot;
  }
  getPanel(id) {
    return this.panels.get(id);
  }
  subscribe(panelId, listener) {
    if (!this.listeners.has(panelId)) {
      this.listeners.set(panelId, /* @__PURE__ */ new Set());
    }
    this.listeners.get(panelId).add(listener);
    return () => {
      const listeners = this.listeners.get(panelId);
      listeners?.delete(listener);
      if (listeners?.size === 0 && !this.panels.has(panelId)) {
        this.listeners.delete(panelId);
      }
    };
  }
  subscribeGlobal(listener) {
    this.globalListeners.add(listener);
    return () => this.globalListeners.delete(listener);
  }
  subscribeActions(panelId, listener) {
    if (!this.actionListeners.has(panelId)) {
      this.actionListeners.set(panelId, /* @__PURE__ */ new Set());
    }
    this.actionListeners.get(panelId).add(listener);
    return () => {
      const listeners = this.actionListeners.get(panelId);
      listeners?.delete(listener);
      if (listeners?.size === 0 && !this.panels.has(panelId)) {
        this.actionListeners.delete(panelId);
      }
    };
  }
  triggerAction(panelId, path) {
    callListeners(this.actionListeners.get(panelId), path);
  }
  saveNewPreset(panelId) {
    const names = [this.getBaseName(panelId), ...this.getPresets(panelId).map((preset) => preset.name)];
    const highest = names.reduce((max, name) => {
      const match = /^(?:V|Version )(\d+)$/.exec(name);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 1);
    return this.savePreset(panelId, `V${highest + 1}`);
  }
  /** Edits made on the selected version go with the new one; the selected version keeps what it held. */
  savePreset(panelId, name) {
    const panel = this.panels.get(panelId);
    if (!panel) throw new Error(`Panel ${panelId} not found`);
    const id = `preset-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const preset = {
      id,
      name: this.uniqueVersionName(panelId, name),
      values: cloneDialValue(panel.values)
    };
    const existing = this.presets.get(panelId) ?? [];
    this.presets.set(panelId, [...existing, preset]);
    this.activePreset.set(panelId, id);
    this.commit(panelId);
    return id;
  }
  loadPreset(panelId, presetId) {
    const panel = this.panels.get(panelId);
    if (!panel) return;
    const presets = this.presets.get(panelId) ?? [];
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    this.writeEditsToVersion(panelId);
    panel.values = cloneDialValue(preset.values);
    this.activePreset.set(panelId, presetId);
    this.commit(panelId);
  }
  deletePreset(panelId, presetId) {
    const presets = this.presets.get(panelId);
    if (!presets) return;
    this.presets.set(panelId, presets.filter((p) => p.id !== presetId));
    if (this.activePreset.get(panelId) === presetId) {
      this.activePreset.set(panelId, null);
      const panel = this.panels.get(panelId);
      const base = this.baseValues.get(panelId);
      if (panel && base) panel.values = cloneDialValue(base);
    }
    this.commit(panelId);
  }
  /** Rename a saved version. A null presetId renames the base version. */
  renamePreset(panelId, presetId, name) {
    const trimmed = name.trim();
    if (!trimmed || !this.snapshots.has(panelId)) return;
    if (presetId === null) {
      this.baseNames.set(panelId, this.uniqueVersionName(panelId, trimmed, null));
    } else {
      const presets = this.presets.get(panelId) ?? [];
      if (!presets.some((p) => p.id === presetId)) return;
      const unique = this.uniqueVersionName(panelId, trimmed, presetId);
      this.presets.set(panelId, presets.map((p) => p.id === presetId ? { ...p, name: unique } : p));
    }
    this.commit(panelId);
  }
  /** Where a panel's saved versions persist, if they do. */
  getPresetStorage(panelId) {
    const config = this.persistConfigs.get(panelId);
    return config?.presets ? { key: config.key, storage: config.storage } : null;
  }
  /** Display name of the base version (the values before any saved preset). */
  getBaseName(panelId) {
    return this.baseNames.get(panelId) ?? "V1";
  }
  getPresets(panelId) {
    return this.presets.get(panelId) ?? [];
  }
  getActivePresetId(panelId) {
    return this.activePreset.get(panelId) ?? null;
  }
  clearActivePreset(panelId) {
    const panel = this.panels.get(panelId);
    const base = this.baseValues.get(panelId);
    this.writeEditsToVersion(panelId);
    if (panel && base) panel.values = cloneDialValue(base);
    this.activePreset.set(panelId, null);
    this.commit(panelId);
  }
  /** Whether the visible values differ from what the selected version holds. */
  hasEdits(panelId) {
    const panel = this.panels.get(panelId);
    const held = this.selectedVersionValues(panelId);
    return !!panel && !!held && !sameDialValue(panel.values, held);
  }
  /** Make the current edits part of the selected version. Leaving a version does this too. */
  keepEdits(panelId) {
    if (this.writeEditsToVersion(panelId)) this.commit(panelId);
  }
  /** `modifier` is whatever is held; only a shortcut declaring exactly it matches. */
  resolveShortcutTarget(key, modifier) {
    for (const panel of this.panels.values()) {
      for (const [path, shortcut] of Object.entries(panel.shortcuts)) {
        if (!shortcut.key) continue;
        if (shortcut.key.toLowerCase() !== key.toLowerCase()) continue;
        const scMod = shortcut.modifier ?? void 0;
        if (scMod !== modifier) continue;
        const control = this.controlsByPanel.get(panel)?.get(path);
        if (control) {
          return { panelId: panel.id, path, control };
        }
      }
    }
    return null;
  }
  resolveScrollOnlyTargets() {
    const results = [];
    for (const panel of this.panels.values()) {
      for (const [path, shortcut] of Object.entries(panel.shortcuts)) {
        if ((shortcut.interaction ?? "scroll") !== "scroll-only") continue;
        const control = this.controlsByPanel.get(panel)?.get(path);
        if (control) {
          results.push({ panelId: panel.id, path, control, shortcut });
        }
      }
    }
    return results;
  }
  /** What the selected version holds. Edits stay in `panel.values` until the version is left,
   * so saving them as a new version leaves this one as it was. */
  selectedVersionValues(panelId) {
    const activeId = this.activePreset.get(panelId);
    return activeId ? this.presets.get(panelId)?.find((preset) => preset.id === activeId)?.values : this.baseValues.get(panelId);
  }
  writeEditsToVersion(panelId) {
    const panel = this.panels.get(panelId);
    const held = this.selectedVersionValues(panelId);
    if (!panel || !held || sameDialValue(panel.values, held)) return false;
    Object.assign(held, cloneDialValue(panel.values));
    return true;
  }
  /** Publish a change: every mutation of panel, preset, or version state ends here,
   * because subscribers learn about all of them from a new snapshot object. */
  commit(panelId) {
    const panel = this.panels.get(panelId);
    if (panel) this.snapshots.set(panelId, { ...panel.values });
    this.persistPanel(panelId);
    this.notify(panelId);
  }
  uniqueVersionName(panelId, name, renaming) {
    const taken = new Set(this.getPresets(panelId).filter((preset) => preset.id !== renaming).map((preset) => preset.name));
    if (renaming !== null) taken.add(this.getBaseName(panelId));
    if (!taken.has(name)) return name;
    let suffix = 2;
    while (taken.has(`${name} ${suffix}`)) suffix++;
    return `${name} ${suffix}`;
  }
  warnShortcutConflicts(id, shortcuts) {
    for (const [path, shortcut] of Object.entries(shortcuts ?? {})) {
      if (!shortcut.key) continue;
      for (const panel of this.panels.values()) {
        for (const [otherPath, other] of Object.entries(panel.shortcuts)) {
          if (panel.id === id && otherPath === path) continue;
          if (other.key?.toLowerCase() === shortcut.key.toLowerCase() && other.modifier === shortcut.modifier) {
            warnOnce(`Shortcut "${shortcut.key}" is used by both "${otherPath}" and "${path}"; the first registered wins.`);
          }
        }
      }
    }
  }
  /** Reports whether the panel moved to a different storage slot. Leaving `persist`
   * out of the options keeps the current setting; passing it as undefined or false
   * removes it, which is how a host drops the option. */
  configurePanelRetention(id, name, options) {
    const previous = this.persistConfigs.get(id);
    if (options.retainOnUnmount) this.retainedPanels.add(id);
    const persistConfig = this.normalizePersistConfig(id, name, options);
    if (persistConfig) {
      this.persistConfigs.set(id, persistConfig);
      this.retainedPanels.add(id);
      this.listenToOtherTabs();
    } else if ("persist" in options) {
      this.persistConfigs.delete(id);
    }
    if (options.retainOnUnmount === false && !this.persistConfigs.has(id)) this.retainedPanels.delete(id);
    return Boolean(previous && persistConfig && (previous.key !== persistConfig.key || previous.storage !== persistConfig.storage));
  }
  reconcileValues(defaultValues, previousValues, controlsByPath) {
    const nextValues = {};
    for (const [path, defaultValue] of Object.entries(defaultValues)) {
      nextValues[path] = cloneDialValue(this.normalizePreservedValue(
        previousValues[path],
        defaultValue,
        controlsByPath.get(path)
      ));
    }
    return nextValues;
  }
  reconcilePresets(presets, defaultValues, controlsByPath) {
    return presets.map((preset) => ({
      ...preset,
      values: this.reconcileValues(defaultValues, preset.values, controlsByPath)
    }));
  }
  normalizePersistConfig(id, name, options) {
    const { persist } = options;
    if (!persist) return null;
    const settings = typeof persist === "object" ? persist : {};
    let key = settings.key;
    let legacyKey;
    if (!key) {
      if (options.retainOnUnmount === false) {
        warnOnce(`Panel "${name}" uses persist without an id, so it saves under its name. Pass a stable id to keep two "${name}" panels apart.`);
        key = `dialkit:${name}`;
        if (options.legacyId) legacyKey = `dialkit:${options.legacyId}`;
      } else {
        key = `dialkit:${id}`;
      }
    }
    return {
      key,
      storage: settings.storage ?? "localStorage",
      presets: settings.presets ?? true,
      legacyKey
    };
  }
  loadPersistedPanel(id) {
    const config = this.persistConfigs.get(id);
    if (!config) return null;
    const storage = this.getStorage(config.storage);
    if (!storage) return null;
    try {
      const raw = storage.getItem(config.key) ?? this.moveLegacyData(storage, config);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed)) return null;
      if (parsed.version !== 1) {
        if (typeof parsed.version === "number" && parsed.version > 1) {
          this.frozenStorageKeys.add(config.key);
          warnOnce(`"${config.key}" was saved by a newer DialKit, so it is being left alone and changes stay in memory.`);
        }
        return null;
      }
      const values = isRecord(parsed.values) ? parsed.values : void 0;
      const presets = config.presets && Array.isArray(parsed.presets) ? parsed.presets.filter((preset) => isRecord(preset) && typeof preset.id === "string" && typeof preset.name === "string" && isRecord(preset.values)) : [];
      return {
        version: 1,
        values,
        baseValues: config.presets && isRecord(parsed.baseValues) ? parsed.baseValues : values,
        presets,
        activePresetId: presets.some((preset) => preset.id === parsed.activePresetId) ? parsed.activePresetId : null,
        baseName: config.presets && typeof parsed.baseName === "string" ? parsed.baseName : void 0
      };
    } catch {
      return null;
    }
  }
  /** Moves what 2.1 saved under a generated id to the panel's key, so it loads once and can't come back stale later. */
  moveLegacyData(storage, config) {
    const legacyKey = config.legacyKey;
    const raw = legacyKey ? storage.getItem(legacyKey) : null;
    if (!legacyKey || !raw) return null;
    try {
      storage.setItem(config.key, raw);
      const thumbnails = storage.getItem(`${legacyKey}:thumbnails`);
      if (thumbnails) storage.setItem(`${config.key}:thumbnails`, thumbnails);
      storage.removeItem(legacyKey);
      storage.removeItem(`${legacyKey}:thumbnails`);
    } catch {
    }
    return raw;
  }
  persistPanel(id) {
    const config = this.persistConfigs.get(id);
    if (!config || this.frozenStorageKeys.has(config.key)) return;
    const storage = this.getStorage(config.storage);
    if (!storage) return;
    const values = this.snapshots.get(id) ?? this.panels.get(id)?.values;
    if (!values) return;
    const state = { version: 1, values };
    if (config.presets) {
      state.baseValues = this.baseValues.get(id) ?? values;
      state.presets = this.presets.get(id) ?? [];
      state.activePresetId = this.activePreset.get(id) ?? null;
      const baseName = this.baseNames.get(id);
      if (baseName) state.baseName = baseName;
    }
    const text = JSON.stringify(state);
    try {
      storage.setItem(config.key, text);
    } catch {
      try {
        storage.removeItem(`${config.key}:thumbnails`);
        storage.setItem(config.key, text);
      } catch {
        warnOnce(`Couldn't save "${config.key}" to ${config.storage}, so recent changes only exist in memory.`);
      }
    }
  }
  listenToOtherTabs() {
    if (this.listeningToOtherTabs) return;
    const target = globalThis;
    if (typeof target.window?.addEventListener !== "function") return;
    this.listeningToOtherTabs = true;
    target.window.addEventListener("storage", this.handleStorageEvent);
  }
  adoptPersisted(id, persisted) {
    const panel = this.panels.get(id);
    const defaults = this.defaultValues.get(id);
    const controls = panel && this.controlsByPanel.get(panel);
    if (!panel || !defaults || !controls) {
      this.snapshots.delete(id);
      this.baseValues.delete(id);
      this.presets.delete(id);
      this.activePreset.delete(id);
      this.baseNames.delete(id);
      return;
    }
    panel.values = this.reconcileValues(defaults, persisted.values ?? {}, controls);
    this.baseValues.set(id, this.reconcileValues(defaults, persisted.baseValues ?? {}, controls));
    this.presets.set(id, this.reconcilePresets(persisted.presets ?? [], defaults, controls));
    this.activePreset.set(id, persisted.activePresetId ?? null);
    if (persisted.baseName) this.baseNames.set(id, persisted.baseName);
    this.snapshots.set(id, { ...panel.values });
    this.notify(id);
  }
  getStorage(kind) {
    if (typeof globalThis === "undefined" || !("window" in globalThis)) {
      return null;
    }
    try {
      return kind === "sessionStorage" ? globalThis.window?.sessionStorage ?? null : globalThis.window?.localStorage ?? null;
    } catch {
      return null;
    }
  }
  notify(panelId) {
    callListeners(this.listeners.get(panelId));
  }
  notifyGlobal() {
    this.panelsSnapshot = Array.from(this.panels.values());
    this.standardPanelsSnapshot = this.panelsSnapshot.filter((panel) => panel.kind !== "timeline");
    this.timelinePanelsSnapshot = this.panelsSnapshot.filter((panel) => panel.kind === "timeline");
    callListeners(this.globalListeners);
  }
  /** Compile controls, defaults, and the lookup index in one walk. */
  parseConfig(config, shortcuts) {
    const defaultValues = {};
    const controlsByPath = /* @__PURE__ */ new Map();
    const visit = (config2, prefix) => {
      const controls2 = [];
      for (const [key, value] of Object.entries(config2)) {
        if (key === "_collapsed") continue;
        if (key.includes(".")) {
          warnOnce(`Key "${key}" contains ".", which also separates nested paths, so it can collide with a nested key.`);
        }
        const path = prefix ? `${prefix}.${key}` : key;
        const label = formatLabel(key);
        const shortcut = shortcuts?.[path];
        let control;
        if (isSliderTuple(value) || typeof value === "number") {
          const { min, max, step } = sliderRange(value, (problem) => warnOnce(`Slider "${path}" ${problem}.`));
          control = { type: "slider", path, label, min, max, step, shortcut };
        } else if (Array.isArray(value)) {
          warnOnce(`"${path}" is an array but not a [default, min, max, step?] tuple, so it was skipped.`);
          continue;
        } else if (typeof value === "boolean") {
          control = { type: "toggle", path, label, shortcut };
        } else if (isSpringConfigValue(value) || isEasingConfigValue(value)) {
          control = { type: "transition", path, label };
        } else if (isActionConfigValue(value)) {
          control = { type: "action", path, label: value.label || label };
        } else if (isSelectConfigValue(value)) {
          control = { type: "select", path, label, options: value.options };
        } else if (isColorConfigValue(value)) {
          control = { type: "color", path, label };
        } else if (isImageConfigValue(value)) {
          control = { type: "image", path, label, options: value.options };
        } else if (isTextConfigValue(value)) {
          control = { type: "text", path, label, placeholder: value.placeholder };
        } else if (isPadConfigValue(value)) {
          control = { type: "pad", path, label, pad: value };
        } else if (typeof value === "string") {
          if (parseColor(value) && value !== "transparent") {
            control = { type: "color", path, label };
          } else {
            control = { type: "text", path, label };
          }
        } else if (typeof value === "object" && value !== null) {
          const folderConfig = value;
          const defaultOpen = "_collapsed" in folderConfig ? !folderConfig._collapsed : true;
          control = {
            type: "folder",
            path,
            label,
            defaultOpen,
            children: visit(folderConfig, path)
          };
        }
        if (!control) continue;
        const fields = CONTROL_FIELDS[control.type];
        if (fields && typeof value === "object" && value !== null) {
          const ignored = Object.keys(value).filter((field) => field !== "type" && !fields.includes(field));
          if (ignored.length) {
            warnOnce(`"${path}" has type "${control.type}", so it is a control and ${ignored.join(", ")} ignored. Rename its "type" key if it should be a folder.`);
          }
        }
        controls2.push(control);
        controlsByPath.set(path, control);
        if (control.type === "folder") continue;
        defaultValues[path] = cloneDialValue(configDefaultValue(value));
      }
      return controls2;
    };
    const controls = visit(config, "");
    return { controls, defaultValues, controlsByPath };
  }
  normalizePreservedValue(existingValue, defaultValue, control) {
    if (existingValue === void 0 || !control || sameDialValue(existingValue, defaultValue)) {
      return defaultValue;
    }
    return coerceControlValue(existingValue, control) ?? defaultValue;
  }
};
function configSignature(config) {
  try {
    return JSON.stringify(config);
  } catch {
    return "";
  }
}
var DialStore = /* @__PURE__ */ pageSingleton("DialStore", () => new DialStoreClass());

// src/solid/createDialKit.ts
function createDialKit(name, config, options) {
  return createDialKitController(name, config, options).values;
}
function createDialKitController(name, config, options) {
  const id = createUniqueId();
  const hasStableId = options?.id !== void 0;
  const panelId = options?.id ?? `dialkit-${id}`;
  const readValues = () => cloneDialValue(resolveDialValues(config, DialStore.getValues(panelId)));
  const [values, setValues] = createStore(readValues());
  if (!isServer) {
    onCleanup(DialStore.subscribe(panelId, () => {
      setValues(reconcile(untrack(readValues)));
    }));
    onCleanup(DialStore.subscribeActions(panelId, (action) => {
      options?.onAction?.(action);
    }));
  }
  let registered2 = false;
  let signature;
  createEffect(() => {
    const currentName = typeof name === "function" ? name() : name;
    const next = JSON.stringify([currentName, config, options?.shortcuts, options?.persist]);
    if (next === signature) return;
    signature = next;
    untrack(() => {
      const panelOptions = {
        retainOnUnmount: hasStableId,
        // 2.1's generated id, so data it saved for a panel without an id still loads.
        legacyId: `${currentName}-${id}`,
        persist: options?.persist,
        defaultCollapsed: options?.defaultCollapsed
      };
      if (registered2) {
        DialStore.updatePanel(panelId, currentName, config, options?.shortcuts, panelOptions);
      } else {
        registered2 = true;
        DialStore.registerPanel(panelId, currentName, config, options?.shortcuts, panelOptions);
      }
    });
  });
  onCleanup(() => {
    if (registered2) DialStore.unregisterPanel(panelId);
  });
  return {
    values: () => values,
    setOpen(open) {
      DialStore.setPanelOpen(panelId, open);
    },
    getOpen() {
      return DialStore.getPanelOpen(panelId);
    },
    setValue(path, value) {
      DialStore.updateValue(panelId, path, value);
    },
    setValues(nextValues) {
      DialStore.updateValues(panelId, flattenDialValueUpdates(config, nextValues));
    },
    resetValues() {
      DialStore.resetValues(panelId);
    },
    getValues() {
      return resolveDialValues(config, DialStore.getValues(panelId));
    }
  };
}

// src/solid/createDialTimeline.ts
import { createEffect as createEffect2, createMemo, createSignal, createUniqueId as createUniqueId2, onCleanup as onCleanup2, untrack as untrack2 } from "solid-js";
import { isServer as isServer2 } from "solid-js/web";

// src/store/TimelineStore.ts
function loopSpan(duration, loopStart) {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  if (!Number.isFinite(loopStart)) loopStart = 0;
  const start = Math.min(Math.max(0, loopStart), duration);
  return duration - start > 0 ? duration - start : duration;
}
function foldLoopTime(time, duration, loopStart = 0) {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) {
    return { time: 0, wraps: 0 };
  }
  if (time < duration) return { time, wraps: 0 };
  const span = loopSpan(duration, loopStart);
  const base = duration - span;
  const over = time - base;
  return { time: base + over % span, wraps: Math.floor(over / span) };
}
var TIMELINE_CLIP_COLORS = [
  "#E8E8E8"
  // neutral white — slightly off-white so the pure-white selection ring still reads
];
var EMPTY_TRANSPORT = Object.freeze({ time: 0, playing: false, duration: 0, wraps: 0 });
var TimelineStoreClass = class {
  constructor() {
    this.timelines = /* @__PURE__ */ new Map();
    this.transports = /* @__PURE__ */ new Map();
    this.scrubs = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Map();
    this.globalListeners = /* @__PURE__ */ new Set();
    this.registrationCounts = /* @__PURE__ */ new Map();
    this.listCache = null;
    this.rafId = null;
    this.lastTick = 0;
    this.tick = (now) => {
      this.rafId = null;
      const dt = Math.max(0, (now - this.lastTick) / 1e3);
      this.lastTick = now;
      for (const [id, transport] of this.transports) {
        if (!transport.playing) continue;
        const meta = this.timelines.get(id);
        const duration = meta?.duration ?? transport.duration;
        if (!Number.isFinite(duration) || duration <= 0) {
          this.transports.set(id, { time: 0, playing: false, duration: 0, wraps: 0 });
          this.notify(id);
          continue;
        }
        let time = transport.time + dt;
        let playing = true;
        let wraps = transport.wraps;
        if (time >= duration) {
          if (meta?.loop) {
            const folded = foldLoopTime(time, duration, meta.loopStart);
            time = folded.time;
            wraps += folded.wraps;
          } else {
            time = duration;
            playing = false;
          }
        }
        this.transports.set(id, { time, playing, duration, wraps });
        this.notify(id);
      }
      for (const transport of this.transports.values()) {
        if (transport.playing) {
          this.rafId ?? (this.rafId = window.requestAnimationFrame(this.tick));
          break;
        }
      }
    };
  }
  register(meta, options) {
    const existing = this.timelines.get(meta.id);
    if (existing && existing.name !== meta.name) {
      console.warn(
        `[dialkit] Timeline id "${meta.id}" is already registered by "${existing.name}"; "${meta.name}" will share and overwrite that transport.`
      );
    }
    this.registrationCounts.set(meta.id, (this.registrationCounts.get(meta.id) ?? 0) + 1);
    this.applyMeta(meta, options.autoplay);
  }
  update(meta) {
    if (!this.timelines.has(meta.id)) return;
    this.applyMeta(meta, false);
  }
  unregister(id) {
    const nextCount = (this.registrationCounts.get(id) ?? 1) - 1;
    if (nextCount > 0) {
      this.registrationCounts.set(id, nextCount);
      return;
    }
    this.registrationCounts.delete(id);
    this.timelines.delete(id);
    this.transports.delete(id);
    this.scrubs.delete(id);
    if (this.listeners.get(id)?.size === 0) this.listeners.delete(id);
    this.listCache = null;
    this.notifyGlobal();
  }
  play(id) {
    const transport = this.transports.get(id);
    if (!transport || transport.duration <= 0 || transport.playing) return;
    const scrub = this.scrubs.get(id);
    if (scrub) {
      scrub.resume = true;
      return;
    }
    const restart = transport.time >= transport.duration;
    this.transports.set(id, {
      ...transport,
      time: restart ? 0 : transport.time,
      wraps: restart ? 0 : transport.wraps,
      playing: true
    });
    this.notify(id);
    this.ensureLoop();
  }
  pause(id) {
    const scrub = this.scrubs.get(id);
    if (scrub) scrub.resume = false;
    const transport = this.transports.get(id);
    if (!transport || !transport.playing) return;
    this.transports.set(id, { ...transport, playing: false });
    this.notify(id);
  }
  replay(id) {
    const transport = this.transports.get(id);
    if (!transport || transport.duration <= 0) return;
    const scrub = this.scrubs.get(id);
    if (scrub) scrub.resume = true;
    this.transports.set(id, { ...transport, time: 0, wraps: 0, playing: !scrub });
    this.notify(id);
    if (!scrub) this.ensureLoop();
  }
  /**
   * A scrub owns the playhead until the returned function runs: playback stops,
   * and a host's play/pause/replay during it decide what happens afterwards
   * instead of fighting the gesture. Safe to call the returned function twice.
   */
  beginScrub(id) {
    let scrub = this.scrubs.get(id);
    if (!scrub) {
      const transport = this.transports.get(id);
      scrub = { holds: 0, resume: Boolean(transport?.playing) };
      if (transport?.playing) {
        this.transports.set(id, { ...transport, playing: false });
        this.notify(id);
      }
      this.scrubs.set(id, scrub);
    }
    const held = scrub;
    held.holds++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      if (--held.holds > 0 || this.scrubs.get(id) !== held) return;
      this.scrubs.delete(id);
      if (held.resume) this.play(id);
    };
  }
  seek(id, time) {
    const transport = this.transports.get(id);
    if (!transport || !Number.isFinite(time)) return;
    const clamped = Math.min(transport.duration, Math.max(0, time));
    this.transports.set(id, { ...transport, time: clamped, wraps: 0 });
    this.notify(id);
  }
  getTransport(id) {
    return this.transports.get(id) ?? EMPTY_TRANSPORT;
  }
  getTimeline(id) {
    return this.timelines.get(id);
  }
  getTimelines() {
    if (!this.listCache) {
      this.listCache = Array.from(this.timelines.values());
    }
    return this.listCache;
  }
  subscribe(id, listener) {
    if (!this.listeners.has(id)) {
      this.listeners.set(id, /* @__PURE__ */ new Set());
    }
    this.listeners.get(id).add(listener);
    return () => {
      const listeners = this.listeners.get(id);
      listeners?.delete(listener);
      if (listeners?.size === 0 && !this.timelines.has(id)) {
        this.listeners.delete(id);
      }
    };
  }
  subscribeGlobal(listener) {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }
  applyMeta(meta, autoplay) {
    const duration = Number.isFinite(meta.duration) ? Math.max(0, meta.duration) : 0;
    const loopStart = Number.isFinite(meta.loopStart) ? Math.min(duration, Math.max(0, meta.loopStart)) : 0;
    const safeMeta = { ...meta, duration, loopStart };
    const previous = this.timelines.get(meta.id);
    const existing = this.transports.get(meta.id);
    if (previous && existing && previous.name === meta.name && previous.duration === duration && previous.loop === meta.loop && previous.loopStart === loopStart && previous.clips === meta.clips) {
      return;
    }
    this.timelines.set(meta.id, safeMeta);
    if (existing) {
      const previousSpan = previous ? loopSpan(previous.duration, previous.loopStart) : 0;
      const span = loopSpan(duration, loopStart);
      this.transports.set(meta.id, {
        time: Math.min(existing.time, duration),
        playing: duration > 0 && existing.playing,
        duration,
        wraps: span > 0 && previousSpan > 0 ? existing.wraps * previousSpan / span : existing.wraps
      });
    } else {
      const playing = duration > 0 && autoplay;
      this.transports.set(meta.id, { time: 0, playing, duration, wraps: 0 });
      if (playing) this.ensureLoop();
    }
    this.listCache = null;
    this.notify(meta.id);
    this.notifyGlobal();
  }
  ensureLoop() {
    if (this.rafId !== null || typeof window === "undefined") return;
    this.lastTick = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }
  notify(id) {
    callListeners(this.listeners.get(id));
  }
  notifyGlobal() {
    callListeners(this.globalListeners);
  }
};
var TimelineStore = /* @__PURE__ */ pageSingleton("TimelineStore", () => new TimelineStoreClass());

// src/pointer-gesture.ts
function startPointerGesture(event, handle, handlers) {
  if (event.button !== 0) return null;
  const { pointerId } = event;
  try {
    handle?.setPointerCapture(pointerId);
  } catch {
  }
  let finished = false;
  const finish = (cancelled, last) => {
    if (finished) return;
    finished = true;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
    window.removeEventListener("keydown", onKey, true);
    try {
      if (handle?.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    } catch {
    }
    handlers.end?.(cancelled, last);
  };
  const onMove = (next) => {
    if (next.pointerId !== pointerId) return;
    next.preventDefault();
    handlers.move?.(next);
  };
  const onEnd = (next) => {
    if (next.pointerId === pointerId) finish(next.type === "pointercancel", next);
  };
  const onKey = (next) => {
    if (next.key !== "Escape") return;
    next.preventDefault();
    next.stopPropagation();
    finish(true);
  };
  window.addEventListener("pointermove", onMove, { passive: false });
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
  window.addEventListener("keydown", onKey, true);
  return (cancelled = true) => finish(cancelled);
}

// src/control-keyboard.ts
function sliderKeyValue(key, value, min, max, step, shift = false) {
  if (key === "Home") return min;
  if (key === "End") return max;
  const direction = ["ArrowRight", "ArrowUp", "PageUp"].includes(key) ? 1 : ["ArrowLeft", "ArrowDown", "PageDown"].includes(key) ? -1 : 0;
  if (!direction) return void 0;
  if (!(step > 0) || max <= min) return min;
  const amount = key.startsWith("Page") || shift ? 10 : 1;
  const position = (value - min) / step;
  const nextStep = direction > 0 ? Math.floor(position + 1e-9) + amount : Math.ceil(position - 1e-9) - amount;
  const next = min + nextStep * step;
  return Math.max(min, Math.min(max, Number(next.toPrecision(14))));
}
function handleSliderKey(event, value, min, max, step, change, edit) {
  if (event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey) return;
  const next = sliderKeyValue(event.key, value, min, max, step, event.shiftKey);
  if (next === void 0 && event.key !== "Enter") return;
  event.preventDefault();
  event.stopPropagation();
  if (next === void 0) edit();
  else change(next);
}
function activateOnKey(event, activate) {
  if (event.target !== event.currentTarget || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  activate();
}
function optionKeyIndex(key, index, count, wrap = false) {
  if (!count) return void 0;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const delta = ["ArrowRight", "ArrowDown"].includes(key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(key) ? -1 : 0;
  if (!delta) return void 0;
  return wrap ? (index + delta + count) % count : Math.max(0, Math.min(count - 1, index + delta));
}
function handleSegmentKey(event) {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  const group = event.currentTarget;
  const buttons = Array.from(group.querySelectorAll(".dialkit-segmented-button:not(:disabled)"));
  const next = optionKeyIndex(event.key, buttons.indexOf(event.target), buttons.length, true);
  if (next === void 0) return;
  event.preventDefault();
  event.stopPropagation();
  buttons[next].focus({ preventScroll: true });
  buttons[next].click();
}
var labelId = 0;
function labelSegmentedControl(group) {
  if (group.hasAttribute("aria-label") || group.hasAttribute("aria-labelledby")) return;
  const label = group.closest(".dialkit-labeled-control")?.querySelector(".dialkit-labeled-control-label");
  if (!label) {
    group.setAttribute("aria-label", "Options");
    return;
  }
  label.id || (label.id = `dialkit-segment-label-${++labelId}`);
  group.setAttribute("aria-labelledby", label.id);
}
function openDropdownOnKey(event, open) {
  if (!["ArrowDown", "ArrowUp"].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  event.stopPropagation();
  open();
}
function adjacentTabStop(trigger, backwards = false) {
  const candidates = Array.from(trigger.ownerDocument.querySelectorAll('a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]'));
  const stops = candidates.filter((el) => el === trigger || el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest('[inert], [aria-hidden="true"], .dialkit-select-dropdown, .dialkit-preset-dropdown, .dialkit-shortcuts-dropdown, .dialkit-color-popover'));
  const index = stops.indexOf(trigger);
  return index < 0 ? void 0 : stops[index + (backwards ? -1 : 1)];
}

// src/transition-math.ts
var DEFAULT_CLIP_BOUNCE = 0.2;
function round2(value) {
  return Math.round(value * 100) / 100;
}
function clamp2(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function isTransitionConfig(value) {
  return isSpringConfigValue(value) || isEasingConfigValue(value);
}
function springParams(spring) {
  if (isPhysicsSpring(spring)) {
    return {
      stiffness: spring.stiffness ?? SPRING_DEFAULTS.stiffness,
      damping: spring.damping ?? SPRING_DEFAULTS.damping,
      mass: spring.mass ?? SPRING_DEFAULTS.mass
    };
  }
  const visualDuration = Math.max(0.05, spring.visualDuration ?? SPRING_DEFAULTS.visualDuration);
  const bounce = spring.bounce ?? SPRING_DEFAULTS.bounce;
  const root = 2 * Math.PI / (visualDuration * 1.2);
  const stiffness = root * root;
  const damping = 2 * Math.min(1, Math.max(0.05, 1 - bounce)) * Math.sqrt(stiffness);
  return { stiffness, damping, mass: 1 };
}
function springProgress(t, { stiffness, damping, mass }) {
  if (t <= 0) return 0;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 0.9999) {
    const wd2 = w0 * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd2 * t) + zeta * w0 / wd2 * Math.sin(wd2 * t));
  }
  if (zeta < 1.0001) {
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  }
  const wd = w0 * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * w0 + wd;
  const r2 = -zeta * w0 - wd;
  return 1 + (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r1 - r2);
}
function springSettleDuration(params) {
  const w0 = Math.sqrt(params.stiffness / params.mass);
  const zeta = params.damping / (2 * Math.sqrt(params.stiffness * params.mass));
  const decay = zeta >= 1 ? zeta * w0 - w0 * Math.sqrt(Math.max(0, zeta * zeta - 1)) : zeta * w0;
  const duration = Math.log(200) / Math.max(decay, 1e-6);
  return round2(clamp2(duration, 0.05, 10));
}
function cubicBezierProgress(p, [x1, y1, x2, y2]) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const sampleX = (t2) => bezierAxis(t2, x1, x2);
  const sampleY = (t2) => bezierAxis(t2, y1, y2);
  let t = p;
  for (let i = 0; i < 8; i++) {
    const x = sampleX(t) - p;
    if (Math.abs(x) < 1e-5) return sampleY(t);
    const dx = bezierAxisDerivative(t, x1, x2);
    if (Math.abs(dx) < 1e-6) break;
    t -= x / dx;
  }
  let lo = 0;
  let hi = 1;
  t = p;
  while (hi - lo > 1e-5) {
    if (sampleX(t) < p) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return sampleY(t);
}
function bezierAxis(t, a1, a2) {
  return (1 - 3 * a2 + 3 * a1) * t * t * t + (3 * a2 - 6 * a1) * t * t + 3 * a1 * t;
}
function bezierAxisDerivative(t, a1, a2) {
  return 3 * (1 - 3 * a2 + 3 * a1) * t * t + 2 * (3 * a2 - 6 * a1) * t + 3 * a1;
}
function resolveClipTransition(raw, clipDuration) {
  const safeDuration = Math.max(0.05, clipDuration);
  if (raw.type === "easing") {
    return {
      transition: { ...raw, duration: safeDuration },
      duration: safeDuration,
      isPhysics: false
    };
  }
  if (isPhysicsSpring(raw)) {
    return {
      transition: raw,
      duration: springSettleDuration(springParams(raw)),
      isPhysics: true
    };
  }
  return {
    transition: { type: "spring", bounce: raw.bounce ?? DEFAULT_CLIP_BOUNCE, visualDuration: safeDuration },
    duration: safeDuration,
    isPhysics: false
  };
}

// src/timeline-core.ts
var CLIP_VALUE_STEP = 0.01;
var TIMELINE_MIN_CLIP_DURATION = 0.05;
var DEFAULT_STEP_DURATION = 0.3;
var DEFAULT_CLIP_TRANSITION = { type: "spring", bounce: DEFAULT_CLIP_BOUNCE };
var RESERVED_KEYS = /* @__PURE__ */ new Set(["time", "playing", "duration", "play", "pause", "replay", "seek"]);
function isClipConfig(value) {
  return isPlainObject(value) && Number.isFinite(value.at);
}
function isGroupConfig(value) {
  if (!isPlainObject(value) || "at" in value) return false;
  const entries = Object.values(value);
  return entries.length > 0 && entries.some(isClipConfig);
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonNegativeFinite(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}
function animatedDuration(value, fallback = DEFAULT_STEP_DURATION) {
  return Math.max(TIMELINE_MIN_CLIP_DURATION, nonNegativeFinite(value, fallback));
}
function transitionDefaultDuration(transition) {
  if (transition.type === "easing") return animatedDuration(transition.duration);
  if (isPhysicsSpring(transition)) {
    return animatedDuration(springSettleDuration(springParams(transition)));
  }
  if (transition.visualDuration !== void 0) return animatedDuration(transition.visualDuration);
  return animatedDuration(springSettleDuration(springParams(transition)));
}
function defaultStepDuration(step, inheritedTransition) {
  const curve = step.transition ?? inheritedTransition;
  if (curve && isPhysicsSpring(curve)) return transitionDefaultDuration(curve);
  if (step.duration !== void 0) return animatedDuration(step.duration);
  if (step.transition) return transitionDefaultDuration(step.transition);
  return DEFAULT_STEP_DURATION;
}
function defaultTrackDuration(track, inheritedTransition) {
  const curve = track.transition ?? inheritedTransition;
  if (track.steps?.length) {
    return track.steps.reduce((sum, step) => sum + defaultStepDuration(step, curve), 0);
  }
  if (curve && isPhysicsSpring(curve)) return transitionDefaultDuration(curve);
  if (track.duration !== void 0) return animatedDuration(track.duration);
  if (track.transition) return transitionDefaultDuration(track.transition);
  return DEFAULT_STEP_DURATION;
}
function defaultClipDuration(clip) {
  const defaultCurve = isTransitionConfig(clip.transition) ? clip.transition : DEFAULT_CLIP_TRANSITION;
  if (clip.props) {
    return Object.values(clip.props).reduce(
      (max, track) => Math.max(
        max,
        nonNegativeFinite(track.delay) + defaultTrackDuration(track, defaultCurve)
      ),
      0
    );
  }
  if (clip.steps?.length) {
    return clip.steps.reduce((sum, step) => sum + defaultStepDuration(step, defaultCurve), 0);
  }
  const animating = Boolean(clip.transition || clip.from || clip.to);
  if (!animating) return nonNegativeFinite(clip.duration);
  if (isPhysicsSpring(defaultCurve)) return transitionDefaultDuration(defaultCurve);
  if (clip.duration !== void 0) return animatedDuration(clip.duration);
  if (isTransitionConfig(clip.transition)) return transitionDefaultDuration(clip.transition);
  return clip.from || clip.to ? transitionDefaultDuration(DEFAULT_CLIP_TRANSITION) : 0;
}
function normalizeLoopMode(value) {
  if (value === true || value === "mirror" || value === "repeat") return "repeat";
  return "off";
}
function normalizeStoredTransition(transition, clipDuration) {
  if (transition.type === "easing") {
    return { ...transition, duration: clipDuration };
  }
  if (isPhysicsSpring(transition)) {
    return transition;
  }
  return { type: "spring", bounce: transition.bounce ?? DEFAULT_CLIP_BOUNCE };
}
function collectClipEntries(config) {
  const entries = [];
  for (const [key, value] of Object.entries(config)) {
    if (key === "duration") continue;
    if (RESERVED_KEYS.has(key)) {
      console.warn(`[dialkit] Timeline key "${key}" collides with a reserved key and was skipped.`);
      continue;
    }
    if (isClipConfig(value)) {
      entries.push({ path: key, childKey: key, clip: value });
    } else if (isGroupConfig(value)) {
      for (const [childKey, childClip] of Object.entries(value)) {
        if (isClipConfig(childClip)) {
          entries.push({ path: `${key}.${childKey}`, childKey, group: key, clip: childClip });
        } else {
          console.warn(
            `[dialkit] Timeline clip "${key}.${childKey}" is missing a numeric "at" and was skipped.`
          );
        }
      }
    } else {
      console.warn(
        `[dialkit] Timeline entry "${key}" is neither a clip (needs a numeric "at") nor a group of clips and was skipped.`
      );
    }
  }
  return entries;
}
function definedValues(values) {
  if (!values) return void 0;
  const result = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== void 0) result[key] = value;
  }
  return result;
}
function setDialPath(dialConfig, path, value) {
  const segments = path.split(".");
  let node = dialConfig;
  for (const segment of segments.slice(0, -1)) {
    node = node[segment] ?? (node[segment] = {});
  }
  node[segments[segments.length - 1]] = value;
}
function parseTimelineConfig(config) {
  const entries = collectClipEntries(config);
  let maxEnd = 0;
  for (const { clip } of entries) {
    maxEnd = Math.max(maxEnd, nonNegativeFinite(clip.at) + defaultClipDuration(clip));
  }
  const duration = typeof config.duration === "number" && Number.isFinite(config.duration) && config.duration > 0 ? config.duration : maxEnd > 0 ? Math.ceil(maxEnd * 100 - 1e-4) / 100 : 1;
  const dialConfig = {};
  const clips = [];
  const timingDial = (value) => [value, 0, Math.max(duration, value), CLIP_VALUE_STEP];
  entries.forEach(({ path, childKey, group, clip }, index) => {
    const raw = clip;
    if (raw.props && (raw.steps?.length || raw.from || raw.to)) {
      console.warn(
        `[dialkit] Timeline clip "${path}": "props" is mutually exclusive with from/to/steps \u2014 using "props".`
      );
    } else if (raw.steps?.length && raw.to) {
      console.warn(
        `[dialkit] Timeline clip "${path}": "to" is ignored when "steps" is present \u2014 each leg's "to" defines its targets.`
      );
    }
    const hasSteps = Boolean(clip.steps?.length) && !clip.props;
    const hasProps = Boolean(clip.props);
    const single = isTransitionConfig(clip.transition) ? clip.transition : void 0;
    const total = defaultClipDuration(clip);
    const defaultCurve = single ?? DEFAULT_CLIP_TRANSITION;
    const clipAt = nonNegativeFinite(clip.at);
    const clipDial = {
      at: timingDial(clipAt)
    };
    if (!hasSteps && !hasProps) {
      clipDial.duration = timingDial(total);
    }
    if (!hasSteps && !hasProps && (clip.transition || clip.from || clip.to)) {
      clipDial.transition = normalizeStoredTransition(defaultCurve, total);
    }
    let tracks;
    if (clip.props) {
      tracks = [];
      for (const [prop, track] of Object.entries(clip.props)) {
        if (TRACK_RESERVED.has(prop) || /^step\d+$/.test(prop)) {
          console.warn(`[dialkit] Timeline property "${prop}" collides with a clip field and was skipped.`);
          continue;
        }
        const trackDuration = defaultTrackDuration(track, defaultCurve);
        const trackCurve = track.transition ?? defaultCurve;
        const hasTrackSteps = Boolean(track.steps?.length);
        const trackDial = {
          delay: timingDial(nonNegativeFinite(track.delay))
        };
        if (!hasTrackSteps) {
          trackDial.duration = timingDial(trackDuration);
          trackDial.transition = normalizeStoredTransition(trackCurve, trackDuration);
        }
        const fromValue = track.from ?? (hasTrackSteps ? void 0 : track.to);
        if (hasTrackSteps && fromValue === void 0) {
          console.warn(
            `[dialkit] Timeline clip "${path}": track "${prop}" has steps but no "from" \u2014 declare its starting value.`
          );
        }
        if (fromValue !== void 0) {
          trackDial.from = scalarDial(prop, fromValue, hasTrackSteps ? track.steps[0]?.to : track.to);
        }
        if (!hasTrackSteps && track.to !== void 0) {
          trackDial.to = scalarDial(prop, track.to, fromValue);
        }
        let trackStepKeys;
        if (hasTrackSteps) {
          trackStepKeys = [];
          let previous = fromValue;
          track.steps.forEach((step, stepIndex) => {
            const stepKey = `step${stepIndex + 1}`;
            trackStepKeys.push(stepKey);
            const stepDuration = defaultStepDuration(step, trackCurve);
            const stepDial = {
              duration: timingDial(stepDuration),
              transition: normalizeStoredTransition(step.transition ?? trackCurve, stepDuration)
            };
            if (step.to !== void 0) {
              stepDial.to = scalarDial(prop, step.to, previous);
              previous = step.to;
            }
            trackDial[stepKey] = stepDial;
          });
        }
        clipDial[prop] = trackDial;
        tracks.push({ prop, stepKeys: trackStepKeys });
      }
    }
    if (clip.from && !hasProps) {
      clipDial.from = withFromToRanges(
        clip.from,
        hasSteps ? definedValues(clip.steps[0]?.to) : clip.to
      );
    }
    if (!hasSteps && !hasProps && clip.to) {
      clipDial.to = withFromToRanges(clip.to, clip.from);
    }
    let stepKeys;
    if (hasSteps) {
      stepKeys = [];
      let running = clip.from;
      clip.steps.forEach((step, stepIndex) => {
        const stepKey = `step${stepIndex + 1}`;
        stepKeys.push(stepKey);
        const stepDuration = defaultStepDuration(step, defaultCurve);
        const stepDial = {
          duration: timingDial(stepDuration),
          transition: normalizeStoredTransition(step.transition ?? defaultCurve, stepDuration)
        };
        const stepTo = definedValues(step.to);
        if (stepTo) {
          for (const prop of Object.keys(stepTo)) {
            if (!running || !(prop in running)) {
              console.warn(
                `[dialkit] Timeline clip "${path}": property "${prop}" first animates in step ${stepIndex + 1} with no starting value \u2014 declare it in "from".`
              );
            }
          }
          stepDial.to = withFromToRanges(stepTo, running);
        }
        clipDial[stepKey] = stepDial;
        running = { ...running ?? {}, ...stepTo ?? {} };
      });
    }
    setDialPath(dialConfig, path, clipDial);
    clips.push({
      key: path,
      label: formatLabel(childKey),
      color: TIMELINE_CLIP_COLORS[index % TIMELINE_CLIP_COLORS.length],
      loop: normalizeLoopMode(clip.loop),
      group,
      stepKeys,
      tracks
    });
  });
  return { duration, dialConfig, clips };
}
var TRACK_RESERVED = /* @__PURE__ */ new Set(["at", "duration", "loop", "from", "to", "transition", "delay"]);
function scalarDial(prop, value, counterpart) {
  const record = withFromToRanges(
    { [prop]: value },
    counterpart === void 0 ? void 0 : { [prop]: counterpart }
  );
  return record[prop];
}
var FROM_TO_RANGE_PRESETS = [
  [/^(x|y|z|tx|ty|offsetx|offsety|translatex|translatey)$/i, { min: -100, max: 100, step: 1 }],
  [/rotat|angle|skew/i, { min: -180, max: 180, step: 1 }],
  [/^scale/i, { min: 0, max: 2, step: 0.01 }],
  [/opacity|alpha/i, { min: 0, max: 1, step: 0.01 }],
  [/blur|radius|spread/i, { min: 0, max: 100, step: 1 }]
];
function inferFromToRange(key, value, counterpart) {
  const lo = Math.min(value, counterpart ?? value);
  const hi = Math.max(value, counterpart ?? value);
  const preset = FROM_TO_RANGE_PRESETS.find(([pattern]) => pattern.test(key))?.[1];
  if (preset) {
    return [value, Math.min(preset.min, lo), Math.max(preset.max, hi), preset.step];
  }
  if (lo >= 0 && hi <= 1) {
    return [value, 0, 1, 0.01];
  }
  const extent = Math.max(Math.abs(lo), Math.abs(hi), 1);
  const min = lo < 0 ? -extent * 2 : 0;
  const max = Math.max(extent * 2, hi);
  return [value, min, max, inferStep(min, max)];
}
function withFromToRanges(config, counterpart) {
  const result = {};
  for (const [key, value] of Object.entries(config)) {
    const other = counterpart?.[key];
    if (typeof value === "number") {
      result[key] = inferFromToRange(key, value, typeof other === "number" ? other : void 0);
    } else if (isPlainObject(value) && !("type" in value)) {
      result[key] = withFromToRanges(
        value,
        isPlainObject(other) && !("type" in other) ? other : void 0
      );
    } else {
      result[key] = value;
    }
  }
  return result;
}
function curveStatic(transition, duration) {
  if (!transition) return { duration };
  if (transition.type === "easing") return { duration, ease: transition.ease };
  const spring = springParams(transition);
  return { duration, spring, settle: springSettleDuration(spring) };
}
function sampleCurve(curve, elapsed) {
  if (elapsed <= 0) return 0;
  if (curve.spring) {
    if (curve.settle !== void 0 && elapsed >= curve.settle) return 1;
    return springProgress(elapsed, curve.spring);
  }
  if (curve.ease) {
    return cubicBezierProgress(clamp2(curve.duration > 0 ? elapsed / curve.duration : 1, 0, 1), curve.ease);
  }
  return curve.duration > 0 ? Math.min(1, elapsed / curve.duration) : 1;
}
function resolvedAtPath(resolved, path) {
  let node = resolved;
  for (const segment of path.split(".")) {
    node = isPlainObject(node) ? node[segment] : void 0;
  }
  return isPlainObject(node) ? node : {};
}
function computeStaticClips(parsed, flatValues) {
  const resolved = resolveDialValues(parsed.dialConfig, flatValues);
  return parsed.clips.map(
    (clip) => buildClipStatic(resolvedAtPath(resolved, clip.key), clip, parsed.duration)
  );
}
function computeStaticTimeline(parsed, flatValues) {
  let clips = computeStaticClips(parsed, flatValues);
  const maxEnd = clips.reduce(
    (end, clip) => Math.max(end, clip.at + clip.duration),
    parsed.duration
  );
  const duration = maxEnd > parsed.duration ? Math.ceil(maxEnd * 100 - 1e-4) / 100 : parsed.duration;
  if (duration !== parsed.duration) {
    clips = clips.map(
      (clip) => clip.loop === "repeat" ? { ...clip, end: duration } : clip
    );
  }
  return { duration, clips };
}
function computeClipStaticFromValues(values, clip, timelineDuration) {
  return buildClipStatic(unflattenClipValues(values, clip.key), clip, timelineDuration);
}
function buildClipStatic(clipResolved, clip, timelineDuration) {
  {
    const at = typeof clipResolved.at === "number" ? clipResolved.at : 0;
    const from2 = isPlainObject(clipResolved.from) ? clipResolved.from : void 0;
    const single = isTransitionConfig(clipResolved.transition) ? clipResolved.transition : void 0;
    const staticClip = {
      key: clip.key,
      childKey: clip.group ? clip.key.slice(clip.group.length + 1) : clip.key,
      group: clip.group,
      at,
      duration: 0,
      loop: "off",
      end: 0,
      isPhysics: false,
      from: from2,
      tracks: [],
      explicitSteps: Boolean(clip.stepKeys?.length)
    };
    if (clip.tracks?.length) {
      const tracks = clip.tracks.map(({ prop, stepKeys }) => {
        const trackResolved = isPlainObject(clipResolved[prop]) ? clipResolved[prop] : {};
        const delay = typeof trackResolved.delay === "number" ? trackResolved.delay : 0;
        const fromValue = trackResolved.from;
        let steps;
        let trackDuration = 0;
        if (stepKeys?.length) {
          let running = fromValue;
          steps = stepKeys.map((stepKey) => {
            const stepResolved = isPlainObject(trackResolved[stepKey]) ? trackResolved[stepKey] : {};
            const storedDuration = typeof stepResolved.duration === "number" ? stepResolved.duration : 0;
            const raw = isTransitionConfig(stepResolved.transition) ? stepResolved.transition : void 0;
            const effective = raw ? resolveClipTransition(raw, storedDuration) : { transition: void 0, duration: storedDuration, isPhysics: false };
            const toValue = stepResolved.to;
            const step = {
              key: stepKey,
              offset: trackDuration,
              duration: effective.duration,
              isPhysics: effective.isPhysics,
              start: running === void 0 ? {} : { [prop]: running },
              to: toValue === void 0 ? {} : { [prop]: toValue },
              curve: curveStatic(effective.transition, effective.duration)
            };
            if (toValue !== void 0) running = toValue;
            trackDuration += effective.duration;
            return step;
          });
        } else {
          const storedDuration = typeof trackResolved.duration === "number" ? trackResolved.duration : 0;
          const raw = isTransitionConfig(trackResolved.transition) ? trackResolved.transition : void 0;
          const effective = raw ? resolveClipTransition(raw, storedDuration) : { transition: void 0, duration: storedDuration, isPhysics: false };
          const toValue = trackResolved.to;
          trackDuration = effective.duration;
          steps = [
            {
              key: null,
              offset: 0,
              duration: effective.duration,
              isPhysics: effective.isPhysics,
              start: fromValue === void 0 ? {} : { [prop]: fromValue },
              to: toValue === void 0 ? {} : { [prop]: toValue },
              curve: curveStatic(effective.transition, effective.duration)
            }
          ];
        }
        return { prop, delay, duration: trackDuration, steps };
      });
      staticClip.tracks = tracks;
      staticClip.props = tracks.map((track) => track.prop);
      staticClip.duration = tracks.reduce((max, track) => Math.max(max, track.delay + track.duration), 0);
      staticClip.from = Object.fromEntries(
        tracks.map((track) => [track.prop, track.steps[0].start[track.prop]])
      );
      staticClip.to = Object.fromEntries(
        tracks.map((track) => {
          const last = track.steps[track.steps.length - 1];
          return [track.prop, last.to[track.prop] ?? last.start[track.prop]];
        })
      );
      staticClip.loop = staticClip.duration > 0 ? clip.loop : "off";
      staticClip.end = staticClip.loop === "off" ? staticClip.at + staticClip.duration : timelineDuration;
      return staticClip;
    }
    if (clip.stepKeys?.length) {
      let running = { ...from2 ?? {} };
      let offset = 0;
      const steps = clip.stepKeys.map((stepKey) => {
        const stepResolved = isPlainObject(clipResolved[stepKey]) ? clipResolved[stepKey] : {};
        const storedDuration = typeof stepResolved.duration === "number" ? stepResolved.duration : 0;
        const raw = isTransitionConfig(stepResolved.transition) ? stepResolved.transition : void 0;
        const effective = raw ? resolveClipTransition(raw, storedDuration) : { transition: void 0, duration: storedDuration, isPhysics: false };
        const to = isPlainObject(stepResolved.to) ? stepResolved.to : {};
        const step = {
          key: stepKey,
          offset,
          duration: effective.duration,
          isPhysics: effective.isPhysics,
          start: running,
          to,
          curve: curveStatic(effective.transition, effective.duration)
        };
        running = { ...running, ...to };
        offset += effective.duration;
        return step;
      });
      staticClip.tracks = [{ delay: 0, duration: offset, steps }];
      staticClip.duration = offset;
      staticClip.to = running;
    } else {
      const storedDuration = typeof clipResolved.duration === "number" ? clipResolved.duration : 0;
      const to = isPlainObject(clipResolved.to) ? clipResolved.to : void 0;
      if (single) {
        const effective = resolveClipTransition(single, storedDuration);
        staticClip.duration = effective.duration;
        staticClip.isPhysics = effective.isPhysics;
        staticClip.transition = effective.transition;
        staticClip.css = transitionToCss(effective.transition);
        staticClip.to = to;
        if (from2 && to) {
          staticClip.tracks = [
            {
              delay: 0,
              duration: effective.duration,
              steps: [
                {
                  key: null,
                  offset: 0,
                  duration: effective.duration,
                  isPhysics: effective.isPhysics,
                  start: from2,
                  to,
                  curve: curveStatic(effective.transition, effective.duration)
                }
              ]
            }
          ];
        }
      } else {
        staticClip.duration = storedDuration;
        staticClip.to = to;
        if (from2 && to) {
          const base = resolveClipTransition(DEFAULT_CLIP_TRANSITION, storedDuration);
          staticClip.duration = base.duration;
          staticClip.tracks = [
            {
              delay: 0,
              duration: base.duration,
              steps: [
                {
                  key: null,
                  offset: 0,
                  duration: base.duration,
                  isPhysics: false,
                  start: from2,
                  to,
                  curve: curveStatic(base.transition, base.duration)
                }
              ]
            }
          ];
        }
      }
    }
    if (staticClip.tracks.length) {
      const props = new Set(Object.keys(from2 ?? {}));
      for (const track of staticClip.tracks) {
        for (const step of track.steps) {
          for (const prop of Object.keys(step.to)) props.add(prop);
        }
      }
      staticClip.props = Array.from(props);
    }
    staticClip.loop = staticClip.duration > 0 ? clip.loop : "off";
    staticClip.end = staticClip.loop === "off" ? staticClip.at + staticClip.duration : timelineDuration;
    return staticClip;
  }
}
function stepAtPosition(steps, pos) {
  for (const step of steps) {
    if (pos < step.offset + step.duration) return step;
  }
  return steps[steps.length - 1];
}
function evalPropAtPos(steps, prop, pos) {
  const step = stepAtPosition(steps, pos);
  const within = Math.max(0, pos - step.offset);
  if (prop in step.to) {
    const eased = sampleCurve(step.curve, within);
    return interpolateResolved(step.start[prop], step.to[prop], eased);
  }
  return step.start[prop];
}
function computeClipState(clip, time, cycleTime = time) {
  const total = clip.duration;
  const looping = clip.loop === "repeat" && total > 0;
  const started = time >= clip.at || looping && cycleTime > time;
  const done = time >= clip.end;
  const elapsed = time - clip.at;
  const phaseElapsed = looping ? cycleTime - clip.at : elapsed;
  const fold = (e) => looping ? e % total : e;
  const basePos = started ? fold(Math.max(0, phaseElapsed)) : 0;
  const progress = total > 0 ? clamp2(basePos / total, 0, 1) : started ? 1 : 0;
  let current2;
  let stepIndex = 0;
  if (clip.tracks.length && clip.props?.length) {
    current2 = {};
    for (const track of clip.tracks) {
      const props = track.prop !== void 0 ? [track.prop] : clip.props;
      for (const prop of props) {
        const startValue = track.steps[0]?.start[prop];
        if (!started) {
          if (startValue !== void 0) current2[prop] = startValue;
          continue;
        }
        const phase = phaseElapsed - track.delay;
        if (phase <= 0) {
          if (startValue !== void 0) current2[prop] = startValue;
          continue;
        }
        const pos = looping && track.duration > 0 ? phase % track.duration : phase;
        const value = evalPropAtPos(track.steps, prop, pos);
        if (value !== void 0) current2[prop] = value;
      }
    }
    const shared = clip.tracks[0];
    if (started && clip.explicitSteps && shared.prop === void 0) {
      stepIndex = shared.steps.indexOf(stepAtPosition(shared.steps, basePos));
    }
  }
  return {
    at: clip.at,
    duration: clip.duration,
    loop: clip.loop,
    started,
    active: started && !done,
    done,
    progress,
    step: clip.explicitSteps ? stepIndex : void 0,
    from: clip.from,
    to: clip.to,
    animate: started ? clip.to : clip.from,
    transition: clip.transition,
    css: clip.css,
    current: current2
  };
}
function interpolateResolved(from2, to, p) {
  if (typeof from2 === "number" && typeof to === "number") {
    return from2 + (to - from2) * p;
  }
  if (typeof from2 === "string" && typeof to === "string") {
    const mixed = mixHexColors(from2, to, p);
    if (mixed) return mixed;
  }
  if (isPlainObject(from2) && isPlainObject(to)) {
    const result = {};
    for (const key of Object.keys(from2)) {
      result[key] = key in to ? interpolateResolved(from2[key], to[key], p) : from2[key];
    }
    for (const key of Object.keys(to)) {
      if (!(key in from2)) result[key] = to[key];
    }
    return result;
  }
  return p < 0.5 ? from2 : to;
}
function parseHex(hex) {
  if (!isHexColor(hex)) return null;
  let h = hex.slice(1);
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
    h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255
  ];
}
function mixHexColors(a, b, p) {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return null;
  const t = clamp2(p, 0, 1);
  const mixed = ca.map((v, i) => Math.round(v + (cb[i] - v) * t));
  const hex = (n) => n.toString(16).padStart(2, "0");
  const rgb = `#${hex(mixed[0])}${hex(mixed[1])}${hex(mixed[2])}`;
  return mixed[3] === 255 ? rgb : `${rgb}${hex(mixed[3])}`;
}
function transitionToCss(transition) {
  if (!transition) return void 0;
  if (transition.type === "easing") {
    return {
      transitionDuration: `${round2(transition.duration)}s`,
      transitionTimingFunction: `cubic-bezier(${transition.ease.map((v) => round2(v)).join(", ")})`
    };
  }
  const params = springParams(transition);
  const dampingRatio = params.damping / (2 * Math.sqrt(params.stiffness * params.mass));
  const duration = transition.visualDuration ?? springSettleDuration(params);
  const bounce = transition.bounce ?? Math.max(0, round2(1 - dampingRatio));
  return {
    transitionDuration: `${round2(duration)}s`,
    transitionTimingFunction: bounce > 0.05 ? `cubic-bezier(0.34, ${round2(1.2 + bounce)}, 0.64, 1)` : "cubic-bezier(0.25, 0.6, 0.35, 1)"
  };
}
function timelinePopoverDisplayValues(values, clipKey, stepKeys, stepKey) {
  const display = { ...values };
  const swap = (path, duration) => {
    const raw = display[path];
    if (isTransitionConfig(raw)) display[path] = resolveClipTransition(raw, duration).transition;
  };
  if (stepKey) {
    swap(`${clipKey}.${stepKey}.transition`, numberValue(values[`${clipKey}.${stepKey}.duration`]));
    return display;
  }
  const cycle = stepKeys?.length ? stepKeys.reduce((sum, sk) => sum + numberValue(values[`${clipKey}.${sk}.duration`]), 0) : numberValue(values[`${clipKey}.duration`]);
  swap(`${clipKey}.transition`, cycle);
  return display;
}
function numberValue(value) {
  return typeof value === "number" ? value : 0;
}
function unflattenClipValues(values, clipKey) {
  const prefix = `${clipKey}.`;
  const result = {};
  const entries = Object.entries(values).filter(([path]) => path.startsWith(prefix)).map(([path, value]) => ({ segments: path.slice(prefix.length).split("."), value })).sort((a, b) => a.segments.length - b.segments.length);
  for (const { segments, value } of entries) {
    let node = result;
    for (let i = 0; i < segments.length - 1; i++) {
      const existing = node[segments[i]];
      node = isPlainObject(existing) ? existing : node[segments[i]] = {};
    }
    node[segments[segments.length - 1]] = cloneDialValue(value);
  }
  return result;
}
function clampTrackDelay(delay, at, trackDuration, timelineDuration) {
  return clamp2(round2(delay), 0, Math.max(0, round2(timelineDuration - at - trackDuration)));
}
var TIMELINE_WHEEL_ZOOM_DISTANCE = 240;
var WHEEL_LINE_HEIGHT_PX = 16;
function isTimelineWheelZoom(event) {
  return event.metaKey || event.ctrlKey;
}
function zoomTimelineFromWheel(event, lane, view) {
  const { duration, maxZoom, zoom, viewStart } = view;
  if (duration <= 0 || lane.width <= 0) return null;
  const rawDelta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
  const delta = event.deltaMode === 1 ? rawDelta * WHEEL_LINE_HEIGHT_PX : rawDelta;
  if (delta === 0) return null;
  const visibleDuration = duration / zoom;
  const ratio = clamp2((event.clientX - lane.left) / lane.width, 0, 1);
  const anchorTime = viewStart + ratio * visibleDuration;
  const nextZoom = clamp2(zoom * Math.exp(delta / TIMELINE_WHEEL_ZOOM_DISTANCE), 1, Math.max(1, maxZoom));
  const nextVisibleDuration = duration / nextZoom;
  const nextViewStart = clamp2(anchorTime - ratio * nextVisibleDuration, 0, Math.max(0, duration - nextVisibleDuration));
  if (nextZoom === zoom && nextViewStart === viewStart) return null;
  return { zoom: nextZoom, viewStart: nextViewStart };
}
function clampClipMove(at, duration, timelineDuration) {
  return clamp2(round2(at), 0, Math.max(0, timelineDuration - duration));
}
function clampClipResizeEnd(duration, at, timelineDuration) {
  return clamp2(round2(duration), TIMELINE_MIN_CLIP_DURATION, Math.max(TIMELINE_MIN_CLIP_DURATION, timelineDuration - at));
}
function clampClipResizeStart(newAt, at, duration) {
  const clampedAt = clamp2(round2(newAt), 0, Math.max(0, at + duration - TIMELINE_MIN_CLIP_DURATION));
  return { at: clampedAt, duration: Math.max(TIMELINE_MIN_CLIP_DURATION, round2(at + duration - clampedAt)) };
}
function clampStepResize(duration, at, otherStepsTotal, timelineDuration) {
  const max = Math.max(TIMELINE_MIN_CLIP_DURATION, timelineDuration - at - otherStepsTotal);
  return clamp2(round2(duration), TIMELINE_MIN_CLIP_DURATION, max);
}
function normalizeTimelineValuesForCopy(values, clips) {
  const normalized = { ...values };
  const normalizeTransitionAt = (transitionPath, durationPath) => {
    const raw = normalized[transitionPath];
    if (!isTransitionConfig(raw)) return;
    if (isPhysicsSpring(raw)) {
      normalized[durationPath] = transitionDefaultDuration(raw);
    }
    normalized[transitionPath] = normalizeStoredTransition(
      raw,
      numberValue(normalized[durationPath])
    );
  };
  for (const clip of clips) {
    for (const stepKey of clip.stepKeys ?? []) {
      normalizeTransitionAt(
        `${clip.key}.${stepKey}.transition`,
        `${clip.key}.${stepKey}.duration`
      );
    }
    normalizeTransitionAt(`${clip.key}.transition`, `${clip.key}.duration`);
    for (const track of clip.tracks ?? []) {
      const trackKey = `${clip.key}.${track.prop}`;
      for (const stepKey of track.stepKeys ?? []) {
        normalizeTransitionAt(
          `${trackKey}.${stepKey}.transition`,
          `${trackKey}.${stepKey}.duration`
        );
      }
      normalizeTransitionAt(`${trackKey}.transition`, `${trackKey}.duration`);
      if (normalized[`${trackKey}.delay`] === 0) {
        delete normalized[`${trackKey}.delay`];
      }
    }
    delete normalized[`${clip.key}.loop`];
  }
  return normalized;
}
function formatClock(time, tenths = false) {
  const safe = Math.max(0, time);
  const minutes = Math.floor(safe / 60);
  const seconds = safe - minutes * 60;
  const secondsText = tenths ? seconds.toFixed(1).padStart(4, "0") : String(Math.floor(seconds)).padStart(2, "0");
  return `${String(minutes).padStart(2, "0")}:${secondsText}`;
}
function formatRulerSeconds(time, step) {
  if (step >= 1 && Number.isInteger(time)) return formatClock(time);
  const decimals = Math.min(3, Math.max(1, Math.ceil(-Math.log10(step))));
  return `${time.toFixed(decimals)}s`;
}
function formatSeconds(value) {
  return `${round2(value)}s`;
}
function formatStepLabel(stepKey) {
  const match = /^step(\d+)$/.exec(stepKey);
  return match ? `Step ${match[1]}` : formatLabel(stepKey);
}

// src/timeline/adapter.ts
function resolveTimelineLoop(loop) {
  if (typeof loop === "object" && loop !== null) {
    return {
      enabled: true,
      start: Number.isFinite(loop.from) ? Math.max(0, loop.from) : 0
    };
  }
  return { enabled: Boolean(loop), start: 0 };
}
function buildTimelineMeta(id, name, duration, parsed, loop) {
  const resolvedLoop = resolveTimelineLoop(loop);
  return {
    id,
    name,
    duration,
    loop: resolvedLoop.enabled,
    loopStart: resolvedLoop.start,
    clips: parsed.clips
  };
}
function buildTimelineValues(staticClips, transport, timelineDuration, loopStart, actions) {
  var _a;
  const time = Math.min(transport.time, timelineDuration);
  const result = {
    time,
    playing: transport.playing,
    duration: timelineDuration,
    ...actions
  };
  const span = loopSpan(timelineDuration, loopStart);
  const cycleTime = (span > 0 ? transport.wraps * span : 0) + time;
  for (const clip of staticClips) {
    const state = computeClipState(clip, time, cycleTime);
    if (clip.group) {
      const bucket = result[_a = clip.group] ?? (result[_a] = {});
      bucket[clip.childKey] = state;
    } else {
      result[clip.key] = state;
    }
  }
  return result;
}
function startScrubGesture(id, event, handle, seek, onEnd) {
  let endScrub = () => {
  };
  const stop = startPointerGesture(event, handle, {
    move: (next) => seek(next.clientX),
    end: () => {
      endScrub();
      onEnd?.();
    }
  });
  if (!stop) return null;
  endScrub = TimelineStore.beginScrub(id);
  seek(event.clientX);
  return stop;
}
function wheelTimeline(event, options) {
  if (isTimelineWheelZoom(event)) {
    event.preventDefault();
    event.stopPropagation();
    const rect = options.lane?.getBoundingClientRect();
    if (!rect) return;
    const next = zoomTimelineFromWheel(event, rect, options);
    if (next) options.setView(next);
    return;
  }
  const { scroller } = options;
  if (!scroller || options.zoom <= 1) return;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.shiftKey ? event.deltaY : 0;
  if (delta === 0) return;
  event.preventDefault();
  scroller.scrollLeft += delta;
}
var PLAYHEAD_KEY_STEP = 1e-3;
var PLAYHEAD_SHIFT_KEY_STEP = 0.1;
function isTimeInView(time, start, end, pxPerSecond) {
  const slack = pxPerSecond > 0 ? 1 / pxPerSecond : 0;
  return time >= start - slack && time <= end + slack;
}
function seekFromKey(id, event, view) {
  const { time, duration } = TimelineStore.getTransport(id);
  const step = event.shiftKey ? PLAYHEAD_SHIFT_KEY_STEP : PLAYHEAD_KEY_STEP;
  const next = event.key === "Home" ? 0 : event.key === "End" ? duration : event.key === "ArrowLeft" ? time - step : event.key === "ArrowRight" ? time + step : void 0;
  if (next === void 0) return;
  event.preventDefault();
  const target = clamp2(next, 0, duration);
  if (!isTimeInView(target, view.start, view.end, view.pxPerSecond)) view.reveal(target);
  TimelineStore.seek(id, target);
}
var MIN_DOCK_MAX_HEIGHT = 120;
var DOCK_KEY_STEP_PX = 20;
function clampDockHeight(height) {
  return clamp2(height, MIN_DOCK_MAX_HEIGHT, Math.max(MIN_DOCK_MAX_HEIGHT, window.innerHeight - 24));
}
function resizeDockFromKey(dock, event, setHeight) {
  if (!dock || event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  event.preventDefault();
  const step = event.key === "ArrowUp" ? DOCK_KEY_STEP_PX : -DOCK_KEY_STEP_PX;
  setHeight(clampDockHeight(dock.getBoundingClientRect().height + step));
}
function pressClipFromKey(event, press) {
  activateOnKey(event, () => {
    if (!event.repeat) press();
  });
}
var CLIP_DRAG_THRESHOLD_PX = 3;
function startClipDrag(event, bar, options) {
  const { timelineId: id, clipKey, at, duration, steps, fixedDuration, baseAt = 0, delayMode = false } = options;
  const target = event.target;
  const boundary = target.dataset?.boundary;
  const edge = fixedDuration ? void 0 : target.dataset?.edge;
  const mode = boundary !== void 0 ? "boundary" : edge ?? "move";
  const boundaryIndex = Number(boundary ?? 0);
  const stepDurations = steps?.map((step) => step.duration);
  const clickEl = target.closest?.("[data-step]") ?? null;
  const pointerX = event.clientX;
  const originals = {};
  let moved = false;
  const write = (updates) => {
    for (const path of Object.keys(updates)) {
      if (path in originals) continue;
      const original = DialStore.getValue(id, path);
      if (original !== void 0) originals[path] = original;
    }
    DialStore.updateValues(id, updates);
  };
  const startPath = delayMode ? `${clipKey}.delay` : `${clipKey}.at`;
  const startValue = (nextAt) => delayMode ? Math.max(0, nextAt - baseAt) : nextAt;
  return startPointerGesture(event, bar, {
    move(next) {
      const { pxPerSecond, timelineDuration } = options.getScale();
      if (pxPerSecond <= 0) return;
      const dx = next.clientX - pointerX;
      if (!moved) {
        if (Math.abs(dx) <= CLIP_DRAG_THRESHOLD_PX) return;
        moved = true;
        options.onDragStart?.();
      }
      const dt = dx / pxPerSecond;
      if (mode === "boundary" && steps && stepDurations) {
        const others = stepDurations.reduce((sum, value, index) => index === boundaryIndex ? sum : sum + value, 0);
        write({
          [`${clipKey}.${steps[boundaryIndex].key ?? ""}.duration`]: clampStepResize(stepDurations[boundaryIndex] + dt, at, others, timelineDuration)
        });
      } else if (mode === "move") {
        write(delayMode ? { [startPath]: clampTrackDelay(at + dt - baseAt, baseAt, duration, timelineDuration) } : { [startPath]: clampClipMove(at + dt, duration, timelineDuration) });
      } else if (mode === "end") {
        write({ [`${clipKey}.duration`]: clampClipResizeEnd(duration + dt, at, timelineDuration) });
      } else if (steps && stepDurations) {
        const clamped = clampClipResizeStart(Math.max(at + dt, Math.max(baseAt, 0)), at, stepDurations[0]);
        write({
          [startPath]: startValue(clamped.at),
          [`${clipKey}.${steps[0].key ?? ""}.duration`]: clamped.duration
        });
      } else {
        const clamped = clampClipResizeStart(Math.max(at + dt, Math.max(baseAt, 0)), at, duration);
        write({ [startPath]: startValue(clamped.at), [`${clipKey}.duration`]: clamped.duration });
      }
    },
    end(cancelled, last) {
      if (cancelled && moved) DialStore.updateValues(id, originals);
      options.onEnd?.();
      if (!cancelled && !moved && last) options.onClick?.(clickEl?.dataset?.step, clickEl ?? bar);
    }
  });
}

// src/store/TimelineUiStore.ts
var TimelineUiStoreClass = class {
  constructor() {
    this.visible = true;
    this.initialized = false;
    this.controllers = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
  }
  getVisible() {
    for (const controller of this.controllers.values()) {
      if (controller.visible !== void 0) return controller.visible;
    }
    return this.visible;
  }
  /** Whether a dock is mounted to show the timelines. */
  hasDock() {
    return this.controllers.size > 0;
  }
  registerController(id, controller) {
    if (this.controllers.size > 0) {
      warnOnce("More than one DialTimeline is mounted. One dock shows every registered timeline.");
    }
    if (!this.initialized) {
      this.visible = controller.defaultVisible;
      this.initialized = true;
    }
    this.controllers.set(id, controller);
    this.notify();
    return () => {
      this.controllers.delete(id);
      if (this.controllers.size === 0) this.initialized = false;
      this.notify();
    };
  }
  updateController(id, controller) {
    if (!this.controllers.has(id)) return;
    const previous = this.getVisible();
    this.controllers.set(id, controller);
    if (previous !== this.getVisible()) this.notify();
  }
  requestVisible(visible) {
    const current2 = this.getVisible();
    if (current2 === visible) return;
    const controlled = Array.from(this.controllers.values()).filter(
      (controller) => controller.visible !== void 0
    );
    if (controlled.length > 0) {
      controlled.forEach((controller) => controller.onVisibilityChange?.(visible));
      return;
    }
    this.visible = visible;
    this.controllers.forEach((controller) => controller.onVisibilityChange?.(visible));
    this.notify();
  }
  toggle() {
    this.requestVisible(!this.getVisible());
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  notify() {
    callListeners(this.listeners);
  }
};
var TimelineUiStore = /* @__PURE__ */ pageSingleton("TimelineUiStore", () => new TimelineUiStoreClass());

// src/copy-instruction.ts
function buildCopyInstruction(hookName, panelName, values) {
  const jsonStr = JSON.stringify(values, null, 2);
  if (hookName === "useDialTimeline" || hookName === "createDialTimeline") {
    return `Update the ${hookName} configuration for "${panelName}" with these values:

\`\`\`json
${jsonStr}
\`\`\`

Apply these values as the new defaults in the ${hookName} call. Keep the existing \`clip.current\` bindings while this timeline is being authored; do not convert the animation or remove DialKit yet.

Add this comment immediately above the ${hookName} call as a production handoff note:

\`\`\`tsx
// TODO(production): DialKit's clip.current values are the scrubbable authoring preview.
// Replace them with equivalent real Motion animations using the tuned timeline
// timings and transitions, then remove ${hookName} and <DialTimeline />.
\`\`\``;
  }
  return `Update the ${hookName} configuration for "${panelName}" with these values:

\`\`\`json
${jsonStr}
\`\`\`

Apply these values as the new defaults in the ${hookName} call.`;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// src/env.ts
var isDevDefault = typeof process !== "undefined" && process?.env?.NODE_ENV ? process.env.NODE_ENV !== "production" : typeof import.meta !== "undefined" && import.meta.env?.MODE ? import.meta.env.MODE !== "production" : true;

// src/solid/createDialTimeline.ts
function createDialTimeline(name, config, options) {
  const instanceId = createUniqueId2();
  const hasStableId = options?.id !== void 0;
  const panelId = options?.id ?? `dialkit-${instanceId}`;
  const serializedConfig = createMemo(() => JSON.stringify(config));
  const parsed = createMemo(() => {
    serializedConfig();
    return untrack2(() => parseTimelineConfig(config));
  });
  const [flatValues, setFlatValues] = createSignal(DialStore.getValues(panelId));
  const [transport, setTransport] = createSignal(TimelineStore.getTransport(panelId));
  const staticTimeline = createMemo(() => computeStaticTimeline(parsed(), flatValues()));
  const timelineDuration = createMemo(() => staticTimeline().duration);
  const loopStart = () => resolveTimelineLoop(options?.loop).start;
  const play = () => TimelineStore.play(panelId);
  const pause = () => TimelineStore.pause(panelId);
  const replay = () => TimelineStore.replay(panelId);
  const seek = (time) => TimelineStore.seek(panelId, time);
  if (!isServer2) {
    onCleanup2(DialStore.subscribe(panelId, () => {
      setFlatValues(DialStore.getValues(panelId));
    }));
    onCleanup2(TimelineStore.subscribe(panelId, () => {
      setTransport(TimelineStore.getTransport(panelId));
    }));
  }
  let registered2 = false;
  let panelSignature;
  createEffect2(() => {
    const currentName = typeof name === "function" ? name() : name;
    const currentParsed = parsed();
    const persist = options?.persist;
    const loop = options?.loop;
    const nextSignature = JSON.stringify([currentName, serializedConfig(), persist]);
    const firstRun = !registered2;
    registered2 = true;
    if (nextSignature !== panelSignature) {
      panelSignature = nextSignature;
      const panelOptions = { retainOnUnmount: hasStableId, legacyId: `${currentName}-${instanceId}`, persist, kind: "timeline" };
      untrack2(() => {
        if (firstRun) DialStore.registerPanel(panelId, currentName, currentParsed.dialConfig, void 0, panelOptions);
        else DialStore.updatePanel(panelId, currentName, currentParsed.dialConfig, void 0, panelOptions);
      });
    }
    const meta = buildTimelineMeta(panelId, currentName, timelineDuration(), currentParsed, loop);
    untrack2(() => {
      if (firstRun) TimelineStore.register(meta, { autoplay: options?.autoplay ?? true });
      else TimelineStore.update(meta);
    });
  });
  onCleanup2(() => {
    if (!registered2) return;
    TimelineStore.unregister(panelId);
    DialStore.unregisterPanel(panelId);
  });
  return createMemo(() => {
    const currentStatic = staticTimeline();
    return buildTimelineValues(
      currentStatic.clips,
      transport(),
      currentStatic.duration,
      loopStart(),
      { play, pause, replay, seek }
    );
  });
}

// src/solid/components/DialRoot.tsx
import { template as _$template19 } from "solid-js/web";
import { delegateEvents as _$delegateEvents12 } from "solid-js/web";
import { style as _$style2 } from "solid-js/web";
import { setAttribute as _$setAttribute12 } from "solid-js/web";
import { effect as _$effect13 } from "solid-js/web";
import { insert as _$insert14 } from "solid-js/web";
import { use as _$use14 } from "solid-js/web";
import { createComponent as _$createComponent13 } from "solid-js/web";
import { createComputed, createEffect as createEffect18, createMemo as createMemo4, createSignal as createSignal12, on as on7, onCleanup as onCleanup18, onMount as onMount13, untrack as untrack5, Show as Show9, For as For6 } from "solid-js";
import { Portal as Portal3, isServer as isServer6 } from "solid-js/web";

// src/solid/primitives.ts
import { createEffect as createEffect3, createSignal as createSignal2, from, onCleanup as onCleanup3, untrack as untrack3 } from "solid-js";
import { isServer as isServer3 } from "solid-js/web";
function fromStore(read, subscribe) {
  if (isServer3) return read;
  const value = from((set) => {
    set(() => read());
    return subscribe(() => set(() => untrack3(read)));
  });
  return value;
}
function createDropdownPresence(animateExit) {
  const [isOpen, setIsOpen] = createSignal2(false);
  const [mounted, setMounted] = createSignal2(false);
  let el;
  let exitAnim = null;
  onCleanup3(() => exitAnim?.stop());
  const open = () => {
    exitAnim?.stop();
    exitAnim = null;
    setMounted(true);
    setIsOpen(true);
  };
  const close = () => {
    setIsOpen(false);
    if (!el || !mounted()) {
      setMounted(false);
      return;
    }
    exitAnim?.stop();
    exitAnim = animateExit(el, () => {
      setMounted(false);
      exitAnim = null;
    });
  };
  return {
    isOpen,
    mounted,
    open,
    close,
    setRef: (node) => {
      el = node;
    },
    contains: (target) => Boolean(el?.contains(target))
  };
}
function createDropdownDismiss(opts) {
  createEffect3(() => {
    if (!opts.isOpen()) return;
    const onMouseDown = (e) => {
      if (e.target instanceof Node && opts.contains(e.target)) return;
      opts.onDismiss();
    };
    document.addEventListener("mousedown", onMouseDown);
    onCleanup3(() => document.removeEventListener("mousedown", onMouseDown));
    const onViewportChange = opts.onViewportChange;
    if (onViewportChange) {
      const handler = () => onViewportChange();
      window.addEventListener("resize", handler);
      window.addEventListener("scroll", handler, true);
      onCleanup3(() => {
        window.removeEventListener("resize", handler);
        window.removeEventListener("scroll", handler, true);
      });
    }
  });
}

// src/solid/components/ShortcutListener.tsx
import { createComponent as _$createComponent } from "solid-js/web";
import { createContext, useContext, createSignal as createSignal3, onMount, onCleanup as onCleanup4 } from "solid-js";

// src/shortcut-utils.ts
function getEffectiveStep(control, shortcut) {
  const range = (control.max ?? 1) - (control.min ?? 0);
  const step = control.step ?? 1;
  const mode = shortcut.mode ?? "normal";
  return mode === "fine" ? Math.max(step, range * 0.01) : mode === "coarse" ? Math.max(step, range * 0.1) : step;
}
function applySliderDelta(panelId, path, control, effectiveStep, direction) {
  const currentValue = DialStore.getValue(panelId, path);
  if (typeof currentValue !== "number") return;
  DialStore.updateValue(panelId, path, currentValue + direction * effectiveStep);
}
function snapToDecile(rawValue, min, max) {
  const normalized = (rawValue - min) / (max - min);
  const nearest = Math.round(normalized * 10) / 10;
  if (Math.abs(normalized - nearest) <= 0.03125) {
    return min + nearest * (max - min);
  }
  return rawValue;
}
function isInputFocused() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable === true;
}
var CONTROL_SELECTOR = 'button, [role="slider"], [role="radio"], [role="listbox"], [role="menu"], [role="menuitem"], [role="menuitemradio"], [role="button"], [role="separator"]';
var CONTROL_KEYS = /* @__PURE__ */ new Set(["Enter", " ", "Tab", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
function focusedControlUsesKey(key) {
  return CONTROL_KEYS.has(key) && document.activeElement?.closest(CONTROL_SELECTOR) != null;
}
function getActiveModifier(e) {
  const held = [e.altKey && "alt", e.shiftKey && "shift", e.metaKey && "meta", e.ctrlKey && "ctrl"].filter(Boolean);
  if (held.length === 0) return void 0;
  return held.length === 1 && held[0] !== "ctrl" ? held[0] : "other";
}
function findControl(controls, path) {
  for (const control of controls) {
    if (control.path === path) return control;
    if (control.type === "folder" && control.children) {
      const found = findControl(control.children, path);
      if (found) return found;
    }
  }
  return null;
}
var DRAG_SENSITIVITY = 4;
function formatInteractionLabel(interaction) {
  switch (interaction) {
    case "drag":
      return "Drag";
    case "move":
      return "Move";
    case "scroll-only":
      return "Scroll";
    default:
      return "Scroll";
  }
}
function formatSliderShortcut(sc) {
  const interaction = sc.interaction ?? "scroll";
  const actionLabel = formatInteractionLabel(interaction);
  if (!sc.key) return actionLabel;
  const mod = formatModifier(sc.modifier);
  return `${mod}${sc.key.toUpperCase()}+${actionLabel}`;
}
function formatToggleShortcut(sc) {
  if (!sc.key) return "Press";
  const mod = formatModifier(sc.modifier);
  return `${mod}${sc.key.toUpperCase()}`;
}
function formatModifier(modifier) {
  return modifier === "alt" ? "\u2325" : modifier === "shift" ? "\u21E7" : modifier === "meta" ? "\u2318" : "";
}
var shortcutState = /* @__PURE__ */ pageSingleton("Shortcuts", () => ({
  users: 0,
  active: null,
  listeners: /* @__PURE__ */ new Set()
}));
function subscribeShortcut(listener) {
  shortcutState.listeners.add(listener);
  listener(shortcutState.active);
  return () => {
    shortcutState.listeners.delete(listener);
  };
}
function setActiveShortcut(target) {
  const { active } = shortcutState;
  if (active?.panelId === target?.panelId && active?.path === target?.path) return;
  shortcutState.active = target;
  callListeners(shortcutState.listeners, target);
}
function mountShortcutListener() {
  if (shortcutState.users++ === 0) shortcutState.stop = listenForShortcuts();
  let destroyed = false;
  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (--shortcutState.users === 0) {
        shortcutState.stop?.();
        shortcutState.stop = void 0;
      }
    }
  };
}
function shortcutKeyOf(event) {
  if (event.altKey || event.shiftKey) {
    const match = /^(?:Key([A-Z])|Digit(\d))$/.exec(event.code);
    if (match) return (match[1] ?? match[2]).toLowerCase();
  }
  return event.key.toLowerCase();
}
function isShortcutKey(key) {
  return DialStore.getPanels().some((panel) => Object.values(panel.shortcuts).some((shortcut) => shortcut.key?.toLowerCase() === key));
}
function listenForShortcuts() {
  const held = /* @__PURE__ */ new Map();
  let dragging = false;
  let lastX;
  let accumulator = 0;
  const sliderTarget = (modifier, ...interactions) => {
    for (const key of held.values()) {
      const target = DialStore.resolveShortcutTarget(key, modifier);
      if (target?.control.type === "slider" && interactions.includes(target.control.shortcut?.interaction ?? "scroll")) {
        return target;
      }
    }
    return null;
  };
  const nudge = (target, direction) => {
    applySliderDelta(target.panelId, target.path, target.control, getEffectiveStep(target.control, target.control.shortcut), direction);
  };
  const resetMouse = () => {
    dragging = false;
    lastX = void 0;
    accumulator = 0;
  };
  const refreshActive = (modifier) => {
    for (const key of held.values()) {
      const target = DialStore.resolveShortcutTarget(key, modifier);
      if (target) {
        setActiveShortcut({ panelId: target.panelId, path: target.path });
        return;
      }
    }
    setActiveShortcut(null);
  };
  const keydown = (event) => {
    if (isInputFocused() || focusedControlUsesKey(event.key)) return;
    const modifier = getActiveModifier(event);
    if (event.key.startsWith("Arrow") && held.size) {
      const target2 = sliderTarget(modifier, "scroll", "drag", "move");
      if (target2) {
        event.preventDefault();
        nudge(target2, event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1);
        return;
      }
    }
    const key = shortcutKeyOf(event);
    if (!isShortcutKey(key)) {
      refreshActive(modifier);
      return;
    }
    const physical = event.code || key;
    const wasHeld = held.has(physical);
    held.set(physical, key);
    refreshActive(modifier);
    const target = DialStore.resolveShortcutTarget(key, modifier);
    if (target?.control.type === "toggle" && !wasHeld && !event.repeat) {
      DialStore.updateValue(target.panelId, target.path, !DialStore.getValue(target.panelId, target.path));
    }
    if (!wasHeld) {
      lastX = void 0;
      accumulator = 0;
    }
  };
  const keyup = (event) => {
    held.delete(event.code || shortcutKeyOf(event));
    if (event.key === "Meta" || event.key === "OS") held.clear();
    const modifier = getActiveModifier(event);
    if (!sliderTarget(modifier, dragging ? "drag" : "move")) resetMouse();
    refreshActive(modifier);
  };
  const wheel = (event) => {
    if (isInputFocused()) return;
    const target = sliderTarget(getActiveModifier(event), "scroll") ?? DialStore.resolveScrollOnlyTargets().find((candidate) => candidate.control.type === "slider");
    if (!target) return;
    event.preventDefault();
    nudge(target, event.deltaY > 0 ? -1 : 1);
  };
  const mousedown = (event) => {
    if (event.button !== 0 || isInputFocused()) return;
    if (sliderTarget(getActiveModifier(event), "drag")) {
      dragging = true;
      lastX = event.clientX;
      accumulator = 0;
      event.preventDefault();
    }
  };
  const mousemove = (event) => {
    if (isInputFocused()) return;
    const target = sliderTarget(getActiveModifier(event), dragging ? "drag" : "move");
    if (!target) return;
    if (lastX === void 0) {
      lastX = event.clientX;
      return;
    }
    accumulator += event.clientX - lastX;
    lastX = event.clientX;
    const steps = Math.trunc(accumulator / DRAG_SENSITIVITY);
    if (steps) {
      accumulator -= steps * DRAG_SENSITIVITY;
      nudge(target, steps);
    }
  };
  const release = () => {
    held.clear();
    resetMouse();
    setActiveShortcut(null);
  };
  const visibility = () => {
    if (document.visibilityState === "hidden") release();
  };
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("mousedown", mousedown);
  window.addEventListener("mousemove", mousemove);
  window.addEventListener("mouseup", resetMouse);
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    window.removeEventListener("keydown", keydown);
    window.removeEventListener("keyup", keyup);
    window.removeEventListener("wheel", wheel);
    window.removeEventListener("mousedown", mousedown);
    window.removeEventListener("mousemove", mousemove);
    window.removeEventListener("mouseup", resetMouse);
    window.removeEventListener("blur", release);
    document.removeEventListener("visibilitychange", visibility);
    release();
  };
}

// src/solid/components/ShortcutListener.tsx
var defaultState = {
  activePanelId: null,
  activePath: null
};
var ShortcutContext = createContext(() => defaultState);
function useShortcutContext() {
  return useContext(ShortcutContext);
}
function ShortcutListener(props) {
  const [activeShortcut, setActiveShortcut2] = createSignal3(defaultState);
  onMount(() => {
    const listener = mountShortcutListener();
    const stop = subscribeShortcut((target) => {
      setActiveShortcut2({
        activePanelId: target?.panelId ?? null,
        activePath: target?.path ?? null
      });
    });
    onCleanup4(() => {
      stop();
      listener.destroy();
    });
  });
  return _$createComponent(ShortcutContext.Provider, {
    value: activeShortcut,
    get children() {
      return props.children;
    }
  });
}

// src/solid/components/RootPanel.tsx
import { template as _$template } from "solid-js/web";
import { delegateEvents as _$delegateEvents } from "solid-js/web";
import { memo as _$memo } from "solid-js/web";
import { effect as _$effect } from "solid-js/web";
import { createComponent as _$createComponent2 } from "solid-js/web";
import { insert as _$insert } from "solid-js/web";
import { setAttribute as _$setAttribute } from "solid-js/web";
import { use as _$use } from "solid-js/web";

// src/panel-drag.ts
var PANEL_DRAG_THRESHOLD = 8;
var PANEL_VIEWPORT_MARGIN = 8;
var COLLAPSED_PANEL_SIZE = 42;
var PANEL_WIDTH = 280;
var DRAG_EXCLUSION_SELECTOR = [
  ".dialkit-panel-icon",
  ".dialkit-panel-toolbar",
  "button",
  "input",
  "select",
  "textarea",
  "a",
  '[role="button"]',
  '[contenteditable="true"]'
].join(",");
function getPanelDragHandle(target, panel) {
  if (!(target instanceof Element) || !panel) return null;
  const inner = target.closest(".dialkit-panel-inner");
  if (!inner || !panel.contains(inner)) return null;
  if (inner.getAttribute("data-collapsed") === "true") {
    return inner;
  }
  const header = target.closest(".dialkit-panel-header");
  if (!header || !inner.contains(header)) return null;
  if (target.closest(DRAG_EXCLUSION_SELECTOR)) return null;
  return header;
}
function getPanelDragStart(pointerX, pointerY, panel) {
  const rect = panel.getBoundingClientRect();
  return {
    pointerX,
    pointerY,
    elX: rect.left,
    elY: rect.top,
    width: rect.width
  };
}
function getPanelDragOffset(start, pointerX, pointerY) {
  return clampPanelOffset({
    x: start.elX + pointerX - start.pointerX,
    y: start.elY + pointerY - start.pointerY
  }, start.width);
}
function clampPanelOffset(offset, width = COLLAPSED_PANEL_SIZE, viewportWidth = typeof window !== "undefined" ? window.innerWidth : void 0, viewportHeight = typeof window !== "undefined" ? window.innerHeight : void 0) {
  if (!viewportWidth || !viewportHeight) return offset;
  const minX = PANEL_VIEWPORT_MARGIN - Math.max(0, width - COLLAPSED_PANEL_SIZE);
  const maxX = viewportWidth - COLLAPSED_PANEL_SIZE - PANEL_VIEWPORT_MARGIN;
  const maxY = viewportHeight - COLLAPSED_PANEL_SIZE - PANEL_VIEWPORT_MARGIN;
  return {
    x: Math.max(minX, Math.min(maxX, offset.x)),
    y: Math.max(PANEL_VIEWPORT_MARGIN, Math.min(maxY, offset.y))
  };
}
function hasPanelDragMoved(start, pointerX, pointerY) {
  const dx = pointerX - start.pointerX;
  const dy = pointerY - start.pointerY;
  return Math.hypot(dx, dy) >= PANEL_DRAG_THRESHOLD;
}
function getPanelOriginX(position, offset, viewportWidth = typeof window !== "undefined" ? window.innerWidth : void 0) {
  if (offset && viewportWidth) {
    return offset.x + COLLAPSED_PANEL_SIZE / 2 < viewportWidth / 2 ? "left" : "right";
  }
  return position.endsWith("left") ? "left" : "right";
}
function getPanelOriginY(position, offset, viewportHeight = typeof window !== "undefined" ? window.innerHeight : void 0) {
  if (offset && viewportHeight) {
    return offset.y + COLLAPSED_PANEL_SIZE / 2 < viewportHeight / 2 ? "top" : "bottom";
  }
  return position.startsWith("bottom") ? "bottom" : "top";
}
function getPanelCorner(position, offset, viewportWidth = typeof window !== "undefined" ? window.innerWidth : void 0, viewportHeight = typeof window !== "undefined" ? window.innerHeight : void 0) {
  return `${getPanelOriginY(position, offset, viewportHeight)}-${getPanelOriginX(position, offset, viewportWidth)}`;
}
function blockPanelDragClick(handle) {
  const blocker = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();
  };
  handle.addEventListener("click", blocker, { capture: true, once: true });
  window.setTimeout(() => {
    handle.removeEventListener("click", blocker, true);
  }, 0);
}

// src/panel-size.ts
function measurePanelHeight(content) {
  const panel = content.parentElement;
  if (!panel) return content.offsetHeight;
  const style = getComputedStyle(panel);
  const chrome = style.boxSizing === "border-box" ? [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth].reduce((total, value) => total + (parseFloat(value) || 0), 0) : 0;
  return content.offsetHeight + chrome;
}
function observePanelHeader(folder) {
  const header = folder.firstElementChild;
  if (!header) return () => {
  };
  const update = () => {
    folder.style.setProperty("--dial-panel-header-height", `${header.offsetHeight}px`);
  };
  const observer = new ResizeObserver(update);
  observer.observe(header);
  update();
  return () => {
    observer.disconnect();
    folder.style.removeProperty("--dial-panel-header-height");
  };
}
var panelFolds = /* @__PURE__ */ new WeakMap();
function finishSectionFold(section) {
  for (const element5 of [section.content, section.toolbar]) {
    element5.style.display = section.open ? "" : "none";
    element5.style.removeProperty("height");
    element5.inert = !section.open;
  }
}
function createPanelSectionTransition(folder, initiallyOpen) {
  const content = folder.querySelector(":scope > .dialkit-folder-content");
  const toolbar = folder.querySelector(":scope > .dialkit-folder-header > .dialkit-panel-section-toolbar-clip");
  if (!content || !toolbar) return { setOpen() {
  }, destroy() {
  } };
  let open = initiallyOpen;
  let panel = null;
  finishSectionFold({ content, toolbar, open });
  return {
    setOpen(next) {
      if (next === open) return;
      open = next;
      panel = folder.closest(".dialkit-panel-inner");
      if (!panel) {
        finishSectionFold({ content, toolbar, open });
        return;
      }
      const root = panel.querySelector(":scope > .dialkit-folder-root");
      if (!root) {
        finishSectionFold({ content, toolbar, open });
        return;
      }
      const shell = panel.closest(".dialkit-panel");
      const inline = panel.classList.contains("dialkit-panel-inline");
      let group = panelFolds.get(panel);
      if (!group) {
        group = { sections: /* @__PURE__ */ new Map(), frame: 0 };
        panelFolds.set(panel, group);
      }
      cancelAnimationFrame(group.frame);
      const panelFrom = parseFloat(getComputedStyle(panel).height);
      const scrollFrom = panel.scrollTop;
      const section = group.sections.get(folder) ?? {
        content,
        toolbar,
        open,
        fromContent: 0,
        toContent: 0,
        fromToolbar: 0,
        toToolbar: 0
      };
      section.open = open;
      group.sections.set(folder, section);
      for (const fold of group.sections.values()) {
        fold.fromContent = fold.content.offsetHeight;
        fold.fromToolbar = fold.toolbar.offsetHeight;
        for (const [element5, height] of [[fold.content, fold.fromContent], [fold.toolbar, fold.fromToolbar]]) {
          element5.style.height = `${height}px`;
          element5.style.display = "";
          element5.inert = !fold.open;
        }
        fold.toContent = fold.open ? fold.content.firstElementChild.offsetHeight : 0;
        fold.toToolbar = fold.open ? fold.toolbar.firstElementChild.offsetHeight : 0;
      }
      const fullTarget = measurePanelHeight(root) + [...group.sections.values()].reduce(
        (delta, fold) => delta + fold.toContent - fold.fromContent + fold.toToolbar - fold.fromToolbar,
        0
      );
      const limits = [window.innerHeight - 32, parseFloat(getComputedStyle(panel).maxHeight)];
      if (shell) limits.push(parseFloat(getComputedStyle(shell).maxHeight));
      const panelTo = Math.min(fullTarget, ...limits.filter(Number.isFinite));
      const scrollTo = Math.min(scrollFrom, Math.max(0, fullTarget - panelTo));
      const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260;
      const started = performance.now();
      const activePanel = panel;
      const activeGroup = group;
      const heightHost = activePanel.parentElement ?? activePanel;
      activePanel.setAttribute("data-folding", "true");
      const tick = (now) => {
        const time = duration === 0 ? 1 : Math.min(1, Math.max(0, (now - started) / duration));
        const progress = 1 - (1 - time) ** 3;
        for (const fold of activeGroup.sections.values()) {
          fold.content.style.height = `${fold.fromContent + (fold.toContent - fold.fromContent) * progress}px`;
          fold.toolbar.style.height = `${fold.fromToolbar + (fold.toToolbar - fold.fromToolbar) * progress}px`;
        }
        if (!inline) {
          heightHost.style.setProperty("--dial-panel-fold-height", `${panelFrom + (panelTo - panelFrom) * progress}px`);
          activePanel.scrollTop = scrollFrom + (scrollTo - scrollFrom) * progress;
        }
        if (time < 1) {
          activeGroup.frame = requestAnimationFrame(tick);
          return;
        }
        for (const fold of activeGroup.sections.values()) finishSectionFold(fold);
        activeGroup.sections.clear();
        activeGroup.frame = requestAnimationFrame(() => {
          if (!inline && activePanel.dataset.collapsed !== "true") activePanel.style.height = `${panelTo}px`;
          activePanel.removeAttribute("data-folding");
          heightHost.style.removeProperty("--dial-panel-fold-height");
          panelFolds.delete(activePanel);
        });
      };
      tick(started);
    },
    destroy() {
      if (!panel) return;
      const group = panelFolds.get(panel);
      group?.sections.delete(folder);
      if (group && group.sections.size === 0) {
        cancelAnimationFrame(group.frame);
        panel.removeAttribute("data-folding");
        panel.parentElement?.style.removeProperty("--dial-panel-fold-height");
        panelFolds.delete(panel);
      }
    }
  };
}

// src/solid/components/RootPanel.tsx
import { createSignal as createSignal4, createEffect as createEffect4, on, onCleanup as onCleanup5, untrack as untrack4, Show } from "solid-js";
import { isServer as isServer4 } from "solid-js/web";
import { animate } from "motion";

// src/icons.ts
var ICON_CHEVRON = "M6 9.5L12 15.5L18 9.5";
var ICON_CLOSE = "M6 6L18 18M18 6L6 18";
var ICON_CHECK = "M5 12.75L10 19L19 5";
var ICON_PAUSE = [
  "M6.75 3C5.23122 3 4 4.23122 4 5.75V18.25C4 19.7688 5.23122 21 6.75 21H7.25C8.76878 21 10 19.7688 10 18.25V5.75C10 4.23122 8.76878 3 7.25 3H6.75Z",
  "M16.75 3C15.2312 3 14 4.23122 14 5.75V18.25C14 19.7688 15.2312 21 16.75 21H17.25C18.7688 21 20 19.7688 20 18.25V5.75C20 4.23122 18.7688 3 17.25 3H16.75Z"
];
var ICON_PLAY = "M9.24394 2.36758C7.41419 1.18362 5 2.49701 5 4.67639V19.3238C5 21.5032 7.41419 22.8166 9.24394 21.6326L20.5624 14.3089C22.2371 13.2253 22.2372 10.775 20.5624 9.69129L9.24394 2.36758Z";
var ICON_REPLAY = [
  "M12 2.5C17.2466 2.50016 21.5 6.7534 21.5 12C21.5 17.2466 17.2466 21.4998 12 21.5C7.52191 21.5 3.76987 18.4025 2.76465 14.2344C2.63517 13.6975 2.96508 13.1578 3.50195 13.0283C4.03883 12.8988 4.57851 13.2288 4.70801 13.7656C5.5016 17.0563 8.46701 19.5 12 19.5C16.142 19.4998 19.5 16.142 19.5 12C19.5 7.85796 16.142 4.50016 12 4.5C9.32981 4.5 6.98389 5.89541 5.6543 8H7.5C8.05228 8 8.5 8.44772 8.5 9C8.5 9.55228 8.05228 10 7.5 10H3.5C2.94772 10 2.5 9.55228 2.5 9V5C2.5 4.44772 2.94772 4 3.5 4C4.05228 4 4.5 4.44772 4.5 5V6.16797C6.2376 3.93677 8.95063 2.5 12 2.5Z",
  "M10 9.94043C10 9.33379 10.6826 8.97849 11.1797 9.32617L14.1221 11.3857C14.5486 11.6843 14.5486 12.3157 14.1221 12.6143L11.1797 14.6738C10.6826 15.0215 10 14.6662 10 14.0596V9.94043Z"
];
var ICON_TIMELINE = [
  "M18.868 10C20.8517 10.0003 22.2886 11.8914 21.7577 13.8027L20.369 18.8027C20.0083 20.1012 18.826 20.9999 17.4784 21H6.51941C5.17179 21 3.98948 20.1012 3.62878 18.8027L2.24011 13.8027C1.7092 11.8913 3.14603 10.0003 5.12976 10H18.868Z",
  "M18.9989 6.5C19.5511 6.50007 19.9989 6.94776 19.9989 7.5C19.9989 8.05224 19.5511 8.49993 18.9989 8.5H4.9989C4.44661 8.5 3.9989 8.05228 3.9989 7.5C3.9989 6.94772 4.44661 6.5 4.9989 6.5H18.9989Z",
  "M16.9989 3C17.5511 3.00007 17.9989 3.44776 17.9989 4C17.9989 4.55224 17.5511 4.99993 16.9989 5H6.9989C6.44661 5 5.9989 4.55228 5.9989 4C5.9989 3.44772 6.44661 3 6.9989 3H16.9989Z"
];
var ICON_CLIPBOARD = {
  board: "M8 6C8 4.34315 9.34315 3 11 3H13C14.6569 3 16 4.34315 16 6V7H8V6Z",
  sparkle: "M19.2405 16.1852L18.5436 14.3733C18.4571 14.1484 18.241 14 18 14C17.759 14 17.5429 14.1484 17.4564 14.3733L16.7595 16.1852C16.658 16.4493 16.4493 16.658 16.1852 16.7595L14.3733 17.4564C14.1484 17.5429 14 17.759 14 18C14 18.241 14.1484 18.4571 14.3733 18.5436L16.1852 19.2405C16.4493 19.342 16.658 19.5507 16.7595 19.8148L17.4564 21.6267C17.5429 21.8516 17.759 22 18 22C18.241 22 18.4571 21.8516 18.5436 21.6267L19.2405 19.8148C19.342 19.5507 19.5507 19.342 19.8148 19.2405L21.6267 18.5436C21.8516 18.4571 22 18.241 22 18C22 17.759 21.8516 17.5429 21.6267 17.4564L19.8148 16.7595C19.5507 16.658 19.342 16.4493 19.2405 16.1852Z",
  body: "M16 5H17C18.6569 5 20 6.34315 20 8V11M8 5H7C5.34315 5 4 6.34315 4 8V18C4 19.6569 5.34315 21 7 21H12"
};
var ICON_CLIPBOARD_PLAIN = {
  board: ICON_CLIPBOARD.board,
  body: "M16 5H17C18.6569 5 20 6.34315 20 8V18C20 19.6569 18.6569 21 17 21H7C5.34315 21 4 19.6569 4 18V8C4 6.34315 5.34315 5 7 5H8"
};
var ICON_PLUS = ["M5 12H19M12 5V19"];
var ICON_TRASH = [
  "M5 6.5L5.80734 18.2064C5.91582 19.7794 7.22348 21 8.80023 21H15.1998C16.7765 21 18.0842 19.7794 18.1927 18.2064L19 6.5",
  "M10 11V16",
  "M14 11V16",
  "M3.5 6H20.5",
  "M8.07092 5.74621C8.42348 3.89745 10.0485 2.5 12 2.5C13.9515 2.5 15.5765 3.89745 15.9291 5.74621"
];
var ICON_PANEL = {
  path: "M6.84766 11.75C6.78583 11.9899 6.75 12.2408 6.75 12.5C6.75 12.7592 6.78583 13.0101 6.84766 13.25H2C1.58579 13.25 1.25 12.9142 1.25 12.5C1.25 12.0858 1.58579 11.75 2 11.75H6.84766ZM14 11.75C14.4142 11.75 14.75 12.0858 14.75 12.5C14.75 12.9142 14.4142 13.25 14 13.25H12.6523C12.7142 13.0101 12.75 12.7592 12.75 12.5C12.75 12.2408 12.7142 11.9899 12.6523 11.75H14ZM3.09766 7.25C3.03583 7.48994 3 7.74075 3 8C3 8.25925 3.03583 8.51006 3.09766 8.75H2C1.58579 8.75 1.25 8.41421 1.25 8C1.25 7.58579 1.58579 7.25 2 7.25H3.09766ZM14 7.25C14.4142 7.25 14.75 7.58579 14.75 8C14.75 8.41421 14.4142 8.75 14 8.75H8.90234C8.96417 8.51006 9 8.25925 9 8C9 7.74075 8.96417 7.48994 8.90234 7.25H14ZM7.59766 2.75C7.53583 2.98994 7.5 3.24075 7.5 3.5C7.5 3.75925 7.53583 4.01006 7.59766 4.25H2C1.58579 4.25 1.25 3.91421 1.25 3.5C1.25 3.08579 1.58579 2.75 2 2.75H7.59766ZM14 2.75C14.4142 2.75 14.75 3.08579 14.75 3.5C14.75 3.91421 14.4142 4.25 14 4.25H13.4023C13.4642 4.01006 13.5 3.75925 13.5 3.5C13.5 3.24075 13.4642 2.98994 13.4023 2.75H14Z",
  circles: [
    { cx: "6", cy: "8", r: "0.998596" },
    { cx: "10.4999", cy: "3.5", r: "0.998657" },
    { cx: "9.75015", cy: "12.5", r: "0.997986" }
  ]
};
var ICON_GRID = [
  "M4 6.5C4 5.11929 5.11929 4 6.5 4H8.5C9.88071 4 11 5.11929 11 6.5V8.5C11 9.88071 9.88071 11 8.5 11H6.5C5.11929 11 4 9.88071 4 8.5V6.5Z",
  "M13 6.5C13 5.11929 14.1193 4 15.5 4H17.5C18.8807 4 20 5.11929 20 6.5V8.5C20 9.88071 18.8807 11 17.5 11H15.5C14.1193 11 13 9.88071 13 8.5V6.5Z",
  "M4 15.5C4 14.1193 5.11929 13 6.5 13H8.5C9.88071 13 11 14.1193 11 15.5V17.5C11 18.8807 9.88071 20 8.5 20H6.5C5.11929 20 4 18.8807 4 17.5V15.5Z",
  "M13 15.5C13 14.1193 14.1193 13 15.5 13H17.5C18.8807 13 20 14.1193 20 15.5V17.5C20 18.8807 18.8807 20 17.5 20H15.5C14.1193 20 13 18.8807 13 17.5V15.5Z"
];

// src/solid/components/RootPanel.tsx
var _tmpl$ = /* @__PURE__ */ _$template(`<div class=dialkit-folder-title-row><span class="dialkit-folder-title dialkit-folder-title-root">`);
var _tmpl$2 = /* @__PURE__ */ _$template(`<svg><path stroke=currentColor stroke-width=2 stroke-linecap=round></svg>`, false, true, false);
var _tmpl$3 = /* @__PURE__ */ _$template(`<svg class=dialkit-panel-icon fill=none>`);
var _tmpl$4 = /* @__PURE__ */ _$template(`<div class=dialkit-panel-toolbar>`);
var _tmpl$5 = /* @__PURE__ */ _$template(`<div class=dialkit-folder-content><div class=dialkit-folder-inner>`);
var _tmpl$6 = /* @__PURE__ */ _$template(`<div class="dialkit-folder dialkit-folder-root"><div class="dialkit-folder-header dialkit-panel-header"><div class=dialkit-folder-header-top>`);
var _tmpl$7 = /* @__PURE__ */ _$template(`<svg><path opacity=0.5 fill=currentColor></svg>`, false, true, false);
var _tmpl$8 = /* @__PURE__ */ _$template(`<svg><circle fill=currentColor stroke=currentColor stroke-width=1.25></svg>`, false, true, false);
var _tmpl$9 = /* @__PURE__ */ _$template(`<div class="dialkit-panel-inner dialkit-panel-inline">`);
var _tmpl$0 = /* @__PURE__ */ _$template(`<div class=dialkit-panel-inner>`);
var morphTransition = {
  type: "spring",
  visualDuration: 0.15,
  bounce: 0.3
};
function RootPanel(props) {
  const inline = props.inline ?? false;
  const [localOpen, setIsOpen] = createSignal4(props.defaultOpen ?? true);
  const isOpen = () => props.open ?? localOpen();
  const [contentHeight, setContentHeight] = createSignal4(void 0);
  const [windowHeight, setWindowHeight] = createSignal4(isServer4 ? 800 : window.innerHeight);
  let folderRef;
  createEffect4(() => {
    if (folderRef) onCleanup5(observePanelHeader(folderRef));
  });
  const handleToggle = () => {
    if (inline) return;
    const next = !isOpen();
    setIsOpen(next);
    props.onOpenChange?.(next);
  };
  const folderContent = () => (() => {
    var _el$ = _tmpl$6(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild;
    var _ref$ = folderRef;
    typeof _ref$ === "function" ? _$use(_ref$, _el$) : folderRef = _el$;
    _el$2.$$click = handleToggle;
    _el$3.$$keydown = (e) => activateOnKey(e, handleToggle);
    _$setAttribute(_el$3, "role", inline ? void 0 : "button");
    _$setAttribute(_el$3, "tabindex", inline ? void 0 : 0);
    _$insert(_el$3, _$createComponent2(Show, {
      get when() {
        return isOpen();
      },
      get children() {
        var _el$4 = _tmpl$(), _el$5 = _el$4.firstChild;
        _$insert(_el$5, () => props.title);
        return _el$4;
      }
    }), null);
    _$insert(_el$3, _$createComponent2(Show, {
      when: !inline,
      get children() {
        var _el$6 = _tmpl$3();
        _$insert(_el$6, _$createComponent2(Show, {
          get when() {
            return isOpen();
          },
          get fallback() {
            return [(() => {
              var _el$1 = _tmpl$7();
              _$effect(() => _$setAttribute(_el$1, "d", ICON_PANEL.path));
              return _el$1;
            })(), (() => {
              var _el$10 = _tmpl$8();
              _$effect((_p$) => {
                var _v$4 = ICON_PANEL.circles[0].cx, _v$5 = ICON_PANEL.circles[0].cy, _v$6 = ICON_PANEL.circles[0].r;
                _v$4 !== _p$.e && _$setAttribute(_el$10, "cx", _p$.e = _v$4);
                _v$5 !== _p$.t && _$setAttribute(_el$10, "cy", _p$.t = _v$5);
                _v$6 !== _p$.a && _$setAttribute(_el$10, "r", _p$.a = _v$6);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$10;
            })(), (() => {
              var _el$11 = _tmpl$8();
              _$effect((_p$) => {
                var _v$7 = ICON_PANEL.circles[1].cx, _v$8 = ICON_PANEL.circles[1].cy, _v$9 = ICON_PANEL.circles[1].r;
                _v$7 !== _p$.e && _$setAttribute(_el$11, "cx", _p$.e = _v$7);
                _v$8 !== _p$.t && _$setAttribute(_el$11, "cy", _p$.t = _v$8);
                _v$9 !== _p$.a && _$setAttribute(_el$11, "r", _p$.a = _v$9);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$11;
            })(), (() => {
              var _el$12 = _tmpl$8();
              _$effect((_p$) => {
                var _v$0 = ICON_PANEL.circles[2].cx, _v$1 = ICON_PANEL.circles[2].cy, _v$10 = ICON_PANEL.circles[2].r;
                _v$0 !== _p$.e && _$setAttribute(_el$12, "cx", _p$.e = _v$0);
                _v$1 !== _p$.t && _$setAttribute(_el$12, "cy", _p$.t = _v$1);
                _v$10 !== _p$.a && _$setAttribute(_el$12, "r", _p$.a = _v$10);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$12;
            })()];
          },
          get children() {
            var _el$7 = _tmpl$2();
            _$setAttribute(_el$7, "d", ICON_CLOSE);
            return _el$7;
          }
        }));
        _$effect(() => _$setAttribute(_el$6, "viewBox", isOpen() ? "0 0 24 24" : "0 0 16 16"));
        return _el$6;
      }
    }), null);
    _$insert(_el$2, _$createComponent2(Show, {
      get when() {
        return _$memo(() => !!props.toolbar)() && isOpen();
      },
      get children() {
        var _el$8 = _tmpl$4();
        _el$8.$$click = (e) => e.stopPropagation();
        _$insert(_el$8, () => props.toolbar);
        return _el$8;
      }
    }), null);
    _$insert(_el$, _$createComponent2(Show, {
      get when() {
        return isOpen();
      },
      get children() {
        var _el$9 = _tmpl$5(), _el$0 = _el$9.firstChild;
        _$insert(_el$0, () => props.children);
        return _el$9;
      }
    }), null);
    _$effect((_p$) => {
      var _v$ = String(isOpen()), _v$2 = props.title, _v$3 = isOpen();
      _v$ !== _p$.e && _$setAttribute(_el$, "data-open", _p$.e = _v$);
      _v$2 !== _p$.t && _$setAttribute(_el$3, "aria-label", _p$.t = _v$2);
      _v$3 !== _p$.a && _$setAttribute(_el$3, "aria-expanded", _p$.a = _v$3);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0
    });
    return _el$;
  })();
  if (inline) {
    return (() => {
      var _el$13 = _tmpl$9();
      _$insert(_el$13, folderContent);
      return _el$13;
    })();
  }
  let panelRef;
  let morphAnim = null;
  let tapAnim = null;
  const onWindowResize = () => setWindowHeight(window.innerHeight);
  window.addEventListener("resize", onWindowResize);
  onCleanup5(() => {
    window.removeEventListener("resize", onWindowResize);
    morphAnim?.stop();
    tapAnim?.stop();
  });
  createEffect4(() => {
    if (!isOpen()) return;
    const el = folderRef;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const h = measurePanelHeight(el);
      setContentHeight((prev) => prev === h ? prev : h);
    });
    ro.observe(el);
    onCleanup5(() => ro.disconnect());
  });
  const measuredOpenHeight = () => contentHeight() !== void 0 ? Math.min(contentHeight() + (props.panelHeightOffset ?? 0), windowHeight() - 32) : panelRef.getBoundingClientRect().height;
  createEffect4(on(isOpen, (open, prevOpen) => {
    const target = {
      width: open ? PANEL_WIDTH : COLLAPSED_PANEL_SIZE,
      height: open ? measuredOpenHeight() : COLLAPSED_PANEL_SIZE,
      borderRadius: open ? 14 : COLLAPSED_PANEL_SIZE / 2,
      boxShadow: open ? "var(--dial-shadow)" : "var(--dial-shadow-collapsed)"
    };
    panelRef.style.cursor = open ? "" : "pointer";
    panelRef.style.overflow = open ? "hidden auto" : "hidden";
    if (prevOpen === void 0) {
      panelRef.style.width = `${target.width}px`;
      panelRef.style.height = `${target.height}px`;
      panelRef.style.borderRadius = `${target.borderRadius}px`;
      panelRef.style.boxShadow = target.boxShadow;
      return;
    }
    morphAnim?.stop();
    morphAnim = animate(panelRef, target, {
      ...morphTransition,
      onComplete: () => {
        morphAnim = null;
      }
    });
  }));
  createEffect4(on([contentHeight, windowHeight], ([height, winHeight]) => {
    if (height === void 0 || !untrack4(isOpen)) return;
    const nextHeight = Math.min(height + (props.panelHeightOffset ?? 0), winHeight - 32);
    if (morphAnim) {
      morphAnim.stop();
      morphAnim = animate(panelRef, {
        width: PANEL_WIDTH,
        height: nextHeight,
        borderRadius: 14,
        boxShadow: "var(--dial-shadow)"
      }, {
        ...morphTransition,
        onComplete: () => {
          morphAnim = null;
        }
      });
    } else {
      panelRef.style.height = `${nextHeight}px`;
    }
  }, {
    defer: true
  }));
  createEffect4(() => {
    if (isOpen()) return;
    const handler = (e) => {
      e.stopPropagation();
      handleToggle();
    };
    panelRef.addEventListener("click", handler);
    onCleanup5(() => panelRef.removeEventListener("click", handler));
  });
  const pressTo = (scale) => {
    if (isOpen()) return;
    tapAnim?.stop();
    tapAnim = animate(panelRef, {
      scale
    }, morphTransition);
  };
  return (() => {
    var _el$14 = _tmpl$0();
    _el$14.addEventListener("pointerleave", () => pressTo(1));
    _el$14.addEventListener("pointercancel", () => pressTo(1));
    _el$14.$$pointerup = () => pressTo(1);
    _el$14.$$pointerdown = () => {
      if (isOpen()) return;
      document.activeElement?.blur?.();
      pressTo(0.9);
    };
    var _ref$2 = panelRef;
    typeof _ref$2 === "function" ? _$use(_ref$2, _el$14) : panelRef = _el$14;
    _$insert(_el$14, folderContent);
    _$effect(() => _$setAttribute(_el$14, "data-collapsed", String(!isOpen())));
    return _el$14;
  })();
}
_$delegateEvents(["click", "keydown", "pointerdown", "pointerup"]);

// src/solid/components/Panel.tsx
import { template as _$template17 } from "solid-js/web";
import { delegateEvents as _$delegateEvents10 } from "solid-js/web";
import { createComponent as _$createComponent11 } from "solid-js/web";
import { effect as _$effect11 } from "solid-js/web";
import { insert as _$insert12 } from "solid-js/web";
import { setAttribute as _$setAttribute10 } from "solid-js/web";
import { use as _$use13 } from "solid-js/web";
import { memo as _$memo9 } from "solid-js/web";
import { batch, createSignal as createSignal11, createEffect as createEffect17, on as on6, onMount as onMount12, onCleanup as onCleanup17 } from "solid-js";
import { isServer as isServer5 } from "solid-js/web";
import { animate as animate6 } from "motion";

// src/solid/components/Folder.tsx
import { template as _$template2 } from "solid-js/web";
import { delegateEvents as _$delegateEvents2 } from "solid-js/web";
import { setStyleProperty as _$setStyleProperty } from "solid-js/web";
import { className as _$className } from "solid-js/web";
import { effect as _$effect2 } from "solid-js/web";
import { memo as _$memo2 } from "solid-js/web";
import { setAttribute as _$setAttribute2 } from "solid-js/web";
import { insert as _$insert2 } from "solid-js/web";
import { use as _$use2 } from "solid-js/web";
import { createComponent as _$createComponent3 } from "solid-js/web";
import { createSignal as createSignal5, createEffect as createEffect5, on as on2, onCleanup as onCleanup6, Show as Show2 } from "solid-js";
import { animate as animate2 } from "motion";
var _tmpl$10 = /* @__PURE__ */ _$template2(`<div class=dialkit-panel-section-toolbar-clip><div class=dialkit-panel-section-toolbar>`);
var _tmpl$22 = /* @__PURE__ */ _$template2(`<div class=dialkit-folder-content><div class=dialkit-folder-inner>`);
var _tmpl$32 = /* @__PURE__ */ _$template2(`<div><div class=dialkit-folder-header><div class=dialkit-folder-header-top role=button tabindex=0><div class=dialkit-folder-title-row><span class=dialkit-folder-title></span></div><svg class=dialkit-folder-icon viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2.5 stroke-linecap=round stroke-linejoin=round><path>`);
var sectionTransition = {
  type: "spring",
  visualDuration: 0.35,
  bounce: 0.1
};
function Folder(props) {
  if (props.isRoot) {
    return _$createComponent3(RootPanel, props);
  }
  const [localOpen, setIsOpen] = createSignal5(props.defaultOpen ?? true);
  const isOpen = () => props.open ?? localOpen();
  const isSection = !!props.toolbar;
  let folderRef;
  let panelTransition;
  const [contentMounted, setContentMounted] = createSignal5(props.open ?? props.defaultOpen ?? true);
  let skipFirstAnim = props.open ?? props.defaultOpen ?? true;
  let sectionContentRef;
  let sectionAnim = null;
  let chevronRef;
  let chevronAnim = null;
  onCleanup6(() => {
    sectionAnim?.stop();
    chevronAnim?.stop();
    panelTransition?.destroy();
  });
  createEffect5(() => {
    if (!isSection || !folderRef) return;
    if (!panelTransition) panelTransition = createPanelSectionTransition(folderRef, isOpen());
    else panelTransition.setOpen(isOpen());
  });
  createEffect5(on2(isOpen, (open) => {
    if (!chevronRef) return;
    chevronAnim?.stop();
    chevronAnim = animate2(chevronRef, {
      rotate: open ? 180 : 0
    }, {
      type: "spring",
      visualDuration: 0.35,
      bounce: 0.15
    });
  }, {
    defer: true
  }));
  createEffect5(on2(isOpen, (next) => {
    if (isSection) return;
    if (next) {
      sectionAnim?.stop();
      sectionAnim = null;
      if (sectionContentRef) {
        sectionAnim = animate2(sectionContentRef, {
          height: "auto"
        }, {
          ...sectionTransition,
          onComplete: () => {
            sectionAnim = null;
          }
        });
      } else {
        setContentMounted(true);
      }
    } else if (sectionContentRef) {
      const currentHeight = sectionContentRef.getBoundingClientRect().height;
      sectionContentRef.style.height = `${currentHeight}px`;
      sectionAnim?.stop();
      sectionAnim = animate2(sectionContentRef, {
        height: 0
      }, {
        ...sectionTransition,
        onComplete: () => {
          setContentMounted(false);
          sectionAnim = null;
          sectionContentRef = void 0;
        }
      });
    } else {
      setContentMounted(false);
    }
  }, {
    defer: true
  }));
  const handleToggle = () => {
    const next = !isOpen();
    setIsOpen(next);
    props.onOpenChange?.(next);
  };
  return (() => {
    var _el$ = _tmpl$32(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild, _el$4 = _el$3.firstChild, _el$5 = _el$4.firstChild, _el$6 = _el$4.nextSibling, _el$7 = _el$6.firstChild;
    var _ref$ = folderRef;
    typeof _ref$ === "function" ? _$use2(_ref$, _el$) : folderRef = _el$;
    _el$2.$$click = handleToggle;
    _el$3.$$keydown = (e) => activateOnKey(e, handleToggle);
    _$insert2(_el$5, () => props.title);
    var _ref$2 = chevronRef;
    typeof _ref$2 === "function" ? _$use2(_ref$2, _el$6) : chevronRef = _el$6;
    _$setAttribute2(_el$7, "d", ICON_CHEVRON);
    _$insert2(_el$2, _$createComponent3(Show2, {
      get when() {
        return props.toolbar;
      },
      get children() {
        var _el$8 = _tmpl$10(), _el$9 = _el$8.firstChild;
        _el$9.$$click = (e) => e.stopPropagation();
        _$insert2(_el$9, () => props.toolbar);
        return _el$8;
      }
    }), null);
    _$insert2(_el$, _$createComponent3(Show2, {
      get when() {
        return isSection || contentMounted();
      },
      get children() {
        var _el$0 = _tmpl$22(), _el$1 = _el$0.firstChild;
        _$use2((el) => {
          sectionContentRef = el;
          if (isSection) return;
          if (skipFirstAnim) {
            skipFirstAnim = false;
            return;
          }
          sectionAnim?.stop();
          el.style.height = "0px";
          sectionAnim = animate2(el, {
            height: "auto"
          }, {
            ...sectionTransition,
            onComplete: () => {
              sectionAnim = null;
            }
          });
        }, _el$0);
        _$insert2(_el$1, () => props.children);
        return _el$0;
      }
    }), null);
    _$effect2((_p$) => {
      var _v$ = `dialkit-folder${props.toolbar ? " dialkit-folder-section" : ""}`, _v$2 = String(isOpen()), _v$3 = props.title, _v$4 = isOpen(), _v$5 = `rotate(${props.open ?? props.defaultOpen ?? true ? 180 : 0}deg)`;
      _v$ !== _p$.e && _$className(_el$, _p$.e = _v$);
      _v$2 !== _p$.t && _$setAttribute2(_el$, "data-open", _p$.t = _v$2);
      _v$3 !== _p$.a && _$setAttribute2(_el$3, "aria-label", _p$.a = _v$3);
      _v$4 !== _p$.o && _$setAttribute2(_el$3, "aria-expanded", _p$.o = _v$4);
      _v$5 !== _p$.i && _$setStyleProperty(_el$6, "transform", _p$.i = _v$5);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0,
      i: void 0
    });
    return _el$;
  })();
}
_$delegateEvents2(["click", "keydown"]);

// src/solid/components/ControlRenderer.tsx
import { template as _$template14 } from "solid-js/web";
import { delegateEvents as _$delegateEvents8 } from "solid-js/web";
import { insert as _$insert10 } from "solid-js/web";
import { memo as _$memo7 } from "solid-js/web";
import { createComponent as _$createComponent9 } from "solid-js/web";
import { createMemo as createMemo3, For as For3 } from "solid-js";

// src/solid/components/ColorControl.tsx
import { template as _$template3 } from "solid-js/web";
import { use as _$use3 } from "solid-js/web";
import { createEffect as createEffect6, onCleanup as onCleanup7, onMount as onMount2 } from "solid-js";

// src/dropdown-position.ts
function getDropdownPosition(trigger, portalRoot, options = {}) {
  const { dropdownHeight = 0, gap = 4, allowAbove = true } = options;
  const triggerRect = trigger.getBoundingClientRect();
  const rootRect = portalRoot.getBoundingClientRect();
  const viewport = window.visualViewport;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportHeight = viewport?.height ?? window.innerHeight;
  const viewportWidth = viewport?.width ?? window.innerWidth;
  const margin = 8;
  const spaceBelow = Math.max(0, viewportTop + viewportHeight - triggerRect.bottom - gap - margin);
  const spaceAbove = Math.max(0, triggerRect.top - viewportTop - gap - margin);
  const above = allowAbove && spaceBelow < dropdownHeight && spaceAbove > spaceBelow;
  let maxHeight = Math.min(options.maxHeight ?? 320, above ? spaceAbove : spaceBelow);
  const height = Math.min(dropdownHeight, maxHeight);
  const width = Math.min(options.width ?? triggerRect.width, Math.max(0, viewportWidth - margin * 2));
  let left = Math.max(viewportLeft + margin, Math.min(triggerRect.left, viewportLeft + viewportWidth - width - margin));
  let top = Math.max(viewportTop + margin, above ? triggerRect.top - height - gap : triggerRect.bottom + gap);
  if (options.preferSide) {
    const sideRect = trigger.closest(".dialkit-panel-inner")?.getBoundingClientRect() ?? triggerRect;
    const before = sideRect.left - width - gap;
    const after = sideRect.right + gap;
    if (before >= viewportLeft + margin) left = before;
    else if (after + width <= viewportLeft + viewportWidth - margin) left = after;
    maxHeight = Math.min(options.maxHeight ?? 480, viewportHeight - margin * 2);
    top = Math.max(viewportTop + margin, Math.min(triggerRect.top - 32, viewportTop + viewportHeight - Math.min(dropdownHeight, maxHeight) - margin));
  }
  return {
    top: options.fixed ? top : top - rootRect.top + portalRoot.scrollTop - portalRoot.clientTop,
    left: options.fixed ? left : left - rootRect.left + portalRoot.scrollLeft - portalRoot.clientLeft,
    width,
    above,
    maxHeight
  };
}
function observeDropdownPosition(trigger, update, popup) {
  let frame = 0;
  let disposed = false;
  let previous = "";
  const tick = () => {
    if (disposed) return;
    const floating = popup?.();
    if (floating?.isConnected && floating.style.position === "fixed" && typeof floating.showPopover === "function" && !floating.matches(":popover-open")) {
      floating.setAttribute("popover", "manual");
      floating.showPopover();
    }
    const rect = trigger.getBoundingClientRect();
    const root = getDialKitPortalRoot(trigger)?.getBoundingClientRect();
    const viewport = window.visualViewport;
    const next = [
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      root?.x,
      root?.y,
      popup?.()?.scrollHeight,
      window.innerWidth,
      window.innerHeight,
      viewport?.height,
      viewport?.offsetTop,
      viewport?.offsetLeft
    ].join(",");
    if (next !== previous) {
      previous = next;
      update();
    }
    if (!disposed) frame = requestAnimationFrame(tick);
  };
  tick();
  window.addEventListener("scroll", update, true);
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", update, true);
  };
}
function getDialKitPortalRoot(trigger) {
  return trigger?.closest(".dialkit-root") ?? null;
}
function isFloatingControlTarget(target) {
  return target instanceof Element && target.closest(".dialkit-color-popover, .dialkit-image-popover, .dialkit-select-dropdown") !== null;
}
function clipBar(section, clipKey) {
  if (!section) return null;
  for (const bar of Array.from(section.querySelectorAll("[data-clip-key]"))) {
    if (bar.dataset.clipKey === clipKey) return bar;
  }
  return null;
}
function clipAnchorRect(section, clipKey, stepKey) {
  const bar = clipBar(section, clipKey);
  if (!bar) return null;
  const anchor = stepKey && bar.querySelector(`[data-step="${stepKey}"]`) || bar;
  const { left, top, right, bottom, width, height } = anchor.getBoundingClientRect();
  return { left, top, right, bottom, width, height };
}
function returnFocusToClip(section, clipKey) {
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest(".dialkit-timeline-popover")) return;
  clipBar(section, clipKey)?.focus({ preventScroll: true });
}

// src/color-control.ts
function element(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  if (el instanceof HTMLButtonElement) el.type = "button";
  return el;
}
function mountColorControl(host, initial, presentation = "popover") {
  const inline = presentation === "inline";
  let props = initial;
  let color = parseColor(props.value) ?? { l: 0, c: 0, h: 0, a: 1 };
  let format = colorFormat(props.value);
  let popup;
  let stopPosition;
  let paintFrame = 0;
  let updatePicker = () => {
  };
  const row = element("div", "dialkit-color-control");
  const label = element("span", "dialkit-color-label");
  const inputs = element("div", "dialkit-color-inputs");
  const valueInput = element("input", "dialkit-color-value");
  valueInput.type = "text";
  valueInput.spellcheck = false;
  valueInput.autocomplete = "off";
  const swatch = element("button", "dialkit-color-swatch");
  swatch.setAttribute("aria-haspopup", "dialog");
  swatch.setAttribute("aria-expanded", "false");
  inputs.append(valueInput, swatch);
  row.append(label, inputs);
  host.append(row);
  if (inline) row.style.display = "none";
  const render = () => {
    label.textContent = props.label;
    valueInput.setAttribute("aria-label", `${props.label} color value`);
    if (document.activeElement !== valueInput) valueInput.value = props.value;
    valueInput.title = props.value;
    swatch.style.setProperty("--dial-color", props.value);
    swatch.setAttribute("aria-label", `Pick ${props.label.toLowerCase()} color`);
    updatePicker();
  };
  const commit = (next, nextFormat = format) => {
    format = nextFormat;
    color = format === "oklch" ? next : fitGamut(next, format === "p3" ? "p3" : "srgb");
    const value = formatColor(color, format);
    props = { ...props, value };
    render();
    props.onChange(value);
  };
  const acceptText = (input) => {
    const parsed = parseColor(input.value);
    if (!parsed) {
      input.setAttribute("aria-invalid", "true");
      input.title = "Enter a hex, RGB, HSL, OKLCH, or Display P3 color";
      return false;
    }
    input.removeAttribute("aria-invalid");
    color = parsed;
    format = colorFormat(input.value);
    const value = input.value.trim();
    props = { ...props, value };
    render();
    props.onChange(value);
    return true;
  };
  valueInput.addEventListener("change", () => acceptText(valueInput));
  valueInput.addEventListener("blur", () => {
    if (valueInput.getAttribute("aria-invalid")) {
      valueInput.value = props.value;
      valueInput.removeAttribute("aria-invalid");
    }
  });
  valueInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      if (acceptText(valueInput)) valueInput.blur();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      valueInput.value = props.value;
      valueInput.removeAttribute("aria-invalid");
      valueInput.blur();
    }
    e.stopPropagation();
  });
  const close = (restoreFocus = false) => {
    stopPosition?.();
    stopPosition = void 0;
    cancelAnimationFrame(paintFrame);
    popup?.remove();
    popup = void 0;
    updatePicker = () => {
    };
    delete row.dataset.open;
    swatch.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("focusin", focusOutside);
    if (restoreFocus) swatch.focus({ preventScroll: true });
  };
  const outside = (e) => {
    if (!popup?.contains(e.target) && !row.contains(e.target)) close();
  };
  const focusOutside = (e) => {
    if (!popup?.contains(e.target) && !row.contains(e.target)) close();
  };
  const open = () => {
    if (popup) {
      if (!inline) close();
      return;
    }
    const root = inline ? host : getDialKitPortalRoot(host) ?? host;
    popup = element("div", "dialkit-color-popover");
    popup.dataset.presentation = presentation;
    popup.style.position = inline ? "static" : "fixed";
    popup.setAttribute("role", inline ? "group" : "dialog");
    popup.setAttribute("aria-label", `${props.label} color picker`);
    const plane = element("div", "dialkit-color-plane");
    plane.setAttribute("role", "group");
    plane.setAttribute("aria-label", "Color field; use arrow keys to adjust saturation and lightness");
    plane.tabIndex = 0;
    const canvas = element("canvas", "dialkit-color-canvas");
    canvas.width = 252;
    canvas.height = 160;
    canvas.setAttribute("aria-hidden", "true");
    const marker = element("span", "dialkit-color-marker");
    marker.setAttribute("aria-hidden", "true");
    plane.append(canvas, marker);
    const tracks = element("div", "dialkit-color-tracks");
    function track(name, max, step, className) {
      const line = element("label", "dialkit-color-track-row");
      const nameEl = element("span", "", name);
      const input = element("input", `dialkit-color-track ${className}`);
      input.type = "range";
      input.min = "0";
      input.max = String(max);
      input.step = String(step);
      input.setAttribute("aria-label", name);
      line.append(nameEl, input);
      tracks.append(line);
      return input;
    }
    const hue = track("Hue", 360, 0.1, "dialkit-color-hue");
    const opacity = track("Opacity", 100, 1, "dialkit-color-opacity");
    hue.addEventListener("input", () => {
      const h = Number(hue.value);
      commit({ ...color, h, c: saturation * maxChroma(color.l, h, planeSpace()) });
    });
    opacity.addEventListener("input", () => commit({ ...color, a: Number(opacity.value) / 100 }));
    const formatRow = element("div", "dialkit-labeled-control dialkit-color-format-row");
    const formats = element("div", "dialkit-segmented dialkit-color-formats");
    formatRow.append(formats);
    formats.setAttribute("role", "radiogroup");
    formats.addEventListener("keydown", handleSegmentKey);
    formats.setAttribute("aria-label", "Color format");
    const formatPill = element("div", "dialkit-segmented-pill");
    formatPill.setAttribute("aria-hidden", "true");
    formats.append(formatPill);
    const formatButtons = ["hex", "oklch", "p3"].map((f) => {
      const button = element("button", "dialkit-segmented-button dialkit-color-format", f === "p3" ? "Display P3" : f === "hex" ? "Hex" : "OKLCH");
      button.type = "button";
      button.setAttribute("role", "radio");
      button.addEventListener("click", () => commit(color, f));
      formats.append(button);
      return button;
    });
    const output = element("input", "dialkit-color-css-input");
    output.type = "text";
    output.spellcheck = false;
    output.setAttribute("aria-label", "CSS color");
    output.addEventListener("change", () => acceptText(output));
    output.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        acceptText(output);
      }
    });
    let lastHue = -1;
    let lastSpace = "";
    let lastHueTrack = "";
    let saturation = 0;
    const planeSpace = () => format === "hex" ? "srgb" : "p3";
    const ctx = canvas.getContext("2d", { colorSpace: "display-p3" });
    const canvasSpace = ctx?.getContextAttributes?.().colorSpace === "display-p3" ? "p3" : "srgb";
    const paint = () => {
      if (!ctx) return;
      const space = planeSpace();
      if (lastHue === color.h && lastSpace === space) return;
      lastHue = color.h;
      lastSpace = space;
      const pixels = ctx.createImageData(canvas.width, canvas.height);
      for (let y = 0; y < canvas.height; y++) {
        const l = 1 - y / (canvas.height - 1);
        const max = maxChroma(l, color.h, space);
        for (let x = 0; x < canvas.width; x++) {
          const sample = { l, c: x / (canvas.width - 1) * max, h: color.h, a: 1 };
          const rgb = colorToRgb(sample, canvasSpace);
          const index = (y * canvas.width + x) * 4;
          rgb.forEach((n, i) => {
            pixels.data[index + i] = Math.round(clamp(n) * 255);
          });
          pixels.data[index + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
    };
    updatePicker = () => {
      popup?.setAttribute("aria-label", `${props.label} color picker`);
      const max = maxChroma(color.l, color.h, planeSpace());
      if (max > 0) saturation = clamp(color.c / max);
      marker.style.left = `${saturation * 100}%`;
      marker.style.top = `${(1 - color.l) * 100}%`;
      marker.style.background = formatColor({ ...color, a: 1 }, "oklch");
      hue.value = String(color.h);
      opacity.value = String(color.a * 100);
      hue.setAttribute("aria-valuetext", `${Math.round(color.h)} degrees`);
      opacity.setAttribute("aria-valuetext", `${Math.round(color.a * 100)} percent`);
      const hueTrackKey = `${color.l.toFixed(5)}:${saturation.toFixed(5)}:${planeSpace()}`;
      if (hueTrackKey !== lastHueTrack) {
        lastHueTrack = hueTrackKey;
        const stops = Array.from({ length: 73 }, (_, i) => {
          const h = i * 5;
          return formatColor({ l: color.l, c: saturation * maxChroma(color.l, h, planeSpace()), h, a: 1 }, "oklch");
        });
        hue.style.setProperty("--dial-color-track-bg", `linear-gradient(to right in oklab, ${stops.join(", ")})`);
      }
      hue.style.setProperty("--dial-color-thumb", formatColor({ ...color, a: 1 }, "oklch"));
      opacity.style.setProperty("--dial-color-thumb", formatColor(color, "oklch"));
      opacity.style.setProperty("--dial-color-opaque", formatColor({ ...color, a: 1 }, "oklch"));
      formatButtons.forEach((button, i) => {
        const active = ["hex", "oklch", "p3"][i] === format;
        button.setAttribute("aria-checked", String(active));
        button.tabIndex = active ? 0 : -1;
        button.dataset.active = String(active);
        if (active) formatPill.style.transform = `translateX(${i * 100}%)`;
      });
      if (document.activeElement !== output) {
        output.value = props.value;
        output.removeAttribute("aria-invalid");
      }
      output.title = props.value;
      cancelAnimationFrame(paintFrame);
      paintFrame = requestAnimationFrame(paint);
    };
    const move = (e) => {
      const rect = plane.getBoundingClientRect();
      const l = 1 - clamp((e.clientY - rect.top) / rect.height);
      saturation = clamp((e.clientX - rect.left) / rect.width);
      commit({ ...color, l, c: saturation * maxChroma(l, color.h, planeSpace()) });
    };
    plane.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      plane.focus({ preventScroll: true });
      plane.setPointerCapture(e.pointerId);
      move(e);
    });
    plane.addEventListener("keydown", (e) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.01;
      const l = clamp(color.l + (e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0));
      saturation = clamp(saturation + (e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0));
      commit({ ...color, l, c: saturation * maxChroma(l, color.h, planeSpace()) });
    });
    plane.addEventListener("pointermove", (e) => {
      if (plane.hasPointerCapture(e.pointerId)) move(e);
    });
    plane.addEventListener("pointerup", (e) => {
      if (plane.hasPointerCapture(e.pointerId)) plane.releasePointerCapture(e.pointerId);
    });
    popup.addEventListener("keydown", (e) => {
      if (inline) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
      if (e.key === "Tab") {
        const first = formatButtons.find((button) => button.tabIndex === 0);
        if (e.shiftKey && document.activeElement === first || !e.shiftKey && document.activeElement === output) {
          swatch.focus({ preventScroll: true });
          close();
        }
      }
      e.stopPropagation();
    });
    popup.append(formatRow, plane, tracks, output);
    root.append(popup);
    const updatePosition = () => {
      if (!popup) return;
      if (!host.isConnected || row.getClientRects().length === 0) {
        close();
        return;
      }
      const p = getDropdownPosition(row, root, { dropdownHeight: popup.scrollHeight + 2, width: 280, maxHeight: 480, preferSide: true, fixed: true, gap: 8 });
      Object.assign(popup.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, maxHeight: `${p.maxHeight}px`, transformOrigin: p.above ? "bottom" : "top" });
    };
    updatePicker();
    if (inline) return;
    stopPosition = observeDropdownPosition(row, updatePosition, () => popup);
    row.dataset.open = "true";
    swatch.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", focusOutside);
    formatButtons.find((button) => button.getAttribute("aria-checked") === "true")?.focus({ preventScroll: true });
  };
  swatch.addEventListener("click", open);
  render();
  if (inline) open();
  return {
    update(next) {
      const parsed = parseColor(next.value);
      if (parsed && next.value !== props.value) {
        color = { ...parsed, h: parsed.c < 1e-7 ? color.h : parsed.h };
        format = colorFormat(next.value);
      }
      props = next;
      render();
    },
    destroy() {
      close();
      row.remove();
    }
  };
}

// src/solid/components/ColorControl.tsx
var _tmpl$11 = /* @__PURE__ */ _$template3(`<div class=dialkit-color-host>`);
function ColorControl(props) {
  let host;
  let control;
  onMount2(() => {
    control = mountColorControl(host, {
      ...props
    });
    createEffect6(() => control?.update({
      label: props.label,
      value: props.value,
      onChange: props.onChange
    }));
  });
  onCleanup7(() => control?.destroy());
  return (() => {
    var _el$ = _tmpl$11();
    var _ref$ = host;
    typeof _ref$ === "function" ? _$use3(_ref$, _el$) : host = _el$;
    return _el$;
  })();
}

// src/solid/components/ImageControl.tsx
import { template as _$template4 } from "solid-js/web";
import { use as _$use4 } from "solid-js/web";
import { createEffect as createEffect7, onCleanup as onCleanup8, onMount as onMount3 } from "solid-js";

// src/image-control.ts
var imageControlId = 0;
var MAX_FILE_SIZE = 10 * 1024 * 1024;
function element2(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  if (tag === "button") el.type = "button";
  return el;
}
function icon(kind) {
  const svg2 = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg2.setAttribute("viewBox", "0 0 24 24");
  svg2.setAttribute("fill", "none");
  svg2.setAttribute("stroke", "currentColor");
  svg2.setAttribute("stroke-width", "1.5");
  svg2.setAttribute("stroke-linecap", "round");
  svg2.setAttribute("stroke-linejoin", "round");
  svg2.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg2.namespaceURI, "path");
  path.setAttribute("d", kind === "upload" ? "M12 16V3m-4 4 4-4 4 4M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5" : "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-2 13 5-5 4 4 3-3 6 6M15 7h.01");
  svg2.append(path);
  return svg2;
}
function imageLabel(value) {
  if (!value) return "No image";
  if (value.startsWith("data:") || value.startsWith("blob:")) return "Uploaded image";
  const name = value.split(/[?#]/)[0].split("/").filter(Boolean).pop();
  try {
    return name ? decodeURIComponent(name) : "Image";
  } catch {
    return name || "Image";
  }
}
function imageOptions(options = [], uploaded = [], value = "") {
  const unique = /* @__PURE__ */ new Map();
  for (const option of [...options, ...uploaded]) {
    const item = typeof option === "string" ? { value: option, label: imageLabel(option) } : option;
    if (item.value && !unique.has(item.value)) unique.set(item.value, item);
  }
  if (value && !unique.has(value)) unique.set(value, { value, label: imageLabel(value) });
  return [...unique.values()];
}
function preview(className) {
  const frame = element2("span", `dialkit-image-frame ${className}`);
  const fallback = element2("span", "dialkit-image-fallback");
  fallback.append(icon("image"));
  const img = element2("img", "dialkit-image-img");
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  img.hidden = true;
  frame.append(fallback, img);
  let current2;
  img.addEventListener("load", () => {
    img.hidden = false;
    fallback.hidden = true;
    frame.removeAttribute("title");
  });
  img.addEventListener("error", () => {
    img.hidden = true;
    fallback.hidden = false;
    frame.title = "Image unavailable";
  });
  return {
    frame,
    update(value) {
      if (value === current2) return;
      current2 = value;
      img.hidden = true;
      fallback.hidden = false;
      frame.removeAttribute("title");
      if (value) img.src = value;
      else img.removeAttribute("src");
    }
  };
}
function mountImageControl(host, initial, presentation = "popover") {
  const inline = presentation === "inline";
  let props = initial;
  const uploaded = [];
  let popup;
  let stopPosition;
  let updatePicker = () => {
  };
  let resetUpload = () => {
  };
  let reader;
  let uploadRequest = 0;
  const popupId = `dialkit-image-picker-${++imageControlId}`;
  const trigger = element2("button", "dialkit-image-control");
  const label = element2("span", "dialkit-image-label");
  const name = element2("span", "dialkit-image-value");
  const thumbnail = preview("dialkit-image-thumbnail");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  trigger.append(label, name, thumbnail.frame);
  const fileInput = element2("input", "dialkit-image-file");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.hidden = true;
  host.append(trigger, fileInput);
  if (inline) trigger.style.display = "none";
  const choices = () => imageOptions(props.options, uploaded, props.value);
  const render = () => {
    label.textContent = props.label;
    name.textContent = choices().find((item) => item.value === props.value)?.label ?? "No image";
    trigger.setAttribute("aria-label", `Choose ${props.label.toLowerCase()} image: ${name.textContent}`);
    thumbnail.update(props.value);
    updatePicker();
  };
  const commit = (value) => {
    props = { ...props, value };
    render();
    props.onChange(value);
  };
  const close = (restoreFocus = false) => {
    uploadRequest++;
    reader?.abort();
    reader = void 0;
    fileInput.onchange = null;
    stopPosition?.();
    stopPosition = void 0;
    popup?.remove();
    popup = void 0;
    updatePicker = () => {
    };
    resetUpload = () => {
    };
    delete trigger.dataset.open;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("focusin", focusOutside);
    if (restoreFocus) trigger.focus({ preventScroll: true });
  };
  const outside = (event) => {
    if (!popup?.contains(event.target) && !host.contains(event.target)) close();
  };
  const focusOutside = (event) => {
    if (!popup?.contains(event.target) && !host.contains(event.target)) close();
  };
  const open = () => {
    if (popup) {
      if (!inline) close();
      return;
    }
    const root = inline ? host : getDialKitPortalRoot(host) ?? host;
    popup = element2("div", "dialkit-image-popover");
    popup.dataset.presentation = presentation;
    popup.style.position = inline ? "static" : "fixed";
    popup.id = popupId;
    popup.setAttribute("role", inline ? "group" : "dialog");
    const heading = element2("div", "dialkit-image-heading");
    const title = element2("span", "dialkit-image-title");
    const clear = element2("button", "dialkit-image-clear", "Remove");
    clear.addEventListener("click", () => {
      commit("");
      if (!inline) close(true);
    });
    heading.append(title, clear);
    const grid = element2("div", "dialkit-image-grid");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", "Available images");
    const empty = element2("div", "dialkit-image-empty", "Choose an image to get started.");
    const upload = element2("button", "dialkit-button dialkit-image-upload");
    const uploadText = element2("span", "", "Upload image");
    upload.append(icon("upload"), uploadText);
    const status = element2("div", "dialkit-image-status");
    status.setAttribute("role", "status");
    status.hidden = true;
    upload.addEventListener("click", () => {
      if (!busy) fileInput.click();
    });
    let buttons = [];
    let previousItems = [];
    let busy = false;
    const setBusy = (next) => {
      busy = next;
      upload.setAttribute("aria-disabled", String(next));
      uploadText.textContent = next ? "Loading image\u2026" : "Upload image";
      grid.setAttribute("aria-busy", String(next));
    };
    resetUpload = () => {
      uploadRequest++;
      reader?.abort();
      reader = void 0;
      setBusy(false);
      status.hidden = true;
    };
    const acceptFile = (file) => {
      if (busy) return;
      status.hidden = true;
      if (!file.type.startsWith("image/") || file.size > MAX_FILE_SIZE) {
        status.textContent = file.size > MAX_FILE_SIZE ? "Choose an image smaller than 10 MB." : "Choose an image file, such as PNG, JPG, WebP, GIF, or SVG.";
        status.hidden = false;
        return;
      }
      const request = ++uploadRequest;
      setBusy(true);
      const fail = () => {
        if (request !== uploadRequest) return;
        setBusy(false);
        status.textContent = "This image could not be opened. Try another file.";
        status.hidden = false;
      };
      reader = new FileReader();
      reader.addEventListener("error", fail);
      reader.addEventListener("load", () => {
        if (request !== uploadRequest) return;
        const value = reader?.result;
        reader = void 0;
        if (typeof value !== "string") {
          fail();
          return;
        }
        const check = new Image();
        check.onerror = fail;
        check.onload = () => {
          if (request !== uploadRequest) return;
          setBusy(false);
          if (!uploaded.some((item) => item.value === value)) uploaded.push({ value, label: file.name });
          commit(value);
          buttons.find((button) => button.getAttribute("aria-pressed") === "true")?.focus({ preventScroll: true });
        };
        check.src = value;
      });
      reader.readAsDataURL(file);
    };
    fileInput.onchange = () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) acceptFile(file);
    };
    popup.addEventListener("dragover", (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      popup.dataset.dragging = "true";
    });
    popup.addEventListener("dragleave", (event) => {
      if (!popup?.contains(event.relatedTarget)) delete popup.dataset.dragging;
    });
    popup.addEventListener("drop", (event) => {
      event.preventDefault();
      delete popup.dataset.dragging;
      const file = event.dataTransfer?.files[0];
      if (file) acceptFile(file);
    });
    grid.addEventListener("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const index = buttons.indexOf(document.activeElement);
      if (index < 0) return;
      const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
      const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowDown" ? index + columns : event.key === "ArrowUp" ? index - columns : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : void 0;
      if (next === void 0) return;
      event.preventDefault();
      const button = buttons[Math.max(0, Math.min(buttons.length - 1, next))];
      buttons.forEach((item) => {
        item.tabIndex = item === button ? 0 : -1;
      });
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "nearest" });
    });
    popup.addEventListener("keydown", (event) => {
      if (inline) return;
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
      if (event.key === "Tab") {
        const first = clear.hidden ? buttons.find((button) => button.tabIndex === 0) ?? upload : clear;
        if (event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === upload) {
          const next = adjacentTabStop(trigger, event.shiftKey);
          close(true);
          if (next) {
            event.preventDefault();
            next.focus();
          }
        }
      }
    });
    updatePicker = () => {
      popup?.setAttribute("aria-label", `${props.label} image picker`);
      title.textContent = props.label;
      clear.hidden = !props.value;
      clear.setAttribute("aria-label", `Remove ${props.label.toLowerCase()} image`);
      const items = choices();
      empty.hidden = items.length > 0;
      grid.hidden = items.length === 0;
      if (items.length !== previousItems.length || items.some((item, i) => item.value !== previousItems[i].value || item.label !== previousItems[i].label)) {
        const focusedIndex = buttons.indexOf(document.activeElement);
        previousItems = items;
        buttons = items.map((item) => {
          const button = element2("button", "dialkit-image-option");
          button.setAttribute("aria-label", item.label);
          button.title = item.label;
          const thumb = preview("dialkit-image-option-preview");
          thumb.update(item.value);
          button.append(thumb.frame);
          button.addEventListener("click", () => {
            resetUpload();
            commit(item.value);
          });
          return button;
        });
        grid.replaceChildren(...buttons);
        if (focusedIndex >= 0) buttons[Math.min(focusedIndex, buttons.length - 1)]?.focus({ preventScroll: true });
      }
      const selected = items.findIndex((item) => item.value === props.value);
      buttons.forEach((button, index) => {
        button.setAttribute("aria-pressed", String(index === selected));
        button.tabIndex = index === Math.max(0, selected) ? 0 : -1;
      });
    };
    popup.append(heading, grid, empty, upload, status);
    root.append(popup);
    render();
    const position = () => {
      if (!popup) return;
      if (!host.isConnected || trigger.getClientRects().length === 0) {
        close();
        return;
      }
      const p = getDropdownPosition(trigger, root, { dropdownHeight: popup.scrollHeight + 2, width: 320, maxHeight: 560, preferSide: true, fixed: true, gap: 8 });
      Object.assign(popup.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, maxHeight: `${p.maxHeight}px`, transformOrigin: p.above ? "bottom" : "top" });
    };
    if (inline) return;
    stopPosition = observeDropdownPosition(trigger, position, () => popup);
    trigger.dataset.open = "true";
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", popupId);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", focusOutside);
    (buttons.find((button) => button.tabIndex === 0) ?? upload).focus({ preventScroll: true });
  };
  trigger.addEventListener("click", open);
  trigger.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key === "ArrowDown" && !popup) {
      event.preventDefault();
      open();
    }
  });
  render();
  if (inline) open();
  return {
    update(next) {
      if (next.value !== props.value) resetUpload();
      props = next;
      render();
    },
    destroy() {
      close();
      fileInput.onchange = null;
      trigger.remove();
      fileInput.remove();
    }
  };
}

// src/solid/components/ImageControl.tsx
var _tmpl$12 = /* @__PURE__ */ _$template4(`<div class=dialkit-image-host>`);
function ImageControl(props) {
  let host;
  let control;
  onMount3(() => {
    control = mountImageControl(host, {
      ...props
    });
    createEffect7(() => control?.update({
      label: props.label,
      value: props.value,
      options: props.options,
      onChange: props.onChange
    }));
  });
  onCleanup8(() => control?.destroy());
  return (() => {
    var _el$ = _tmpl$12();
    var _ref$ = host;
    typeof _ref$ === "function" ? _$use4(_ref$, _el$) : host = _el$;
    return _el$;
  })();
}

// src/solid/components/DialPad.tsx
import { template as _$template5 } from "solid-js/web";
import { use as _$use5 } from "solid-js/web";
import { createEffect as createEffect8, onCleanup as onCleanup9, onMount as onMount4 } from "solid-js";

// src/dial-pad-control.ts
var nextId = 0;
function element3(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}
function mountDialPad(host, initial) {
  let props = initial;
  let value = normalizePadValue(props.value, props);
  let drag;
  const root = element3("div", "dialkit-pad");
  const fields = element3("div", "dialkit-pad-fields");
  const caption = element3("div", "dialkit-pad-caption");
  const label = element3("span", "dialkit-pad-label");
  caption.append(label);
  fields.append(caption);
  const surface = element3("div", "dialkit-pad-surface");
  surface.tabIndex = 0;
  surface.setAttribute("role", "group");
  const plane = element3("div", "dialkit-pad-plane");
  plane.setAttribute("aria-hidden", "true");
  const grid = element3("div", "dialkit-pad-grid");
  grid.setAttribute("aria-hidden", "true");
  for (let index = 1; index < PAD_GRID_DIVISIONS; index++) {
    const vertical = element3("span", "dialkit-pad-grid-line dialkit-pad-grid-vertical");
    const horizontal = element3("span", "dialkit-pad-grid-line dialkit-pad-grid-horizontal");
    vertical.style.left = `${index / PAD_GRID_DIVISIONS * 100}%`;
    horizontal.style.top = `${index / PAD_GRID_DIVISIONS * 100}%`;
    grid.append(vertical, horizontal);
  }
  const center = element3("span", "dialkit-pad-center");
  const point = element3("span", "dialkit-pad-point");
  plane.append(center, point);
  surface.append(grid, plane);
  const instructions = element3("span", "dialkit-pad-instructions", "Arrow keys adjust each axis. Shift adjusts by ten steps. Home resets both axes. Hold Shift while dragging to lock an axis.");
  instructions.id = `dialkit-pad-help-${++nextId}`;
  surface.setAttribute("aria-describedby", instructions.id);
  const inputs = ["x", "y"].map((axis) => {
    const field = element3("label", "dialkit-pad-field");
    const name = element3("span", "dialkit-pad-axis");
    const input = element3("input", "dialkit-pad-value");
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("role", "spinbutton");
    field.append(name, input);
    fields.append(field);
    input.addEventListener("focus", () => input.select());
    input.addEventListener("blur", () => {
      const number2 = input.value.trim() === "" ? NaN : Number(input.value);
      if (Number.isFinite(number2)) commit({ ...value, [axis]: number2 });
      input.value = String(value[axis]);
    });
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        if (event.key === "Escape") input.value = String(value[axis]);
        input.blur();
        surface.focus({ preventScroll: true });
      } else if (!event.altKey && !event.metaKey && !event.ctrlKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        const range = resolvePadAxis(props[axis]);
        const draft = input.value.trim() === "" ? NaN : Number(input.value);
        const current2 = Number.isFinite(draft) ? draft : value[axis];
        const direction = event.key === "ArrowUp" ? 1 : -1;
        commit({ ...value, [axis]: snapPadAxis(current2 + direction * range.step * (event.shiftKey ? 10 : 1), range) });
        input.value = String(value[axis]);
      }
    });
    return { axis, name, input };
  });
  root.append(fields, surface, instructions);
  host.append(root);
  function render() {
    label.textContent = props.label;
    label.title = props.label;
    const names = { x: props.labels?.x ?? "X", y: props.labels?.y ?? "Y" };
    surface.setAttribute("aria-label", `${props.label}: ${names.x} ${value.x}, ${names.y} ${value.y}`);
    inputs.forEach(({ axis, name, input }) => {
      const range = resolvePadAxis(props[axis]);
      name.textContent = names[axis];
      name.title = names[axis];
      input.setAttribute("aria-label", `${props.label} ${names[axis]}`);
      input.setAttribute("aria-valuemin", String(range.min));
      input.setAttribute("aria-valuemax", String(range.max));
      input.setAttribute("aria-valuenow", String(value[axis]));
      if (document.activeElement !== input) input.value = String(value[axis]);
      const fraction = (value[axis] - range.min) / (range.max - range.min);
      point.style[axis === "x" ? "left" : "top"] = `${(axis === "x" ? fraction : 1 - fraction) * 100}%`;
    });
  }
  function commit(next) {
    const normalized = normalizePadValue(next, props);
    if (normalized.x === value.x && normalized.y === value.y) return;
    value = normalized;
    render();
    props.onChange({ ...value });
  }
  function endDrag() {
    const id = drag?.id;
    drag = void 0;
    delete surface.dataset.dragging;
    if (id !== void 0 && surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  }
  function move(event, released = false) {
    if (!drag || event.pointerId !== drag.id) return;
    if (Math.max(Math.abs(event.clientX - drag.start.x), Math.abs(event.clientY - drag.start.y)) >= 3) {
      drag.moved = true;
      surface.dataset.dragging = "true";
    }
    const bounds = plane.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    let x = event.clientX - drag.offset.x;
    let y = event.clientY - drag.offset.y;
    if (released && !drag.moved && !event.shiftKey) {
      const gridBounds = grid.getBoundingClientRect();
      const intersection = padGridIntersection(event.clientX - gridBounds.left, event.clientY - gridBounds.top, gridBounds.width, gridBounds.height);
      if (intersection) {
        x = gridBounds.left + intersection.x;
        y = gridBounds.top + intersection.y;
      }
    }
    const next = padValueFromPoint(
      (x - bounds.left) / bounds.width,
      (y - bounds.top) / bounds.height,
      props
    );
    if (event.shiftKey) {
      if (!drag.lock) {
        const dx = Math.abs(event.clientX - drag.start.x);
        const dy = Math.abs(event.clientY - drag.start.y);
        if (Math.max(dx, dy) < 3) return;
        drag.lock = dx >= dy ? "x" : "y";
        drag.lockValue = { ...value };
      }
      const fixed = drag.lock === "x" ? "y" : "x";
      next[fixed] = drag.lockValue[fixed];
    } else {
      drag.lock = void 0;
      drag.lockValue = void 0;
    }
    commit(next);
  }
  surface.addEventListener("dblclick", () => commit(normalizePadValue(void 0, props)));
  surface.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    surface.focus({ preventScroll: true });
    const bounds = point.getBoundingClientRect();
    const onPoint = event.target === point;
    drag = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      value: { ...value },
      offset: onPoint ? { x: event.clientX - bounds.left - bounds.width / 2, y: event.clientY - bounds.top - bounds.height / 2 } : { x: 0, y: 0 },
      moved: false
    };
    surface.setPointerCapture(event.pointerId);
    move(event);
  });
  surface.addEventListener("pointermove", move);
  surface.addEventListener("pointerup", (event) => {
    if (event.pointerId !== drag?.id) return;
    move(event, true);
    endDrag();
  });
  surface.addEventListener("pointercancel", (event) => {
    if (event.pointerId === drag?.id) endDrag();
  });
  surface.addEventListener("lostpointercapture", (event) => {
    if (event.pointerId === drag?.id) endDrag();
  });
  surface.addEventListener("keydown", (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const next = padValueFromKey(value, event.key, event.shiftKey, props);
    if (next || event.key === "Home" || event.key === "Escape" && drag) {
      event.preventDefault();
      event.stopPropagation();
      if (next) commit(next);
      else if (event.key === "Home") {
        endDrag();
        commit(normalizePadValue(void 0, props));
      } else if (drag) {
        const start = drag.value;
        endDrag();
        commit(start);
      }
    }
  });
  render();
  return {
    update(next) {
      props = next;
      value = normalizePadValue(next.value, props);
      render();
    },
    destroy() {
      endDrag();
      root.remove();
    }
  };
}

// src/solid/components/DialPad.tsx
var _tmpl$13 = /* @__PURE__ */ _$template5(`<div class=dialkit-pad-host>`);
function DialPad(props) {
  let host;
  let control;
  onMount4(() => {
    control = mountDialPad(host, {
      ...props
    });
    createEffect8(() => control?.update({
      label: props.label,
      value: props.value,
      x: props.x,
      y: props.y,
      labels: props.labels,
      onChange: props.onChange
    }));
  });
  onCleanup9(() => control?.destroy());
  return (() => {
    var _el$ = _tmpl$13();
    var _ref$ = host;
    typeof _ref$ === "function" ? _$use5(_ref$, _el$) : host = _el$;
    return _el$;
  })();
}

// src/solid/components/SelectControl.tsx
import { template as _$template6 } from "solid-js/web";
import { delegateEvents as _$delegateEvents3 } from "solid-js/web";
import { style as _$style } from "solid-js/web";
import { effect as _$effect3 } from "solid-js/web";
import { createComponent as _$createComponent4 } from "solid-js/web";
import { setAttribute as _$setAttribute3 } from "solid-js/web";
import { memo as _$memo3 } from "solid-js/web";
import { insert as _$insert3 } from "solid-js/web";
import { use as _$use6 } from "solid-js/web";

// src/dropdown-keyboard.ts
var dropdownId = 0;
function observeDropdownKeyboard(trigger, getPopup, close, kind = "select") {
  let frame = 0;
  let dispose;
  let stopped = false;
  const connect = () => {
    if (stopped) return;
    const popup = getPopup();
    if (!popup?.isConnected) {
      frame = requestAnimationFrame(connect);
      return;
    }
    popup.inert = false;
    popup.removeAttribute("aria-hidden");
    popup.id || (popup.id = `dialkit-dropdown-${++dropdownId}`);
    popup.setAttribute("role", kind === "select" ? "listbox" : kind === "presets" ? "menu" : "dialog");
    popup.setAttribute("aria-label", trigger.getAttribute("aria-label") || trigger.querySelector(".dialkit-select-label")?.textContent?.trim() || trigger.getAttribute("title") || trigger.textContent?.trim() || "Options");
    popup.tabIndex = -1;
    trigger.setAttribute("aria-controls", popup.id);
    const selector = kind === "select" ? ".dialkit-select-option" : ".dialkit-preset-name, .dialkit-preset-delete, .dialkit-preset-create";
    let active;
    let activeIndex = 0;
    let query = "";
    let typedAt = 0;
    let leaving = false;
    const items = () => Array.from(popup.querySelectorAll(selector)).filter((el) => !el.hasAttribute("disabled"));
    const focusItem = (index) => {
      const options = items();
      activeIndex = Math.max(0, Math.min(options.length - 1, index));
      active = options[activeIndex];
      (active ?? popup).focus({ preventScroll: true });
      active?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    const refresh = () => {
      if (trigger.matches(":disabled")) {
        leaving = true;
        const previous = adjacentTabStop(trigger, true);
        close();
        queueMicrotask(() => previous?.focus());
        return;
      }
      const options = items();
      options.forEach((el) => {
        el.tabIndex = -1;
        el.setAttribute("role", kind === "select" ? "option" : !el.classList.contains("dialkit-preset-name") ? "menuitem" : "menuitemradio");
        if (kind === "select") el.setAttribute("aria-selected", el.dataset.selected ?? "false");
        else if (el.classList.contains("dialkit-preset-name")) el.setAttribute("aria-checked", el.parentElement?.dataset.active ?? "false");
      });
      if (active && !active.isConnected && !leaving) focusItem(activeIndex);
    };
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(popup, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-active", "data-selected"] });
    const restore = () => {
      leaving = true;
      trigger.focus({ preventScroll: true });
    };
    const keydown = (event) => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
      if (event.key === "Tab") {
        const next2 = adjacentTabStop(trigger, event.shiftKey);
        restore();
        close();
        if (next2) {
          event.preventDefault();
          event.stopPropagation();
          queueMicrotask(() => next2.focus());
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        restore();
        close();
        return;
      }
      const options = items();
      const index = options.indexOf(document.activeElement);
      const next = optionKeyIndex(event.key, Math.max(0, index), options.length);
      if (next !== void 0) {
        event.preventDefault();
        event.stopPropagation();
        focusItem(next);
        return;
      }
      if (["Enter", " "].includes(event.key) && index >= 0) {
        event.preventDefault();
        event.stopPropagation();
        options[index].click();
        return;
      }
      if (event.key.length === 1 && event.key !== " ") {
        const now = Date.now();
        query = now - typedAt < 700 ? query + event.key.toLocaleLowerCase() : event.key.toLocaleLowerCase();
        typedAt = now;
        const search = [...query].every((c) => c === query[0]) ? query[0] : query;
        for (let offset = search.length > 1 ? 0 : 1; offset <= options.length; offset++) {
          const candidate = (Math.max(0, index) + offset) % options.length;
          if (options[candidate]?.textContent?.trim().toLocaleLowerCase().startsWith(search)) {
            focusItem(candidate);
            break;
          }
        }
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const click = (event) => {
      const target = event.target.closest(selector);
      if (target && !target.classList.contains("dialkit-preset-delete")) restore();
    };
    const focusin = (event) => {
      const target = event.target;
      if (!leaving && !popup.contains(target) && !trigger.contains(target)) {
        leaving = true;
        close();
      }
    };
    popup.addEventListener("keydown", keydown);
    popup.addEventListener("click", click, true);
    document.addEventListener("focusin", focusin);
    let stopPosition;
    if (kind !== "select") {
      const root = getDialKitPortalRoot(trigger);
      if (root) {
        popup.dataset.theme = root.dataset.theme ?? "dark";
        const styles = getComputedStyle(root);
        for (const property of Array.from(styles)) {
          if (property.startsWith("--dial-")) popup.style.setProperty(property, styles.getPropertyValue(property));
        }
      }
      const position = () => {
        const pos = getDropdownPosition(trigger, root ?? document.body, { fixed: true, dropdownHeight: popup.scrollHeight + 2, width: kind === "help" ? 280 : trigger.getBoundingClientRect().width });
        Object.assign(popup.style, { position: "fixed", top: `${pos.top}px`, left: `${pos.left}px`, right: "auto", width: `${pos.width}px`, minWidth: "0", maxHeight: `${pos.maxHeight}px` });
      };
      stopPosition = observeDropdownPosition(trigger, position, () => popup);
    }
    const selected = items().findIndex((el) => el.dataset.selected === "true" || el.classList.contains("dialkit-preset-name") && el.parentElement?.dataset.active === "true");
    focusItem(Math.max(0, selected));
    dispose = () => {
      leaving = true;
      if (popup.contains(document.activeElement)) trigger.focus({ preventScroll: true });
      popup.inert = true;
      popup.setAttribute("aria-hidden", "true");
      observer.disconnect();
      stopPosition?.();
      popup.removeEventListener("keydown", keydown);
      popup.removeEventListener("click", click, true);
      document.removeEventListener("focusin", focusin);
      trigger.removeAttribute("aria-controls");
    };
  };
  frame = requestAnimationFrame(connect);
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    dispose?.();
  };
}

// src/solid/components/SelectControl.tsx
import { createSignal as createSignal6, createEffect as createEffect9, on as on3, onMount as onMount5, onCleanup as onCleanup10, Show as Show3, For } from "solid-js";
import { Portal } from "solid-js/web";
import { animate as animate3 } from "motion";
var _tmpl$14 = /* @__PURE__ */ _$template6(`<div class=dialkit-select-dropdown>`);
var _tmpl$23 = /* @__PURE__ */ _$template6(`<div class=dialkit-select-row><button class=dialkit-select-trigger type=button aria-haspopup=listbox><span class=dialkit-select-label></span><div class=dialkit-select-right><span class=dialkit-select-value></span><svg class=dialkit-select-chevron viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2.5 stroke-linecap=round stroke-linejoin=round><path>`);
var _tmpl$33 = /* @__PURE__ */ _$template6(`<button class=dialkit-select-option>`);
function toTitleCase(s) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}
function normalizeOptions(options) {
  return options.map((opt) => typeof opt === "string" ? {
    value: opt,
    label: toTitleCase(opt)
  } : opt);
}
function SelectControl(props) {
  const [pos, setPos] = createSignal6(null);
  const [portalTarget, setPortalTarget] = createSignal6(null);
  let triggerRef;
  let dropdownRef;
  let chevronRef;
  let chevronAnim = null;
  const normalized = () => normalizeOptions(props.options);
  const selectedOption = () => normalized().find((o) => o.value === props.value);
  const dropdown = createDropdownPresence((el, done) => animate3(el, {
    opacity: 0,
    y: pos()?.above ?? false ? 8 : -8,
    scale: 0.95
  }, {
    type: "spring",
    visualDuration: 0.15,
    bounce: 0,
    onComplete: done
  }));
  onMount5(() => {
    setPortalTarget(getDialKitPortalRoot(triggerRef) ?? document.body);
    onCleanup10(() => chevronAnim?.stop());
  });
  createEffect9(on3(dropdown.isOpen, (open) => {
    if (!chevronRef) return;
    chevronAnim?.stop();
    chevronAnim = animate3(chevronRef, {
      rotate: open ? 180 : 0
    }, {
      type: "spring",
      visualDuration: 0.2,
      bounce: 0.15
    });
  }, {
    defer: true
  }));
  const updatePos = () => {
    const root = portalTarget();
    if (!triggerRef || !root) return;
    const dropdownHeight = dropdownRef?.isConnected ? dropdownRef.scrollHeight + 2 : 10 + normalized().length * 36;
    setPos(getDropdownPosition(triggerRef, root, {
      dropdownHeight,
      fixed: true
    }));
  };
  createEffect9(() => {
    if (!dropdown.isOpen() || !triggerRef) return;
    onCleanup10(observeDropdownPosition(triggerRef, updatePos, () => dropdownRef));
    onCleanup10(observeDropdownKeyboard(triggerRef, () => dropdownRef, dropdown.close));
  });
  const openDropdown = () => {
    updatePos();
    dropdown.open();
  };
  createDropdownDismiss({
    isOpen: dropdown.isOpen,
    contains: (target) => triggerRef?.contains(target) || dropdown.contains(target),
    onDismiss: dropdown.close,
    onViewportChange: updatePos
  });
  const dropdownStyle = () => {
    const p = pos();
    if (!p) return {};
    return {
      position: "fixed",
      left: `${p.left}px`,
      top: `${p.top}px`,
      width: `${p.width}px`,
      "max-height": `${p.maxHeight}px`,
      "transform-origin": p.above ? "bottom" : "top"
    };
  };
  return (() => {
    var _el$ = _tmpl$23(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild, _el$4 = _el$3.nextSibling, _el$5 = _el$4.firstChild, _el$6 = _el$5.nextSibling, _el$7 = _el$6.firstChild;
    _el$2.$$keydown = (e) => openDropdownOnKey(e, openDropdown);
    _el$2.$$click = () => dropdown.isOpen() ? dropdown.close() : openDropdown();
    var _ref$ = triggerRef;
    typeof _ref$ === "function" ? _$use6(_ref$, _el$2) : triggerRef = _el$2;
    _$insert3(_el$3, () => props.label);
    _$insert3(_el$5, () => selectedOption()?.label ?? props.value);
    var _ref$2 = chevronRef;
    typeof _ref$2 === "function" ? _$use6(_ref$2, _el$6) : chevronRef = _el$6;
    _$setAttribute3(_el$7, "d", ICON_CHEVRON);
    _$insert3(_el$, _$createComponent4(Show3, {
      get when() {
        return !!portalTarget();
      },
      get children() {
        return _$createComponent4(Portal, {
          get mount() {
            return portalTarget();
          },
          get children() {
            return _$createComponent4(Show3, {
              get when() {
                return _$memo3(() => !!dropdown.mounted())() && pos();
              },
              get children() {
                var _el$8 = _tmpl$14();
                _$use6((el) => {
                  dropdownRef = el;
                  dropdown.setRef(el);
                  const above = pos()?.above ?? false;
                  animate3(el, {
                    opacity: [0, 1],
                    y: [above ? 8 : -8, 0],
                    scale: [0.95, 1]
                  }, {
                    type: "spring",
                    visualDuration: 0.15,
                    bounce: 0
                  });
                }, _el$8);
                _$insert3(_el$8, _$createComponent4(For, {
                  get each() {
                    return normalized();
                  },
                  children: (option) => (() => {
                    var _el$9 = _tmpl$33();
                    _el$9.$$click = () => {
                      props.onChange(option.value);
                      dropdown.close();
                    };
                    _$insert3(_el$9, () => option.label);
                    _$effect3(() => _$setAttribute3(_el$9, "data-selected", String(option.value === props.value)));
                    return _el$9;
                  })()
                }));
                _$effect3((_$p) => _$style(_el$8, dropdownStyle(), _$p));
                return _el$8;
              }
            });
          }
        });
      }
    }), null);
    _$effect3((_p$) => {
      var _v$ = String(dropdown.isOpen()), _v$2 = dropdown.isOpen(), _v$3 = !props.options.length;
      _v$ !== _p$.e && _$setAttribute3(_el$2, "data-open", _p$.e = _v$);
      _v$2 !== _p$.t && _$setAttribute3(_el$2, "aria-expanded", _p$.t = _v$2);
      _v$3 !== _p$.a && (_el$2.disabled = _p$.a = _v$3);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0
    });
    return _el$;
  })();
}
_$delegateEvents3(["click", "keydown"]);

// src/solid/components/Slider.tsx
import { template as _$template7 } from "solid-js/web";
import { delegateEvents as _$delegateEvents4 } from "solid-js/web";
import { setAttribute as _$setAttribute4 } from "solid-js/web";
import { memo as _$memo4 } from "solid-js/web";
import { createComponent as _$createComponent5 } from "solid-js/web";
import { className as _$className2 } from "solid-js/web";
import { effect as _$effect4 } from "solid-js/web";
import { insert as _$insert4 } from "solid-js/web";
import { use as _$use7 } from "solid-js/web";
import { setStyleProperty as _$setStyleProperty2 } from "solid-js/web";
import { createSignal as createSignal7, createEffect as createEffect10, onMount as onMount6, onCleanup as onCleanup11, Show as Show4 } from "solid-js";
import { animate as animate4, motionValue } from "motion";
var _tmpl$15 = /* @__PURE__ */ _$template7(`<div class=dialkit-slider-hashmark>`);
var _tmpl$24 = /* @__PURE__ */ _$template7(`<span>`);
var _tmpl$34 = /* @__PURE__ */ _$template7(`<div class=dialkit-slider-wrapper><div role=slider><div class=dialkit-slider-hashmarks></div><div class=dialkit-slider-fill></div><div class=dialkit-slider-handle style="transform:translateY(-50%) scaleX(0.25) scaleY(1);opacity:0"></div><span class=dialkit-slider-label>`);
var _tmpl$42 = /* @__PURE__ */ _$template7(`<input type=text class=dialkit-slider-input>`);
var CLICK_THRESHOLD = 3;
var DEAD_ZONE = 32;
var MAX_CURSOR_RANGE = 200;
var MAX_STRETCH = 8;
function Slider(props) {
  const min = () => props.min ?? 0;
  const max = () => props.max ?? 1;
  const step = () => props.step ?? 0.01;
  let wrapperRef;
  let trackRef;
  let fillRef;
  let handleRef;
  let labelRef;
  let valueSpanRef;
  let inputRef;
  let editingEnded = false;
  const [isInteracting, setIsInteracting] = createSignal7(false);
  const [isDragging, setIsDragging] = createSignal7(false);
  const [isHovered, setIsHovered] = createSignal7(false);
  const [isValueHovered, setIsValueHovered] = createSignal7(false);
  const [isValueEditable, setIsValueEditable] = createSignal7(false);
  const [showInput, setShowInput] = createSignal7(false);
  const [inputValue, setInputValue] = createSignal7("");
  const percentFromValue = (v) => {
    const range = max() - min();
    return range > 0 ? (v - min()) / range * 100 : 0;
  };
  const percentage = () => percentFromValue(props.value);
  const fillPercent = motionValue(percentage());
  const rubberStretchPx = motionValue(0);
  const handleOpacityMv = motionValue(0);
  const handleScaleXMv = motionValue(0.25);
  const handleScaleYMv = motionValue(1);
  const applyFillStyles = (pct) => {
    if (fillRef) fillRef.style.width = `${pct}%`;
    if (handleRef) handleRef.style.left = `max(5px, calc(${pct}% - 9px))`;
  };
  const applyRubberStyles = (stretch) => {
    if (!trackRef) return;
    trackRef.style.width = `calc(100% + ${Math.abs(stretch)}px)`;
    trackRef.style.transform = `translateX(${stretch < 0 ? stretch : 0}px)`;
  };
  const applyHandleVisualStyles = () => {
    if (!handleRef) return;
    handleRef.style.opacity = String(handleOpacityMv.get());
    handleRef.style.transform = `translateY(-50%) scaleX(${handleScaleXMv.get()}) scaleY(${handleScaleYMv.get()})`;
  };
  const isActive = () => isInteracting() || isHovered();
  let gesture = null;
  let wrapperRect = null;
  let scaleVal = 1;
  let hoverTimeout = null;
  let snapAnim = null;
  let springTarget = null;
  let rubberAnim = null;
  let handleOpacityAnim = null;
  let handleScaleXAnim = null;
  let handleScaleYAnim = null;
  const stopSpring = () => {
    snapAnim?.stop();
    snapAnim = null;
  };
  createEffect10(() => {
    const target = percentage();
    if (isInteracting()) return;
    if (snapAnim) {
      if (springTarget === target) return;
      stopSpring();
    }
    fillPercent.jump(target);
  });
  const positionToValue = (clientX) => {
    if (!wrapperRect) return props.value;
    const screenX = clientX - wrapperRect.left;
    const sceneX = screenX / scaleVal;
    const nativeWidth = wrapperRef ? wrapperRef.offsetWidth : wrapperRect.width;
    const percent = Math.max(0, Math.min(1, sceneX / nativeWidth));
    const rawValue = min() + percent * (max() - min());
    return Math.max(min(), Math.min(max(), rawValue));
  };
  const computeRubberStretch = (clientX, sign) => {
    if (!wrapperRect) return 0;
    const distancePast = sign < 0 ? wrapperRect.left - clientX : clientX - wrapperRect.right;
    const overflow = Math.max(0, distancePast - DEAD_ZONE);
    return sign * MAX_STRETCH * Math.sqrt(Math.min(overflow / MAX_CURSOR_RANGE, 1));
  };
  const handlePointerDown = (e) => {
    if (showInput() || gesture) return;
    const startValue = props.value;
    const startX = e.clientX;
    const startY = e.clientY;
    let isClick = true;
    gesture = startPointerGesture(e, e.currentTarget, {
      move(next) {
        const distance = Math.hypot(next.clientX - startX, next.clientY - startY);
        if (isClick && distance > CLICK_THRESHOLD) {
          isClick = false;
          setIsDragging(true);
        }
        if (isClick) return;
        if (wrapperRect) {
          if (next.clientX < wrapperRect.left) rubberStretchPx.jump(computeRubberStretch(next.clientX, -1));
          else if (next.clientX > wrapperRect.right) rubberStretchPx.jump(computeRubberStretch(next.clientX, 1));
          else rubberStretchPx.jump(0);
        }
        const newValue = positionToValue(next.clientX);
        stopSpring();
        fillPercent.jump(percentFromValue(newValue));
        props.onChange(roundValue(newValue, step(), min(), max()));
      },
      end(cancelled, last) {
        gesture = null;
        if (cancelled) {
          rubberStretchPx.jump(0);
          if (!isClick) props.onChange(startValue);
        } else {
          if (isClick && last) {
            const rawValue = positionToValue(last.clientX);
            const discreteSteps2 = (max() - min()) / step();
            const snappedValue = discreteSteps2 <= 10 ? Math.max(min(), Math.min(max(), min() + Math.round((rawValue - min()) / step()) * step())) : snapToDecile(rawValue, min(), max());
            const committed = roundValue(snappedValue, step(), min(), max());
            stopSpring();
            springTarget = percentFromValue(committed);
            snapAnim = animate4(fillPercent, springTarget, {
              type: "spring",
              stiffness: 300,
              damping: 25,
              mass: 0.8,
              onComplete: () => {
                snapAnim = null;
              }
            });
            props.onChange(committed);
          }
          if (rubberStretchPx.get() !== 0) {
            rubberAnim?.stop();
            rubberAnim = animate4(rubberStretchPx, 0, {
              type: "spring",
              visualDuration: 0.35,
              bounce: 0.15
            });
          }
        }
        setIsInteracting(false);
        setIsDragging(false);
      }
    });
    if (!gesture) return;
    e.preventDefault();
    setIsInteracting(true);
    if (wrapperRef) {
      wrapperRect = wrapperRef.getBoundingClientRect();
      scaleVal = wrapperRect.width / wrapperRef.offsetWidth;
    }
  };
  createEffect10(() => {
    const hovered = isValueHovered();
    const editing = showInput();
    const editable = isValueEditable();
    onCleanup11(() => {
      if (hoverTimeout) {
        clearTimeout(hoverTimeout);
        hoverTimeout = null;
      }
    });
    if (hovered && !editing && !editable) {
      hoverTimeout = setTimeout(() => setIsValueEditable(true), 800);
    } else if (!hovered && !editing) {
      setIsValueEditable(false);
    }
  });
  onCleanup11(() => {
    gesture?.(false);
    if (hoverTimeout) clearTimeout(hoverTimeout);
    snapAnim?.stop();
    rubberAnim?.stop();
    handleOpacityAnim?.stop();
    handleScaleXAnim?.stop();
    handleScaleYAnim?.stop();
  });
  onMount6(() => {
    const unsubFill = fillPercent.on("change", applyFillStyles);
    const unsubRubber = rubberStretchPx.on("change", applyRubberStyles);
    const unsubHandleOpacity = handleOpacityMv.on("change", applyHandleVisualStyles);
    const unsubHandleScaleX = handleScaleXMv.on("change", applyHandleVisualStyles);
    const unsubHandleScaleY = handleScaleYMv.on("change", applyHandleVisualStyles);
    applyFillStyles(fillPercent.get());
    applyRubberStyles(rubberStretchPx.get());
    applyHandleVisualStyles();
    onCleanup11(() => {
      unsubFill();
      unsubRubber();
      unsubHandleOpacity();
      unsubHandleScaleX();
      unsubHandleScaleY();
    });
  });
  createEffect10(() => {
    if (showInput() && inputRef) {
      inputRef.focus();
      inputRef.select();
    }
  });
  const handleInputSubmit = () => {
    if (editingEnded) return;
    editingEnded = true;
    const parsed = parseFloat(inputValue());
    if (!isNaN(parsed)) {
      const clamped = Math.max(min(), Math.min(max(), parsed));
      props.onChange(roundValue(clamped, step(), min(), max()));
    }
    setShowInput(false);
    setIsValueHovered(false);
    setIsValueEditable(false);
  };
  const handleValueClick = (e) => {
    if (isValueEditable()) {
      e.stopPropagation();
      e.preventDefault();
      editingEnded = false;
      setShowInput(true);
      setInputValue(props.value.toFixed(decimalsForStep(step(), min(), max())));
    }
  };
  const handleInputKeyDown = (e) => {
    e.stopPropagation();
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    if (e.key === "Enter") handleInputSubmit();
    else {
      editingEnded = true;
      setShowInput(false);
      setIsValueHovered(false);
    }
    queueMicrotask(() => trackRef?.focus({
      preventScroll: true
    }));
  };
  const displayValue = () => props.value.toFixed(decimalsForStep(step(), min(), max()));
  const HANDLE_BUFFER = 8;
  const LABEL_CSS_LEFT = 10;
  const VALUE_CSS_RIGHT = 12;
  const leftThreshold = () => {
    const trackWidth = wrapperRef?.offsetWidth;
    if (trackWidth && labelRef) {
      return (LABEL_CSS_LEFT + labelRef.offsetWidth + HANDLE_BUFFER) / trackWidth * 100;
    }
    return 30;
  };
  const rightThreshold = () => {
    const trackWidth = wrapperRef?.offsetWidth;
    if (trackWidth && valueSpanRef) {
      return (trackWidth - VALUE_CSS_RIGHT - valueSpanRef.offsetWidth - HANDLE_BUFFER) / trackWidth * 100;
    }
    return 78;
  };
  const valueDodge = () => percentage() < leftThreshold() || percentage() > rightThreshold();
  const handleOpacity = () => {
    if (!isActive()) return 0;
    if (valueDodge()) return 0.1;
    if (isDragging()) return 0.9;
    return 0.5;
  };
  createEffect10(() => {
    const targetOpacity = handleOpacity();
    const targetScaleX = isActive() ? 1 : 0.25;
    const targetScaleY = isActive() && valueDodge() ? 0.75 : 1;
    handleOpacityAnim?.stop();
    handleScaleXAnim?.stop();
    handleScaleYAnim?.stop();
    handleOpacityAnim = animate4(handleOpacityMv, targetOpacity, {
      duration: 0.15
    });
    handleScaleXAnim = animate4(handleScaleXMv, targetScaleX, {
      type: "spring",
      visualDuration: 0.25,
      bounce: 0.15
    });
    handleScaleYAnim = animate4(handleScaleYMv, targetScaleY, {
      type: "spring",
      visualDuration: 0.2,
      bounce: 0.1
    });
  });
  const discreteSteps = () => (max() - min()) / step();
  const hashMarks = () => {
    const ds = discreteSteps();
    if (ds <= 10) {
      return Array.from({
        length: ds - 1
      }, (_, i) => {
        const pct = (i + 1) * step() / (max() - min()) * 100;
        return (() => {
          var _el$ = _tmpl$15();
          _$setStyleProperty2(_el$, "left", `${pct}%`);
          return _el$;
        })();
      });
    }
    return Array.from({
      length: 9
    }, (_, i) => {
      const pct = (i + 1) * 10;
      return (() => {
        var _el$2 = _tmpl$15();
        _$setStyleProperty2(_el$2, "left", `${pct}%`);
        return _el$2;
      })();
    });
  };
  return (() => {
    var _el$3 = _tmpl$34(), _el$4 = _el$3.firstChild, _el$5 = _el$4.firstChild, _el$6 = _el$5.nextSibling, _el$7 = _el$6.nextSibling, _el$8 = _el$7.nextSibling;
    var _ref$ = wrapperRef;
    typeof _ref$ === "function" ? _$use7(_ref$, _el$3) : wrapperRef = _el$3;
    _el$4.addEventListener("mouseleave", () => setIsHovered(false));
    _el$4.addEventListener("mouseenter", () => setIsHovered(true));
    _el$4.$$pointerdown = handlePointerDown;
    _el$4.$$keydown = (e) => handleSliderKey(e, props.value, min(), max(), step(), (next) => {
      stopSpring();
      fillPercent.jump(percentFromValue(next));
      props.onChange(next);
    }, () => {
      editingEnded = false;
      setInputValue(props.value.toFixed(decimalsForStep(step(), min(), max())));
      setShowInput(true);
    });
    var _ref$2 = trackRef;
    typeof _ref$2 === "function" ? _$use7(_ref$2, _el$4) : trackRef = _el$4;
    _$insert4(_el$5, hashMarks);
    var _ref$3 = fillRef;
    typeof _ref$3 === "function" ? _$use7(_ref$3, _el$6) : fillRef = _el$6;
    var _ref$4 = handleRef;
    typeof _ref$4 === "function" ? _$use7(_ref$4, _el$7) : handleRef = _el$7;
    var _ref$5 = labelRef;
    typeof _ref$5 === "function" ? _$use7(_ref$5, _el$8) : labelRef = _el$8;
    _$insert4(_el$8, () => props.label, null);
    _$insert4(_el$8, _$createComponent5(Show4, {
      get when() {
        return props.shortcut;
      },
      get children() {
        var _el$9 = _tmpl$24();
        _$insert4(_el$9, () => formatSliderShortcut(props.shortcut));
        _$effect4(() => _$className2(_el$9, `dialkit-shortcut-pill${props.shortcutActive ? " dialkit-shortcut-pill-active" : ""}`));
        return _el$9;
      }
    }), null);
    _$insert4(_el$4, (() => {
      var _c$ = _$memo4(() => !!showInput());
      return () => _c$() ? (() => {
        var _el$0 = _tmpl$42();
        _el$0.$$mousedown = (e) => e.stopPropagation();
        _el$0.$$click = (e) => e.stopPropagation();
        _el$0.$$pointerdown = (e) => e.stopPropagation();
        _el$0.addEventListener("blur", handleInputSubmit);
        _el$0.$$keydown = handleInputKeyDown;
        _el$0.$$input = (e) => setInputValue(e.currentTarget.value);
        var _ref$6 = inputRef;
        typeof _ref$6 === "function" ? _$use7(_ref$6, _el$0) : inputRef = _el$0;
        _$effect4(() => _$setAttribute4(_el$0, "aria-label", `${props.label} value`));
        _$effect4(() => _el$0.value = inputValue());
        return _el$0;
      })() : (() => {
        var _el$1 = _tmpl$24();
        _el$1.$$mousedown = (e) => isValueEditable() && e.stopPropagation();
        _el$1.$$pointerdown = (e) => isValueEditable() && e.stopPropagation();
        _el$1.$$click = handleValueClick;
        _el$1.addEventListener("mouseleave", () => setIsValueHovered(false));
        _el$1.addEventListener("mouseenter", () => setIsValueHovered(true));
        var _ref$7 = valueSpanRef;
        typeof _ref$7 === "function" ? _$use7(_ref$7, _el$1) : valueSpanRef = _el$1;
        _$insert4(_el$1, displayValue);
        _$effect4((_p$) => {
          var _v$0 = `dialkit-slider-value ${isValueEditable() ? "dialkit-slider-value-editable" : ""}`, _v$1 = isValueEditable() ? "text" : "default";
          _v$0 !== _p$.e && _$className2(_el$1, _p$.e = _v$0);
          _v$1 !== _p$.t && _$setStyleProperty2(_el$1, "cursor", _p$.t = _v$1);
          return _p$;
        }, {
          e: void 0,
          t: void 0
        });
        return _el$1;
      })();
    })(), null);
    _$effect4((_p$) => {
      var _v$ = `dialkit-slider ${isActive() ? "dialkit-slider-active" : ""}`, _v$2 = showInput() ? -1 : 0, _v$3 = props.label, _v$4 = min(), _v$5 = max(), _v$6 = props.value, _v$7 = `${displayValue()}${props.unit ? ` ${props.unit}` : ""}`, _v$8 = `${fillPercent.get()}%`, _v$9 = `max(5px, calc(${fillPercent.get()}% - 9px))`;
      _v$ !== _p$.e && _$className2(_el$4, _p$.e = _v$);
      _v$2 !== _p$.t && _$setAttribute4(_el$4, "tabindex", _p$.t = _v$2);
      _v$3 !== _p$.a && _$setAttribute4(_el$4, "aria-label", _p$.a = _v$3);
      _v$4 !== _p$.o && _$setAttribute4(_el$4, "aria-valuemin", _p$.o = _v$4);
      _v$5 !== _p$.i && _$setAttribute4(_el$4, "aria-valuemax", _p$.i = _v$5);
      _v$6 !== _p$.n && _$setAttribute4(_el$4, "aria-valuenow", _p$.n = _v$6);
      _v$7 !== _p$.s && _$setAttribute4(_el$4, "aria-valuetext", _p$.s = _v$7);
      _v$8 !== _p$.h && _$setStyleProperty2(_el$6, "width", _p$.h = _v$8);
      _v$9 !== _p$.r && _$setStyleProperty2(_el$7, "left", _p$.r = _v$9);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0,
      i: void 0,
      n: void 0,
      s: void 0,
      h: void 0,
      r: void 0
    });
    return _el$3;
  })();
}
_$delegateEvents4(["keydown", "pointerdown", "input", "click", "mousedown"]);

// src/solid/components/TextControl.tsx
import { template as _$template8 } from "solid-js/web";
import { delegateEvents as _$delegateEvents5 } from "solid-js/web";
import { effect as _$effect5 } from "solid-js/web";
import { use as _$use8 } from "solid-js/web";
import { insert as _$insert5 } from "solid-js/web";
import { setAttribute as _$setAttribute5 } from "solid-js/web";
import { createEffect as createEffect11, createUniqueId as createUniqueId3, onCleanup as onCleanup12, onMount as onMount7 } from "solid-js";

// src/text-autosize.ts
function observeTextSize(input) {
  const row = input.parentElement;
  const mirror = input.ownerDocument.createElement("textarea");
  mirror.className = input.className;
  mirror.rows = 1;
  mirror.tabIndex = -1;
  mirror.readOnly = true;
  mirror.inert = true;
  mirror.setAttribute("aria-hidden", "true");
  Object.assign(mirror.style, {
    position: "absolute",
    visibility: "hidden",
    pointerEvents: "none",
    top: "0",
    left: "0",
    height: "0",
    minHeight: "0",
    maxHeight: "none",
    overflow: "hidden",
    transition: "none"
  });
  row.append(mirror);
  let frame = 0;
  let width = 0;
  let disposed = false;
  const update = () => {
    if (disposed || !input.isConnected || !input.offsetWidth) return;
    const style = getComputedStyle(input);
    const lineHeight = parseFloat(style.lineHeight);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const gutter = Math.max(0, input.offsetWidth - input.clientWidth - border);
    row.style.setProperty("--dial-text-gutter", `${gutter}px`);
    mirror.style.width = style.width;
    mirror.value = input.value || input.placeholder;
    const minimum = lineHeight + padding + border;
    const maximum = lineHeight * 5 + padding + border;
    const contentHeight = mirror.scrollHeight + border;
    const height = Math.max(minimum, Math.min(maximum, contentHeight));
    input.style.height = `${height}px`;
    input.style.overflowY = contentHeight > maximum ? "auto" : "hidden";
    if (contentHeight <= maximum) input.scrollTop = 0;
    const rowStyle = getComputedStyle(row);
    const rowInsets = parseFloat(rowStyle.paddingTop) + parseFloat(rowStyle.paddingBottom) + parseFloat(rowStyle.borderTopWidth) + parseFloat(rowStyle.borderBottomWidth);
    row.style.height = `${height + rowInsets}px`;
    if (!row.hasAttribute("data-autosized")) {
      void row.offsetHeight;
      row.setAttribute("data-autosized", "true");
    }
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  const resize = new ResizeObserver(() => {
    if (input.offsetWidth === width) return;
    width = input.offsetWidth;
    schedule();
  });
  resize.observe(input);
  input.addEventListener("input", update);
  input.ownerDocument.fonts?.addEventListener("loadingdone", schedule);
  update();
  return {
    update,
    destroy() {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      input.removeEventListener("input", update);
      input.ownerDocument.fonts?.removeEventListener("loadingdone", schedule);
      mirror.remove();
      row.removeAttribute("data-autosized");
      row.style.removeProperty("height");
      row.style.removeProperty("--dial-text-gutter");
    }
  };
}

// src/solid/components/TextControl.tsx
var _tmpl$16 = /* @__PURE__ */ _$template8(`<div class=dialkit-text-control><label class=dialkit-text-label></label><textarea rows=1 class=dialkit-text-input>`);
function TextControl(props) {
  const inputId = createUniqueId3();
  let inputRef;
  let size;
  onMount7(() => {
    size = observeTextSize(inputRef);
  });
  onCleanup12(() => size?.destroy());
  createEffect11(() => {
    props.value;
    props.placeholder;
    size?.update();
  });
  return (() => {
    var _el$ = _tmpl$16(), _el$2 = _el$.firstChild, _el$3 = _el$2.nextSibling;
    _$setAttribute5(_el$2, "for", inputId);
    _$insert5(_el$2, () => props.label);
    _el$3.$$input = (e) => props.onChange(e.currentTarget.value);
    var _ref$ = inputRef;
    typeof _ref$ === "function" ? _$use8(_ref$, _el$3) : inputRef = _el$3;
    _$setAttribute5(_el$3, "id", inputId);
    _$effect5(() => _$setAttribute5(_el$3, "placeholder", props.placeholder));
    _$effect5(() => _el$3.value = props.value);
    return _el$;
  })();
}
_$delegateEvents5(["input"]);

// src/solid/components/Toggle.tsx
import { template as _$template10 } from "solid-js/web";
import { memo as _$memo5 } from "solid-js/web";
import { createComponent as _$createComponent7 } from "solid-js/web";
import { className as _$className3 } from "solid-js/web";
import { effect as _$effect7 } from "solid-js/web";
import { insert as _$insert7 } from "solid-js/web";
import { Show as Show6 } from "solid-js";

// src/solid/components/SegmentedControl.tsx
import { template as _$template9 } from "solid-js/web";
import { delegateEvents as _$delegateEvents6 } from "solid-js/web";
import { setAttribute as _$setAttribute6 } from "solid-js/web";
import { setStyleProperty as _$setStyleProperty3 } from "solid-js/web";
import { effect as _$effect6 } from "solid-js/web";
import { insert as _$insert6 } from "solid-js/web";
import { createComponent as _$createComponent6 } from "solid-js/web";
import { addEventListener as _$addEventListener } from "solid-js/web";
import { use as _$use9 } from "solid-js/web";
import { createSignal as createSignal8, createEffect as createEffect12, on as on4, onMount as onMount8, onCleanup as onCleanup13, For as For2, Show as Show5 } from "solid-js";
var _tmpl$17 = /* @__PURE__ */ _$template9(`<div class=dialkit-segmented role=radiogroup>`);
var _tmpl$25 = /* @__PURE__ */ _$template9(`<div class=dialkit-segmented-pill>`);
var _tmpl$35 = /* @__PURE__ */ _$template9(`<button class=dialkit-segmented-button type=button role=radio>`);
function SegmentedControl(props) {
  let containerRef;
  const [pillStyle, setPillStyle] = createSignal8(null);
  const [hasChanged, setHasChanged] = createSignal8(false);
  const measure = () => {
    if (!containerRef) return;
    labelSegmentedControl(containerRef);
    const activeButton = containerRef.querySelector('[data-active="true"]');
    if (!activeButton) return;
    setPillStyle({
      left: activeButton.offsetLeft,
      width: activeButton.offsetWidth
    });
  };
  createEffect12(on4(() => [props.value, props.options.length], measure));
  createEffect12(on4(() => props.value, () => setHasChanged(true), {
    defer: true
  }));
  onMount8(() => {
    if (!containerRef) return;
    labelSegmentedControl(containerRef);
    const ro = new ResizeObserver(measure);
    ro.observe(containerRef);
    onCleanup13(() => ro.disconnect());
  });
  const transition = () => hasChanged() ? "left 0.2s cubic-bezier(0.25, 1, 0.5, 1), width 0.2s cubic-bezier(0.25, 1, 0.5, 1)" : "none";
  return (() => {
    var _el$ = _tmpl$17();
    _$addEventListener(_el$, "keydown", handleSegmentKey, true);
    var _ref$ = containerRef;
    typeof _ref$ === "function" ? _$use9(_ref$, _el$) : containerRef = _el$;
    _$insert6(_el$, _$createComponent6(Show5, {
      get when() {
        return pillStyle();
      },
      children: (style) => (() => {
        var _el$2 = _tmpl$25();
        _$effect6((_p$) => {
          var _v$ = `${style().left}px`, _v$2 = `${style().width}px`, _v$3 = transition();
          _v$ !== _p$.e && _$setStyleProperty3(_el$2, "left", _p$.e = _v$);
          _v$2 !== _p$.t && _$setStyleProperty3(_el$2, "width", _p$.t = _v$2);
          _v$3 !== _p$.a && _$setStyleProperty3(_el$2, "transition", _p$.a = _v$3);
          return _p$;
        }, {
          e: void 0,
          t: void 0,
          a: void 0
        });
        return _el$2;
      })()
    }), null);
    _$insert6(_el$, _$createComponent6(For2, {
      get each() {
        return props.options;
      },
      children: (option) => (() => {
        var _el$3 = _tmpl$35();
        _el$3.$$click = () => props.onChange(option.value);
        _$insert6(_el$3, () => option.label);
        _$effect6((_p$) => {
          var _v$4 = String(props.value === option.value), _v$5 = props.value === option.value, _v$6 = props.value === option.value ? 0 : -1;
          _v$4 !== _p$.e && _$setAttribute6(_el$3, "data-active", _p$.e = _v$4);
          _v$5 !== _p$.t && _$setAttribute6(_el$3, "aria-checked", _p$.t = _v$5);
          _v$6 !== _p$.a && _$setAttribute6(_el$3, "tabindex", _p$.a = _v$6);
          return _p$;
        }, {
          e: void 0,
          t: void 0,
          a: void 0
        });
        return _el$3;
      })()
    }), null);
    return _el$;
  })();
}
_$delegateEvents6(["keydown", "click"]);

// src/solid/components/Toggle.tsx
var _tmpl$18 = /* @__PURE__ */ _$template10(`<span>`);
var _tmpl$26 = /* @__PURE__ */ _$template10(`<div class=dialkit-labeled-control><span class=dialkit-labeled-control-label>`);
function Toggle(props) {
  return (() => {
    var _el$ = _tmpl$26(), _el$2 = _el$.firstChild;
    _$insert7(_el$2, () => props.label, null);
    _$insert7(_el$2, _$createComponent7(Show6, {
      get when() {
        return props.shortcut;
      },
      get children() {
        var _el$3 = _tmpl$18();
        _$insert7(_el$3, () => formatToggleShortcut(props.shortcut));
        _$effect7(() => _$className3(_el$3, `dialkit-shortcut-pill${props.shortcutActive ? " dialkit-shortcut-pill-active" : ""}`));
        return _el$3;
      }
    }), null);
    _$insert7(_el$, _$createComponent7(SegmentedControl, {
      options: [{
        value: "off",
        label: "Off"
      }, {
        value: "on",
        label: "On"
      }],
      get value() {
        return props.checked ? "on" : "off";
      },
      onChange: (val) => props.onChange(val === "on")
    }), null);
    return _el$;
  })();
}

// src/solid/components/TransitionControl.tsx
import { template as _$template13 } from "solid-js/web";
import { delegateEvents as _$delegateEvents7 } from "solid-js/web";
import { memo as _$memo6 } from "solid-js/web";
import { setAttribute as _$setAttribute8 } from "solid-js/web";
import { effect as _$effect9 } from "solid-js/web";
import { insert as _$insert9 } from "solid-js/web";
import { createComponent as _$createComponent8 } from "solid-js/web";

// src/easing-geometry.ts
var clampY = (value) => Math.max(-1, Math.min(2, value));
function formatEase(ease) {
  return ease.join(", ");
}
function parseEase(text) {
  const parts = text.split(",").map((part) => part.trim());
  if (parts.length !== 4 || parts.some((part) => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(part))) return null;
  const values = parts.map(Number);
  if (!values.every(Number.isFinite) || values[0] < 0 || values[0] > 1 || values[2] < 0 || values[2] > 1) return null;
  values[1] = clampY(values[1]);
  values[3] = clampY(values[3]);
  return values;
}
function normalizeEase(ease) {
  return ease.map((value, index) => {
    const finite = Number.isFinite(value) ? value : index < 2 ? 0 : 1;
    return index % 2 === 0 ? Math.max(0, Math.min(1, finite)) : finite;
  });
}
function fitEasingGraph(ease, width, height) {
  const value = normalizeEase(ease);
  const padding = Math.min(12, width / 4, height / 4);
  const radiusY = Math.max(0.5, Math.abs(value[1] - 0.5), Math.abs(value[3] - 0.5));
  const unit = Math.min(width - padding * 2, (height / 2 - padding) / radiusY);
  const scale = { x: unit, y: unit };
  const project = (x, y) => ({
    x: width / 2 + (x - 0.5) * scale.x,
    y: height / 2 - (y - 0.5) * scale.y
  });
  return { scale, start: project(0, 0), end: project(1, 1), handles: [project(value[0], value[1]), project(value[2], value[3])] };
}
function moveEasingHandle(ease, handle, dx, dy, scale) {
  const next = [...ease];
  if (!Number.isFinite(scale.x) || !Number.isFinite(scale.y) || scale.x <= 0 || scale.y <= 0) return next;
  const index = handle * 2;
  const x = ease[index] + dx / scale.x;
  const y = ease[index + 1] - dy / scale.y;
  if (dx !== 0) next[index] = Number(Math.max(0, Math.min(1, x)).toFixed(2));
  if (dy !== 0 && Number.isFinite(y)) next[index + 1] = Number(clampY(y).toFixed(2));
  return next;
}
function easingHandleFromKey(ease, handle, key, shift) {
  const delta = shift ? 0.1 : 0.01;
  const scale = { x: 1, y: 1 };
  if (key === "ArrowLeft") return moveEasingHandle(ease, handle, -delta, 0, scale);
  if (key === "ArrowRight") return moveEasingHandle(ease, handle, delta, 0, scale);
  if (key === "ArrowUp") return moveEasingHandle(ease, handle, 0, -delta, scale);
  if (key === "ArrowDown") return moveEasingHandle(ease, handle, 0, delta, scale);
}
function easingGuideEnd(start, handle, radius = 5) {
  const dx = handle.x - start.x;
  const dy = handle.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= radius) return { ...start };
  return { x: handle.x - dx / distance * radius, y: handle.y - dy / distance * radius };
}

// src/solid/components/TransitionControl.tsx
import { createEffect as createEffect14, createMemo as createMemo2, createSignal as createSignal9, Show as Show7 } from "solid-js";

// src/solid/components/EasingVisualization.tsx
import { template as _$template11 } from "solid-js/web";
import { use as _$use10 } from "solid-js/web";
import { createEffect as createEffect13, onCleanup as onCleanup14, onMount as onMount9 } from "solid-js";

// src/easing-control.ts
var nextId2 = 0;
function mountEasingVisualization(host, initial) {
  let props = initial;
  let value = normalizeEase(props.easing.ease);
  let width = 256;
  let height = 180;
  let drag;
  const root = document.createElement("div");
  root.className = "dialkit-easing-viz";
  root.setAttribute("aria-label", "B\xE9zier easing curve");
  const svg2 = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg2.setAttribute("aria-hidden", "true");
  const shape = (tag, className) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    node.setAttribute("class", className);
    svg2.append(node);
    return node;
  };
  const reference = shape("line", "dialkit-easing-reference");
  const tangents = [shape("line", "dialkit-easing-tangent"), shape("line", "dialkit-easing-tangent")];
  const path = shape("path", "dialkit-easing-curve");
  const endpoints = [shape("circle", "dialkit-easing-endpoint"), shape("circle", "dialkit-easing-endpoint")];
  const help = document.createElement("span");
  help.className = "dialkit-easing-instructions";
  help.id = `dialkit-easing-help-${++nextId2}`;
  help.textContent = "Drag to adjust X from 0 to 1 and Y from -1 to 2. Arrow keys adjust by 0.01. Shift adjusts by 0.1. Escape cancels a drag.";
  root.append(svg2, help);
  const handles = [0, 1].map((handle) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dialkit-easing-handle";
    button.setAttribute("aria-describedby", help.id);
    button.addEventListener("pointerdown", (event) => {
      if (!props.onChange || event.button !== 0 || drag) return;
      event.preventDefault();
      event.stopPropagation();
      button.focus({ preventScroll: true });
      measure();
      const bounds = root.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      drag = { id: event.pointerId, handle, x: event.clientX, y: event.clientY, scale: fitEasingGraph(value, width, height).scale, ratioX: width / bounds.width, ratioY: height / bounds.height, value: [...value] };
      button.setPointerCapture(event.pointerId);
      button.dataset.dragging = "true";
    });
    button.addEventListener("pointermove", move);
    button.addEventListener("pointerup", (event) => {
      if (event.pointerId !== drag?.id) return;
      move(event);
      endDrag();
    });
    button.addEventListener("pointercancel", (event) => {
      if (event.pointerId === drag?.id) cancelDrag();
    });
    button.addEventListener("lostpointercapture", (event) => {
      if (event.pointerId === drag?.id) endDrag();
    });
    button.addEventListener("keydown", (event) => {
      if (!props.onChange || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === "Escape" && drag) {
        event.preventDefault();
        event.stopPropagation();
        cancelDrag();
        return;
      }
      const next = easingHandleFromKey(value, handle, event.key, event.shiftKey);
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        endDrag();
        commit(next);
      }
    });
    root.append(button);
    return button;
  });
  host.append(root);
  function line(node, a, b) {
    node.setAttribute("x1", String(a.x));
    node.setAttribute("y1", String(a.y));
    node.setAttribute("x2", String(b.x));
    node.setAttribute("y2", String(b.y));
  }
  function render() {
    const graph = fitEasingGraph(value, width, height);
    svg2.setAttribute("viewBox", `0 0 ${width} ${height}`);
    line(reference, graph.start, graph.end);
    [graph.start, graph.end].forEach((point, index) => {
      line(tangents[index], point, easingGuideEnd(point, graph.handles[index]));
      endpoints[index].setAttribute("cx", String(point.x));
      endpoints[index].setAttribute("cy", String(point.y));
      endpoints[index].setAttribute("r", "2.5");
      const button = handles[index];
      button.style.left = `${graph.handles[index].x / width * 100}%`;
      button.style.top = `${graph.handles[index].y / height * 100}%`;
      button.disabled = !props.onChange;
      button.setAttribute("aria-label", `B\xE9zier handle ${index + 1}: X ${value[index * 2]}, Y ${value[index * 2 + 1]}`);
    });
    root.setAttribute("role", props.onChange ? "group" : "img");
    const { start, end, handles: [a, b] } = graph;
    path.setAttribute("d", `M ${start.x} ${start.y} C ${a.x} ${a.y}, ${b.x} ${b.y}, ${end.x} ${end.y}`);
  }
  function measure() {
    width = root.clientWidth || width;
    height = root.clientHeight || height;
    render();
  }
  function commit(next) {
    if (next.every((part, index) => part === value[index])) return;
    value = next;
    render();
    props.onChange?.([...value]);
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    commit(moveEasingHandle(drag.value, drag.handle, (event.clientX - drag.x) * drag.ratioX, (event.clientY - drag.y) * drag.ratioY, drag.scale));
  }
  function endDrag() {
    if (!drag) return;
    const { id, handle } = drag;
    drag = void 0;
    delete handles[handle].dataset.dragging;
    if (handles[handle].hasPointerCapture(id)) handles[handle].releasePointerCapture(id);
  }
  function cancelDrag() {
    if (!drag) return;
    const original = drag.value;
    endDrag();
    commit(original);
  }
  const observer = new ResizeObserver(measure);
  observer.observe(root);
  measure();
  return {
    update(next) {
      const incoming = normalizeEase(next.easing.ease);
      if (!next.onChange || incoming.some((part, index) => part !== value[index])) endDrag();
      props = next;
      value = incoming;
      render();
    },
    destroy() {
      endDrag();
      observer.disconnect();
      root.remove();
    }
  };
}

// src/solid/components/EasingVisualization.tsx
var _tmpl$19 = /* @__PURE__ */ _$template11(`<div class=dialkit-easing-host>`);
function EasingVisualization(props) {
  let host;
  let control;
  onMount9(() => {
    control = mountEasingVisualization(host, {
      ...props
    });
    createEffect13(() => control?.update({
      easing: props.easing,
      onChange: props.onChange
    }));
  });
  onCleanup14(() => control?.destroy());
  return (() => {
    var _el$ = _tmpl$19();
    var _ref$ = host;
    typeof _ref$ === "function" ? _$use10(_ref$, _el$) : host = _el$;
    return _el$;
  })();
}

// src/solid/components/SpringVisualization.tsx
import { template as _$template12 } from "solid-js/web";
import { effect as _$effect8 } from "solid-js/web";
import { insert as _$insert8 } from "solid-js/web";
import { setAttribute as _$setAttribute7 } from "solid-js/web";
var _tmpl$20 = /* @__PURE__ */ _$template12(`<svg><line stroke="rgba(255, 255, 255, 0.08)"stroke-width=1></svg>`, false, true, false);
var _tmpl$27 = /* @__PURE__ */ _$template12(`<svg viewBox="0 0 256 140"class=dialkit-spring-viz><line x1=0 y1=70 x2=256 y2=70 stroke="rgba(255, 255, 255, 0.15)"stroke-width=1 stroke-dasharray=4,4></line><path fill=none stroke="rgba(255, 255, 255, 0.6)"stroke-width=2 stroke-linecap=round stroke-linejoin=round>`);
function SpringVisualization(props) {
  const width = 256;
  const height = 140;
  const pathData = () => {
    const params = props.isSimpleMode ? springParams({
      type: "spring",
      visualDuration: props.spring.visualDuration,
      bounce: props.spring.bounce
    }) : springParams({
      type: "spring",
      stiffness: props.spring.stiffness ?? SPRING_DEFAULTS.stiffness,
      damping: props.spring.damping,
      mass: props.spring.mass
    });
    const duration = 2;
    const steps = 100;
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const time = i / steps * duration;
      points.push([time, springProgress(time, params)]);
    }
    const values = points.map(([, value]) => value);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const valueRange = maxValue - minValue;
    return points.map(([time, value], i) => {
      const x = time / duration * width;
      const normalizedValue = (value - minValue) / (valueRange || 1);
      const y = height - (normalizedValue * height * 0.6 + height * 0.2);
      return `${i === 0 ? "M" : "L"} ${x} ${y}`;
    }).join(" ");
  };
  const gridLines = () => {
    const lines = [];
    for (let i = 1; i < 4; i++) {
      const x = width / 4 * i;
      const y = height / 4 * i;
      lines.push(createLine(x, 0, x, height), createLine(0, y, width, y));
    }
    return lines;
  };
  function createLine(x1, y1, x2, y2) {
    return (() => {
      var _el$ = _tmpl$20();
      _$setAttribute7(_el$, "x1", x1);
      _$setAttribute7(_el$, "y1", y1);
      _$setAttribute7(_el$, "x2", x2);
      _$setAttribute7(_el$, "y2", y2);
      return _el$;
    })();
  }
  return (() => {
    var _el$2 = _tmpl$27(), _el$3 = _el$2.firstChild, _el$4 = _el$3.nextSibling;
    _$insert8(_el$2, gridLines, _el$3);
    _$effect8(() => _$setAttribute7(_el$4, "d", pathData()));
    return _el$2;
  })();
}

// src/solid/components/TransitionControl.tsx
var _tmpl$21 = /* @__PURE__ */ _$template13(`<div class=dialkit-labeled-control><span class=dialkit-labeled-control-label>Ease</span><input type=text aria-label="B\xE9zier coordinates"class=dialkit-text-input>`);
var _tmpl$28 = /* @__PURE__ */ _$template13(`<div style=display:flex;flex-direction:column;gap:6px><div class=dialkit-labeled-control><span class=dialkit-labeled-control-label>Type`);
function TransitionControl(props) {
  const mode = createMemo2(() => transitionModeOf(props.value));
  const [editingEase, setEditingEase] = createSignal9(false);
  const [easeDraft, setEaseDraft] = createSignal9("");
  const cache = {
    easing: props.value.type === "easing" ? props.value : {
      type: "easing",
      duration: 0.3,
      ease: [1, -0.4, 0.5, 1]
    },
    simple: props.value.type === "spring" && props.value.visualDuration !== void 0 ? props.value : {
      type: "spring",
      visualDuration: 0.3,
      bounce: 0.2
    },
    advanced: props.value.type === "spring" && props.value.stiffness !== void 0 ? props.value : {
      type: "spring",
      stiffness: 200,
      damping: 25,
      mass: 1
    }
  };
  createEffect14(() => {
    const value = props.value;
    if (value.type === "easing") cache.easing = value;
    else if (isPhysicsSpring(value)) cache.advanced = value;
    else cache.simple = value;
  });
  const isEasing = () => mode() === "easing";
  const isSimple = () => mode() === "simple";
  const spring = () => props.value.type === "spring" ? props.value : cache.simple;
  const easing = () => props.value.type === "easing" ? props.value : cache.easing;
  const handleModeChange = (next) => props.onChange(cache[next]);
  const handleSpringUpdate = (key, value) => {
    const current2 = spring();
    if (isSimple()) {
      const {
        stiffness,
        damping,
        mass,
        ...rest
      } = current2;
      props.onChange({
        ...rest,
        [key]: value
      });
    } else {
      const {
        visualDuration,
        bounce,
        ...rest
      } = current2;
      props.onChange({
        ...rest,
        [key]: value
      });
    }
  };
  const commitEase = () => {
    const parts = parseEase(easeDraft());
    if (parts) {
      props.onChange({
        ...easing(),
        ease: parts
      });
    }
    setEditingEase(false);
  };
  return _$createComponent8(Folder, {
    get title() {
      return props.label;
    },
    defaultOpen: true,
    get children() {
      var _el$ = _tmpl$28(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild;
      _$insert9(_el$, _$createComponent8(Show7, {
        get when() {
          return isEasing();
        },
        get fallback() {
          return _$createComponent8(SpringVisualization, {
            get spring() {
              return spring();
            },
            get isSimpleMode() {
              return isSimple();
            }
          });
        },
        get children() {
          return _$createComponent8(EasingVisualization, {
            get easing() {
              return easing();
            },
            onChange: (ease) => props.onChange({
              ...easing(),
              ease
            })
          });
        }
      }), _el$2);
      _$insert9(_el$2, _$createComponent8(SegmentedControl, {
        options: [{
          value: "easing",
          label: "Easing"
        }, {
          value: "simple",
          label: "Time"
        }, {
          value: "advanced",
          label: "Physics"
        }],
        get value() {
          return mode();
        },
        onChange: handleModeChange
      }), null);
      _$insert9(_el$, _$createComponent8(Show7, {
        get when() {
          return isEasing();
        },
        get children() {
          var _el$4 = _tmpl$21(), _el$5 = _el$4.firstChild, _el$6 = _el$5.nextSibling;
          _el$6.$$keydown = (event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          };
          _el$6.addEventListener("blur", commitEase);
          _el$6.addEventListener("focus", () => {
            setEaseDraft(formatEase(easing().ease));
            setEditingEase(true);
          });
          _el$6.$$input = (event) => setEaseDraft(event.currentTarget.value);
          _$setAttribute8(_el$6, "spellcheck", false);
          _$effect9(() => _el$6.value = editingEase() ? easeDraft() : formatEase(easing().ease));
          return _el$4;
        }
      }), null);
      _$insert9(_el$, _$createComponent8(Show7, {
        get when() {
          return isSimple();
        },
        get children() {
          return _$createComponent8(Slider, {
            label: "Bounce",
            get value() {
              return spring().bounce ?? SPRING_DEFAULTS.bounce;
            },
            onChange: (value) => handleSpringUpdate("bounce", value),
            min: 0,
            max: 1,
            step: 0.05
          });
        }
      }), null);
      _$insert9(_el$, _$createComponent8(Show7, {
        get when() {
          return _$memo6(() => !!!isEasing())() && !isSimple();
        },
        get children() {
          return [_$createComponent8(Slider, {
            label: "Stiffness",
            get value() {
              return spring().stiffness ?? SPRING_DEFAULTS.stiffness;
            },
            onChange: (value) => handleSpringUpdate("stiffness", value),
            min: 1,
            max: 1e3,
            step: 10
          }), _$createComponent8(Slider, {
            label: "Damping",
            get value() {
              return spring().damping ?? SPRING_DEFAULTS.damping;
            },
            onChange: (value) => handleSpringUpdate("damping", value),
            min: 1,
            max: 100,
            step: 1
          }), _$createComponent8(Slider, {
            label: "Mass",
            get value() {
              return spring().mass ?? SPRING_DEFAULTS.mass;
            },
            onChange: (value) => handleSpringUpdate("mass", value),
            min: 0.1,
            max: 10,
            step: 0.1
          })];
        }
      }), null);
      _$insert9(_el$, _$createComponent8(Show7, {
        get when() {
          return _$memo6(() => !!!props.hideDuration)() && (isEasing() || isSimple());
        },
        get children() {
          return _$createComponent8(Slider, {
            label: "Duration",
            get value() {
              return props.durationControl?.value ?? (isEasing() ? easing().duration : spring().visualDuration ?? SPRING_DEFAULTS.visualDuration);
            },
            onChange: (value) => {
              if (props.durationControl) props.durationControl.onChange(value);
              else if (isEasing()) props.onChange({
                ...easing(),
                duration: value
              });
              else handleSpringUpdate("visualDuration", value);
            },
            get min() {
              return props.durationControl?.min ?? 0.1;
            },
            get max() {
              return props.durationControl?.max ?? (isEasing() ? 2 : 1);
            },
            get step() {
              return props.durationControl?.step ?? 0.05;
            },
            unit: "s"
          });
        }
      }), null);
      return _el$;
    }
  });
}
_$delegateEvents7(["input", "keydown"]);

// src/solid/components/ControlRenderer.tsx
var _tmpl$29 = /* @__PURE__ */ _$template14(`<button class=dialkit-button>`);
var controlKey = (control) => `${control.type}:${control.path}`;
function ControlRenderer(props) {
  const shortcut = useShortcutContext();
  const renderControls = (controls) => {
    const keys = createMemo3(() => controls().map(controlKey));
    return _$createComponent9(For3, {
      get each() {
        return keys();
      },
      children: (key) => renderControl(() => controls().find((control) => controlKey(control) === key))
    });
  };
  const renderControl = (control) => {
    const {
      path,
      type
    } = control();
    let lastValue = props.values[path];
    const value = () => lastValue = props.values[path] ?? lastValue;
    const shortcutActive = () => shortcut().activePanelId === props.panelId && shortcut().activePath === path;
    const update = (next) => DialStore.updateValue(props.panelId, path, next);
    switch (type) {
      case "slider":
        return _$createComponent9(Slider, {
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          onChange: update,
          get min() {
            return control().min;
          },
          get max() {
            return control().max;
          },
          get step() {
            return control().step;
          },
          get shortcut() {
            return control().shortcut;
          },
          get shortcutActive() {
            return shortcutActive();
          }
        });
      case "toggle":
        return _$createComponent9(Toggle, {
          get label() {
            return control().label;
          },
          get checked() {
            return value();
          },
          onChange: update,
          get shortcut() {
            return control().shortcut;
          },
          get shortcutActive() {
            return shortcutActive();
          }
        });
      case "transition":
        return _$createComponent9(TransitionControl, {
          get panelId() {
            return props.panelId;
          },
          path,
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          onChange: update,
          get durationControl() {
            return props.transitionDuration;
          }
        });
      case "folder":
        return _$createComponent9(Folder, {
          get title() {
            return control().label;
          },
          get defaultOpen() {
            return control().defaultOpen ?? true;
          },
          get children() {
            return renderControls(() => control().children ?? []);
          }
        });
      case "text":
        return _$createComponent9(TextControl, {
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          onChange: update,
          get placeholder() {
            return control().placeholder;
          }
        });
      case "select":
        return _$createComponent9(SelectControl, {
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          get options() {
            return control().options ?? [];
          },
          onChange: update
        });
      case "color":
        return _$createComponent9(ColorControl, {
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          onChange: update
        });
      case "image":
        return _$createComponent9(ImageControl, {
          get options() {
            return control().options;
          },
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          onChange: update
        });
      case "pad":
        return _$createComponent9(DialPad, {
          get label() {
            return control().label;
          },
          get value() {
            return value();
          },
          get x() {
            return control().pad?.x;
          },
          get y() {
            return control().pad?.y;
          },
          get labels() {
            return control().pad?.labels;
          },
          onChange: update
        });
      case "action":
        return (() => {
          var _el$ = _tmpl$29();
          _el$.$$click = () => DialStore.triggerAction(props.panelId, path);
          _$insert10(_el$, () => control().label);
          return _el$;
        })();
      default:
        return null;
    }
  };
  return _$memo7(() => renderControls(() => props.controls));
}
_$delegateEvents8(["click"]);

// src/solid/components/PresetManager.tsx
import { template as _$template15 } from "solid-js/web";
import { delegateEvents as _$delegateEvents9 } from "solid-js/web";
import { setStyleProperty as _$setStyleProperty4 } from "solid-js/web";
import { effect as _$effect10 } from "solid-js/web";
import { createComponent as _$createComponent10 } from "solid-js/web";
import { setAttribute as _$setAttribute9 } from "solid-js/web";
import { insert as _$insert11 } from "solid-js/web";
import { memo as _$memo8 } from "solid-js/web";
import { use as _$use11 } from "solid-js/web";
import { createSignal as createSignal10, createEffect as createEffect15, on as on5, onMount as onMount10, onCleanup as onCleanup15, Show as Show8, For as For4 } from "solid-js";
import { Portal as Portal2 } from "solid-js/web";
import { animate as animate5 } from "motion";

// src/vanilla/dom.ts
function element4(tag, className = "", text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== void 0)
    node.textContent = text;
  if (tag === "button")
    node.type = "button";
  return node;
}
function svg(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, String(value));
  return node;
}
function icon2(paths, className = "", viewBox = "0 0 24 24") {
  const node = svg("svg", { class: className, viewBox, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  for (const d of typeof paths === "string" ? [paths] : paths)
    node.append(svg("path", { d }));
  return node;
}

// src/versions/spring.ts
function bakedSpring(easing, duration) {
  const stops = easing.replace(/^linear\(|\)$/g, "").split(",").map((part) => {
    const [value, position] = part.trim().split(/\s+/);
    return { value: parseFloat(value), at: position ? parseFloat(position) / 100 : NaN };
  });
  if (isNaN(stops[0].at)) stops[0].at = 0;
  if (isNaN(stops[stops.length - 1].at)) stops[stops.length - 1].at = 1;
  for (let i = 1; i < stops.length; i++) {
    if (!isNaN(stops[i].at)) continue;
    let j = i;
    while (isNaN(stops[j].at)) j++;
    const step = (stops[j].at - stops[i - 1].at) / (j - i + 1);
    for (let n = i; n < j; n++) stops[n].at = stops[i - 1].at + step * (n - i + 1);
  }
  return {
    easing,
    duration,
    timeAt: (p) => {
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1];
        const b = stops[i];
        if (b.value < p) continue;
        const t = b.value === a.value ? b.at : a.at + (p - a.value) / (b.value - a.value) * (b.at - a.at);
        return Math.max(0, t) * duration;
      }
      return duration;
    }
  };
}
var GALLERY_SPRING = bakedSpring(
  "linear(0, 0.0043, 0.0162 1.83%, 0.0853 4.56%, 0.5106 15.52%, 0.6846 20.99%, 0.7529 23.73%, 0.8258 27.38%, 0.8684 30.12%, 0.9118, 0.9428 37.42%, 0.9686, 0.9842 46.55%, 0.9944, 0.9992 57.5%, 1.0013 64.8%, 1.0002 99.48%)",
  0.4681
);

// src/versions/grid.ts
var CARD_RADIUS = 14;
var SETTLE_FADE_MS = 140;
var current = null;
function openVersionGrid(options) {
  current?.close();
  registerSceneProperties();
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let versions = options.versions;
  let activeKey = options.activeKey;
  let focusKey = activeKey;
  let closing = false;
  let animations = [];
  const overlay = element4("div", "dialkit-version-overlay");
  overlay.dataset.theme = options.theme ?? "system";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", "Versions");
  const scroller = element4("div", "dialkit-version-overlay-scroll");
  const grid = element4("div", "dialkit-version-overlay-grid");
  const close = element4("button", "dialkit-version-overlay-close");
  close.setAttribute("aria-label", "Close versions");
  close.append(icon2(ICON_CLOSE));
  scroller.append(grid);
  overlay.append(scroller, close);
  const cards = /* @__PURE__ */ new Map();
  const focusCard = (key, opts) => cards.get(key)?.querySelector(".dialkit-version-card-frame")?.focus(opts);
  const render = () => {
    grid.textContent = "";
    cards.clear();
    grid.style.setProperty("--dialkit-version-aspect", String(window.innerWidth / window.innerHeight));
    grid.style.setProperty("--dialkit-version-columns", String(columnsFor(versions.length)));
    for (const version of versions) {
      const card = element4("div", "dialkit-version-card");
      card.dataset.key = version.key;
      const frame = element4("button", "dialkit-version-card-frame");
      frame.setAttribute("aria-label", version.name);
      if (version.thumbnail) {
        const img = element4("img");
        img.src = version.thumbnail.src;
        img.alt = "";
        img.draggable = false;
        img.decoding = "sync";
        frame.append(img);
      }
      const label = element4("span", "dialkit-version-card-label");
      label.textContent = version.name;
      label.title = "Double-click to rename";
      label.addEventListener("dblclick", () => editLabel(version.key, label, frame));
      card.append(frame, label);
      frame.addEventListener("click", () => choose(version.key));
      frame.addEventListener("focus", () => {
        focusKey = version.key;
      });
      cards.set(version.key, card);
      grid.append(card);
    }
    reserveDialKitSpace();
  };
  const editLabel = (key, label, frame) => {
    if (closing || !options.onRename) return;
    const previous = versions.find((v) => v.key === key)?.name ?? label.textContent ?? "";
    const input = element4("input", "dialkit-version-card-input");
    input.value = previous;
    input.setAttribute("aria-label", "Version name");
    let done = false;
    const end = (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (save && name && name !== previous) {
        options.onRename(key, name);
        versions = versions.map((v) => v.key === key ? { ...v, name } : v);
        label.textContent = name;
        frame.setAttribute("aria-label", name);
      }
      input.replaceWith(label);
      frame.focus({ preventScroll: true });
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        end(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        end(false);
      }
    });
    input.addEventListener("blur", () => end(true));
    label.replaceWith(input);
    input.focus();
    input.select();
  };
  const reserveDialKitSpace = () => {
    const panel = document.querySelector('.dialkit-panel:not([data-mode="inline"])');
    const rect = panel?.getBoundingClientRect();
    const gutter = 32;
    scroller.style.paddingRight = "";
    scroller.style.paddingLeft = "";
    if (!rect || rect.width === 0) return;
    if (rect.left > window.innerWidth / 2) scroller.style.paddingRight = `${window.innerWidth - rect.left + gutter}px`;
    else scroller.style.paddingLeft = `${rect.right + gutter}px`;
  };
  const zoomedInto = (key) => {
    const frame = cards.get(key)?.querySelector(".dialkit-version-card-frame");
    if (!frame) return null;
    const prev = grid.style.transform;
    grid.style.transform = "none";
    const home = frame.getBoundingClientRect();
    const origin = grid.getBoundingClientRect();
    grid.style.transform = prev;
    const s = window.innerWidth / home.width;
    const tx = -origin.x - s * (home.x - origin.x);
    const ty = -origin.y - s * (home.y - origin.y);
    return `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
  };
  const animateTo = (transform, scene) => {
    const style = getComputedStyle(grid);
    const from2 = {
      transform: style.transform === "none" ? "translate3d(0px, 0px, 0) scale(1)" : style.transform,
      scene: parseFloat(getComputedStyle(overlay).getPropertyValue("--dialkit-scene")) || 0,
      radius: style.getPropertyValue("--dialkit-card-radius").trim() || "0px"
    };
    animations.forEach((a) => a.cancel());
    const scale = scaleOf(transform);
    const timing = {
      duration: reduceMotion ? 0 : GALLERY_SPRING.duration * 1e3,
      easing: GALLERY_SPRING.easing,
      fill: "forwards"
    };
    overlay.dataset.animating = "true";
    animations = [
      grid.animate([
        { transform: from2.transform, "--dialkit-card-radius": from2.radius },
        { transform, "--dialkit-card-radius": `${CARD_RADIUS * scene / scale}px` }
      ], timing),
      overlay.animate([{ "--dialkit-scene": from2.scene }, { "--dialkit-scene": scene }], timing)
    ];
    return Promise.all(animations.map((a) => a.finished)).then(
      () => {
        delete overlay.dataset.animating;
      },
      () => {
      }
      // superseded by a newer transition
    );
  };
  const finish = () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onResize);
    if (current === handle) current = null;
    const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reduceMotion ? 0 : SETTLE_FADE_MS,
      easing: "linear",
      fill: "forwards"
    });
    fade.onfinish = () => overlay.remove();
    options.onClose?.();
  };
  const choose = (requested) => {
    if (closing) return;
    const key = versions.some((v) => v.key === requested) ? requested : activeKey;
    closing = true;
    overlay.dataset.closing = "true";
    if (key !== activeKey) {
      options.onSelect(key);
      activeKey = key;
    }
    const target = zoomedInto(key);
    if (!target) {
      finish();
      return;
    }
    let done = false;
    const settle = () => {
      if (!done) {
        done = true;
        finish();
      }
    };
    animateTo(target, 0).then(settle);
    setTimeout(settle, GALLERY_SPRING.duration * 750);
  };
  const onKey = (e) => {
    if (e.target instanceof HTMLInputElement && overlay.contains(e.target)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      choose(activeKey);
      return;
    }
    const columns = columnsFor(versions.length);
    const arrows = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    if (e.key in arrows) {
      e.preventDefault();
      const index = versions.findIndex((v) => v.key === focusKey);
      const next = versions[Math.max(0, Math.min(versions.length - 1, (index < 0 ? 0 : index) + arrows[e.key]))];
      focusCard(next.key);
    }
  };
  const onResize = () => {
    if (closing) return;
    animations.forEach((a) => a.cancel());
    delete overlay.dataset.animating;
    render();
  };
  close.addEventListener("click", () => choose(activeKey));
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", onResize);
  overlay.style.setProperty("--dialkit-scene", "0");
  overlay.style.visibility = "hidden";
  document.body.append(overlay);
  render();
  const anchor = cards.get(activeKey);
  if (anchor) scroller.scrollTop = Math.max(0, anchor.offsetTop - (scroller.clientHeight - anchor.offsetHeight) / 2);
  const start = zoomedInto(activeKey);
  if (start) {
    grid.style.transform = start;
    grid.style.setProperty("--dialkit-card-radius", "0px");
  }
  overlay.style.visibility = "";
  animateTo("translate3d(0px, 0px, 0) scale(1)", 1).then(() => {
    if (closing) return;
    overlay.style.setProperty("--dialkit-scene", "1");
    grid.style.transform = "";
    grid.style.removeProperty("--dialkit-card-radius");
    animations.forEach((a) => a.cancel());
    animations = [];
  });
  focusCard(activeKey, { preventScroll: true });
  const handle = {
    select: (key) => choose(key),
    dismiss: () => choose(activeKey),
    close: () => {
      if (closing) return;
      closing = true;
      animations.forEach((a) => a.cancel());
      finish();
    },
    update: (next, nextActive) => {
      versions = next;
      activeKey = nextActive;
      for (const [key, card] of cards) {
        if (versions.some((v) => v.key === key)) continue;
        card.remove();
        cards.delete(key);
      }
      if (versions.some((v) => !cards.has(v.key)) && !closing) {
        render();
        return;
      }
      for (const version of versions) {
        const card = cards.get(version.key);
        const img = card?.querySelector("img");
        if (img && version.thumbnail && img.src !== version.thumbnail.src) img.src = version.thumbnail.src;
        const label = card?.querySelector(".dialkit-version-card-label");
        if (label && label.textContent !== version.name) label.textContent = version.name;
      }
    }
  };
  current = handle;
  return handle;
}
function scaleOf(transform) {
  const match = /scale\(([^)]+)\)/.exec(transform);
  return match ? parseFloat(match[1]) : 1;
}
var registered = false;
function registerSceneProperties() {
  if (registered || typeof CSS === "undefined" || !("registerProperty" in CSS)) return;
  registered = true;
  for (const [name, syntax, initialValue] of [
    ["--dialkit-scene", "<number>", "1"],
    ["--dialkit-card-radius", "<length>", `${CARD_RADIUS}px`]
  ]) {
    try {
      CSS.registerProperty({ name, syntax, inherits: true, initialValue });
    } catch {
    }
  }
}
function columnsFor(count) {
  const width = window.innerWidth;
  const max = width >= 1100 ? 3 : width >= 680 ? 2 : 1;
  return Math.max(1, Math.min(max, Math.max(count, 2)));
}

// src/versions/capture.ts
var SKIP_TAGS = /* @__PURE__ */ new Set(["SCRIPT", "NOSCRIPT", "TEMPLATE", "IFRAME", "LINK", "META"]);
var FROZEN = "animation: none !important; transition: none !important; caret-color: transparent !important;";
async function rasterizeViewport({ ignore, scale }) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const canvasFrames = await snapshotCanvases(ignore);
  const root = document.documentElement;
  const clone = root.cloneNode(true);
  const pairs = [];
  collectPairs(root, clone, pairs);
  const pseudoRules = [];
  const resources = [];
  let pseudoId = 0;
  for (const [source, copy] of pairs) {
    if (SKIP_TAGS.has(source.tagName) || source !== root && source.matches(ignore)) {
      copy.remove();
      continue;
    }
    const style = getComputedStyle(source);
    if (style.display === "none") {
      copy.remove();
      continue;
    }
    let css = inlineStyle(style) + FROZEN;
    copy.removeAttribute("class");
    for (const pseudo of ["::before", "::after"]) {
      const ps = getComputedStyle(source, pseudo);
      if (ps.content && ps.content !== "none" && ps.content !== "normal") {
        const cls = `dk-capture-${pseudoId++}`;
        copy.classList.add(cls);
        pseudoRules.push(`.${cls}${pseudo}{${inlineStyle(ps)}${FROZEN}}`);
      }
    }
    if (source instanceof HTMLCanvasElement) {
      const img = document.createElement("img");
      img.src = canvasFrames.get(source) ?? "";
      img.setAttribute("style", css);
      copy.replaceWith(img);
      continue;
    }
    if (source instanceof HTMLVideoElement) {
      const img = document.createElement("img");
      img.src = videoFrame(source);
      img.setAttribute("style", css);
      copy.replaceWith(img);
      continue;
    }
    if (source instanceof HTMLImageElement && copy instanceof HTMLImageElement) {
      const src = source.currentSrc || source.src;
      copy.removeAttribute("srcset");
      copy.removeAttribute("loading");
      if (src && !src.startsWith("data:")) {
        resources.push(toDataUrl(src).then((data) => {
          copy.src = data;
        }));
      }
    }
    if (source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement) {
      copy.setAttribute("value", source.value);
      if (copy instanceof HTMLTextAreaElement) copy.textContent = source.value;
    }
    const urls = [...css.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:"));
    if (urls.length) {
      resources.push(Promise.all(urls.map(async (u) => [u, await toDataUrl(u)])).then((pairs2) => {
        for (const [u, data] of pairs2) css = css.split(u).join(data);
        copy.setAttribute("style", css);
      }));
    }
    copy.setAttribute("style", css);
  }
  await Promise.all(resources);
  const body = clone.querySelector("body");
  body?.setAttribute("style", `${body.getAttribute("style") ?? ""}; margin-top: ${-window.scrollY}px; margin-left: ${-window.scrollX}px;`);
  clone.querySelectorAll("style").forEach((node) => node.remove());
  const styleEl = document.createElement("style");
  styleEl.textContent = pseudoRules.join("\n");
  clone.querySelector("head")?.append(styleEl);
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  const markup = new XMLSerializer().serializeToString(clone);
  const svg2 = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;
  const image = new Image();
  image.decoding = "async";
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg2)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = pageBackground();
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
function collectPairs(source, copy, out) {
  out.push([source, copy]);
  const a = source.children;
  const b = copy.children;
  for (let i = 0; i < a.length; i++) collectPairs(a[i], b[i], out);
}
function inlineStyle(style) {
  let css = "";
  for (let i = 0; i < style.length; i++) {
    const name = style[i];
    css += `${name}:${style.getPropertyValue(name)};`;
  }
  return css;
}
function snapshotCanvases(ignore) {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      const frames = /* @__PURE__ */ new Map();
      for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
        if (canvas.width === 0 || canvas.height === 0 || canvas.closest(ignore)) continue;
        try {
          const copy = document.createElement("canvas");
          copy.width = canvas.width;
          copy.height = canvas.height;
          copy.getContext("2d").drawImage(canvas, 0, 0);
          frames.set(canvas, copy.toDataURL("image/webp", 0.92));
        } catch {
        }
      }
      resolve(frames);
    });
  });
}
function videoFrame(video) {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    return canvas.toDataURL("image/webp", 0.9);
  } catch {
    return video.poster || "";
  }
}
var dataUrlCache = /* @__PURE__ */ new Map();
function toDataUrl(url) {
  let cached = dataUrlCache.get(url);
  if (!cached) {
    cached = fetch(url).then((res) => res.blob()).then((blob) => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    })).catch(() => "");
    dataUrlCache.set(url, cached);
  }
  return cached;
}
function pageBackground() {
  for (const el of [document.body, document.documentElement]) {
    const color = getComputedStyle(el).backgroundColor;
    if (color && color !== "transparent" && !/rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return "#ffffff";
}

// src/versions/thumbnails.ts
var BASE_VERSION = "base";
var THUMBNAIL_WIDTH = 720;
var THUMBNAIL_QUALITY = 0.8;
var IGNORE_SELECTOR = ".dialkit-root, .dialkit-version-overlay, [data-dialkit-ignore]";
var MAX_STORED_CHARS = 15e5;
function versionKey(presetId) {
  return presetId ?? BASE_VERSION;
}
var ThumbnailStoreImpl = class {
  constructor() {
    this.cache = /* @__PURE__ */ new Map();
    this.stale = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
  }
  get(panelId, key) {
    return this.read(panelId)[key];
  }
  getAll(panelId) {
    return this.read(panelId);
  }
  set(panelId, key, thumbnail) {
    this.stale.get(panelId)?.delete(key);
    const next = { ...this.read(panelId), [key]: thumbnail };
    this.write(panelId, next);
  }
  /** The version's values changed since its thumbnail was captured. */
  markStale(panelId, key) {
    let keys = this.stale.get(panelId);
    if (!keys) this.stale.set(panelId, keys = /* @__PURE__ */ new Set());
    keys.add(key);
  }
  isStale(panelId, key) {
    return this.stale.get(panelId)?.has(key) ?? false;
  }
  delete(panelId, key) {
    this.stale.get(panelId)?.delete(key);
    const current2 = this.read(panelId);
    if (!(key in current2)) return;
    const next = { ...current2 };
    delete next[key];
    this.write(panelId, next);
  }
  /** Drop thumbnails whose versions no longer exist. */
  prune(panelId, keys) {
    const current2 = this.read(panelId);
    const keep = new Set(keys);
    if (Object.keys(current2).every((key) => keep.has(key))) return;
    const next = {};
    for (const key of keys) if (current2[key]) next[key] = current2[key];
    this.write(panelId, next);
  }
  /** The panel and its versions are gone for good, so its captures can go too. */
  forget(panelId) {
    this.cache.delete(cacheKey(panelId));
    this.stale.delete(panelId);
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  read(panelId) {
    const key = cacheKey(panelId);
    const cached = this.cache.get(key);
    if (cached) return cached;
    let parsed = {};
    try {
      const raw = storageFor(panelId)?.getItem(storageKey(panelId));
      if (raw) parsed = JSON.parse(raw);
    } catch {
    }
    this.cache.set(key, parsed);
    return parsed;
  }
  write(panelId, value) {
    this.cache.set(cacheKey(panelId), value);
    this.persist(panelId, value);
    callListeners(this.listeners);
  }
  persist(panelId, value) {
    const storage = storageFor(panelId);
    if (!storage) return;
    const entries = Object.entries(value).sort((a, b) => b[1].capturedAt - a[1].capturedAt);
    for (let keep = entries.length; keep >= 0; keep--) {
      const text = JSON.stringify(Object.fromEntries(entries.slice(0, keep)));
      if (text.length > MAX_STORED_CHARS && keep > 0) continue;
      try {
        storage.setItem(storageKey(panelId), text);
        return;
      } catch {
      }
    }
  }
};
function storageFor(panelId) {
  const config = DialStore.getPresetStorage(panelId);
  if (!config || typeof window === "undefined") return null;
  try {
    return config.storage === "sessionStorage" ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}
function storageKey(panelId) {
  return `${DialStore.getPresetStorage(panelId).key}:thumbnails`;
}
function cacheKey(panelId) {
  return `${panelId}\0${DialStore.getPresetStorage(panelId)?.key ?? ""}`;
}
var ThumbnailStore = /* @__PURE__ */ pageSingleton("ThumbnailStore", () => new ThumbnailStoreImpl());
async function captureViewport() {
  if (typeof window === "undefined") return null;
  try {
    const canvas = await rasterizeViewport({
      ignore: IGNORE_SELECTOR,
      scale: Math.min(window.devicePixelRatio || 1, 2)
    });
    return { canvas, thumbnail: toThumbnail(canvas, window.innerWidth, window.innerHeight) };
  } catch {
    return null;
  }
}
function toThumbnail(canvas, width, height) {
  const scale = Math.min(1, THUMBNAIL_WIDTH / width);
  const out = document.createElement("canvas");
  out.width = Math.round(width * scale);
  out.height = Math.round(height * scale);
  const ctx = out.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return {
    src: out.toDataURL("image/webp", THUMBNAIL_QUALITY),
    width,
    height,
    capturedAt: Date.now()
  };
}

// src/versions/controller.ts
var SETTLE_DELAY_MS = 900;
function listVersions(panelId) {
  const thumbnails = ThumbnailStore.getAll(panelId);
  const presets = DialStore.getPresets(panelId);
  return [
    { key: BASE_VERSION, presetId: null, name: DialStore.getBaseName(panelId), thumbnail: thumbnails[BASE_VERSION] },
    ...presets.map((preset) => ({
      key: preset.id,
      presetId: preset.id,
      name: preset.name,
      thumbnail: thumbnails[preset.id]
    }))
  ];
}
function selectVersion(panelId, key) {
  if (key === BASE_VERSION) DialStore.clearActivePreset(panelId);
  else DialStore.loadPreset(panelId, key);
}
function renameVersion(panelId, key, name) {
  DialStore.renamePreset(panelId, key === BASE_VERSION ? null : key, name);
}
function deleteVersion(panelId, key) {
  if (key === BASE_VERSION) return;
  DialStore.deletePreset(panelId, key);
  ThumbnailStore.delete(panelId, key);
}
function watchVersionThumbnails(panelId) {
  const activeKey = () => versionKey(DialStore.getActivePresetId(panelId));
  const valuesOf = () => JSON.stringify(DialStore.getValues(panelId));
  let timer;
  let lastValues = valuesOf();
  let lastKey = activeKey();
  let capturing = null;
  let stopped = false;
  const capture = () => {
    capturing ?? (capturing = (async () => {
      const key = activeKey();
      const values = valuesOf();
      const result = await captureViewport();
      if (!result || stopped || key !== activeKey()) return;
      ThumbnailStore.set(panelId, key, result.thumbnail);
      if (valuesOf() !== values) ThumbnailStore.markStale(panelId, key);
    })().finally(() => {
      capturing = null;
    }));
    return capturing;
  };
  const flush = async () => {
    await capturing;
    const key = activeKey();
    if (!ThumbnailStore.get(panelId, key) || ThumbnailStore.isStale(panelId, key)) await capture();
    DialStore.keepEdits(panelId);
  };
  const captureMissingSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (stopped || ThumbnailStore.get(panelId, activeKey()) || DialStore.hasEdits(panelId)) return;
      if (document.querySelector(".dialkit-version-overlay, .dialkit-appshot")) {
        captureMissingSoon();
        return;
      }
      void capture();
    }, SETTLE_DELAY_MS);
  };
  const unsubscribe = DialStore.subscribe(panelId, () => {
    const values = valuesOf();
    const key = activeKey();
    if (key !== lastKey) captureMissingSoon();
    else if (values !== lastValues) ThumbnailStore.markStale(panelId, key);
    lastValues = values;
    lastKey = key;
  });
  ThumbnailStore.prune(panelId, [BASE_VERSION, ...DialStore.getPresets(panelId).map((p) => p.id)]);
  ThumbnailStore.markStale(panelId, lastKey);
  captureMissingSoon();
  return {
    flush,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      const gone = !DialStore.getPanel(panelId) && Object.keys(DialStore.getValues(panelId)).length === 0;
      if (gone) ThumbnailStore.forget(panelId);
    }
  };
}
function openVersionsOverview(panelId, theme, onClose) {
  const key = versionKey(DialStore.getActivePresetId(panelId));
  const handle = openVersionGrid({
    versions: listVersions(panelId),
    activeKey: key,
    theme,
    onSelect: (next) => selectVersion(panelId, next),
    onRename: (next, name) => renameVersion(panelId, next, name),
    onClose: () => {
      stopThumbnails();
      stopVersions();
      onClose?.();
    }
  });
  const refresh = () => handle.update(listVersions(panelId), versionKey(DialStore.getActivePresetId(panelId)));
  const stopThumbnails = ThumbnailStore.subscribe(refresh);
  const stopVersions = DialStore.subscribe(panelId, refresh);
  return handle;
}

// src/solid/components/PresetManager.tsx
var _tmpl$30 = /* @__PURE__ */ _$template15(`<svg><path></svg>`, false, true, false);
var _tmpl$210 = /* @__PURE__ */ _$template15(`<div class="dialkit-root dialkit-preset-dropdown"style=position:fixed><div class=dialkit-preset-item><svg class=dialkit-preset-check viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round aria-hidden=true></svg><button type=button class=dialkit-preset-name></button></div><div class=dialkit-preset-divider role=separator></div><button type=button class=dialkit-preset-create><svg class=dialkit-preset-check viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2.5 stroke-linecap=round aria-hidden=true><path></path></svg>New version`);
var _tmpl$36 = /* @__PURE__ */ _$template15(`<div class=dialkit-preset-manager><button class=dialkit-preset-trigger type=button aria-haspopup=menu aria-label=Versions><span class=dialkit-preset-label></span><svg class=dialkit-select-chevron viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2.5 stroke-linecap=round stroke-linejoin=round style=opacity:0.6><path>`);
var _tmpl$43 = /* @__PURE__ */ _$template15(`<div class=dialkit-preset-item><svg class=dialkit-preset-check viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round aria-hidden=true></svg><button type=button class=dialkit-preset-name></button><button class=dialkit-preset-delete type=button><svg viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round><path></path><path></path><path></path><path></path><path>`);
function PresetManager(props) {
  const [pos, setPos] = createSignal10({
    top: 0,
    left: 0,
    width: 0
  });
  const [portalTarget, setPortalTarget] = createSignal10(null);
  let triggerRef;
  let dropdownRef;
  let chevronRef;
  let chevronAnim = null;
  const activePreset = () => props.presets.find((p) => p.id === props.activePresetId);
  const dropdown = createDropdownPresence((el, done) => animate5(el, {
    opacity: 0,
    y: 4,
    scale: 0.97
  }, {
    type: "spring",
    visualDuration: 0.15,
    bounce: 0,
    onComplete: done
  }));
  onMount10(() => {
    setPortalTarget(getDialKitPortalRoot(triggerRef) ?? document.body);
    onCleanup15(() => chevronAnim?.stop());
  });
  createEffect15(on5(dropdown.isOpen, (open) => {
    if (!chevronRef) return;
    chevronAnim?.stop();
    chevronAnim = animate5(chevronRef, {
      rotate: open ? 180 : 0,
      opacity: 0.6
    }, {
      type: "spring",
      visualDuration: 0.2,
      bounce: 0.15
    });
  }, {
    defer: true
  }));
  const updatePos = () => {
    const root = portalTarget();
    if (!triggerRef || !root) return;
    setPos(getDropdownPosition(triggerRef, root, {
      fixed: true,
      dropdownHeight: (dropdownRef?.scrollHeight ?? 0) + 2
    }));
  };
  const openDropdown = () => {
    updatePos();
    dropdown.open();
  };
  const toggle = () => {
    if (dropdown.isOpen()) dropdown.close();
    else openDropdown();
  };
  createDropdownDismiss({
    isOpen: dropdown.isOpen,
    contains: (target) => triggerRef?.contains(target) || dropdown.contains(target),
    onDismiss: dropdown.close,
    onViewportChange: updatePos
  });
  createEffect15(() => {
    if (!dropdown.isOpen()) return;
    onCleanup15(observeDropdownKeyboard(triggerRef, () => dropdownRef, dropdown.close, "presets"));
  });
  const handleSelect = (presetId) => {
    if (presetId) DialStore.loadPreset(props.panelId, presetId);
    else DialStore.clearActivePreset(props.panelId);
    dropdown.close();
  };
  const handleDelete = (e, presetId) => {
    e.stopPropagation();
    deleteVersion(props.panelId, presetId);
  };
  return (() => {
    var _el$ = _tmpl$36(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild, _el$4 = _el$3.nextSibling, _el$5 = _el$4.firstChild;
    _el$2.$$keydown = (e) => openDropdownOnKey(e, openDropdown);
    _el$2.$$click = toggle;
    var _ref$ = triggerRef;
    typeof _ref$ === "function" ? _$use11(_ref$, _el$2) : triggerRef = _el$2;
    _$insert11(_el$3, (() => {
      var _c$ = _$memo8(() => !!activePreset());
      return () => _c$() ? activePreset().name : DialStore.getBaseName(props.panelId);
    })());
    var _ref$2 = chevronRef;
    typeof _ref$2 === "function" ? _$use11(_ref$2, _el$4) : chevronRef = _el$4;
    _$setAttribute9(_el$5, "d", ICON_CHEVRON);
    _$insert11(_el$, _$createComponent10(Show8, {
      get when() {
        return !!portalTarget();
      },
      get children() {
        return _$createComponent10(Portal2, {
          get mount() {
            return portalTarget();
          },
          get children() {
            return _$createComponent10(Show8, {
              get when() {
                return dropdown.mounted();
              },
              get children() {
                var _el$6 = _tmpl$210(), _el$7 = _el$6.firstChild, _el$8 = _el$7.firstChild, _el$0 = _el$8.nextSibling, _el$1 = _el$7.nextSibling, _el$10 = _el$1.nextSibling, _el$11 = _el$10.firstChild, _el$12 = _el$11.firstChild;
                _$use11((el) => {
                  dropdownRef = el;
                  dropdown.setRef(el);
                  animate5(el, {
                    opacity: [0, 1],
                    y: [4, 0],
                    scale: [0.97, 1]
                  }, {
                    type: "spring",
                    visualDuration: 0.15,
                    bounce: 0
                  });
                }, _el$6);
                _el$7.$$click = () => handleSelect(null);
                _$insert11(_el$8, _$createComponent10(Show8, {
                  get when() {
                    return !props.activePresetId;
                  },
                  get children() {
                    var _el$9 = _tmpl$30();
                    _$setAttribute9(_el$9, "d", ICON_CHECK);
                    return _el$9;
                  }
                }));
                _$insert11(_el$0, () => DialStore.getBaseName(props.panelId));
                _$insert11(_el$6, _$createComponent10(For4, {
                  get each() {
                    return props.presets;
                  },
                  children: (preset) => (() => {
                    var _el$13 = _tmpl$43(), _el$14 = _el$13.firstChild, _el$16 = _el$14.nextSibling, _el$17 = _el$16.nextSibling, _el$18 = _el$17.firstChild, _el$19 = _el$18.firstChild, _el$20 = _el$19.nextSibling, _el$21 = _el$20.nextSibling, _el$22 = _el$21.nextSibling, _el$23 = _el$22.nextSibling;
                    _el$13.$$click = () => handleSelect(preset.id);
                    _$insert11(_el$14, _$createComponent10(Show8, {
                      get when() {
                        return preset.id === props.activePresetId;
                      },
                      get children() {
                        var _el$15 = _tmpl$30();
                        _$setAttribute9(_el$15, "d", ICON_CHECK);
                        return _el$15;
                      }
                    }));
                    _$insert11(_el$16, () => preset.name);
                    _el$17.$$click = (e) => handleDelete(e, preset.id);
                    _$effect10((_p$) => {
                      var _v$9 = String(preset.id === props.activePresetId), _v$0 = `Delete ${preset.name}`, _v$1 = ICON_TRASH[0], _v$10 = ICON_TRASH[1], _v$11 = ICON_TRASH[2], _v$12 = ICON_TRASH[3], _v$13 = ICON_TRASH[4];
                      _v$9 !== _p$.e && _$setAttribute9(_el$13, "data-active", _p$.e = _v$9);
                      _v$0 !== _p$.t && _$setAttribute9(_el$17, "title", _p$.t = _v$0);
                      _v$1 !== _p$.a && _$setAttribute9(_el$19, "d", _p$.a = _v$1);
                      _v$10 !== _p$.o && _$setAttribute9(_el$20, "d", _p$.o = _v$10);
                      _v$11 !== _p$.i && _$setAttribute9(_el$21, "d", _p$.i = _v$11);
                      _v$12 !== _p$.n && _$setAttribute9(_el$22, "d", _p$.n = _v$12);
                      _v$13 !== _p$.s && _$setAttribute9(_el$23, "d", _p$.s = _v$13);
                      return _p$;
                    }, {
                      e: void 0,
                      t: void 0,
                      a: void 0,
                      o: void 0,
                      i: void 0,
                      n: void 0,
                      s: void 0
                    });
                    return _el$13;
                  })()
                }), _el$1);
                _el$10.$$click = () => {
                  if (props.onAdd) props.onAdd();
                  else DialStore.saveNewPreset(props.panelId);
                  dropdown.close();
                  triggerRef.focus();
                };
                _$effect10((_p$) => {
                  var _v$ = `${pos().top}px`, _v$2 = `${pos().left}px`, _v$3 = `${pos().width}px`, _v$4 = String(!props.activePresetId), _v$5 = ICON_PLUS[0];
                  _v$ !== _p$.e && _$setStyleProperty4(_el$6, "top", _p$.e = _v$);
                  _v$2 !== _p$.t && _$setStyleProperty4(_el$6, "left", _p$.t = _v$2);
                  _v$3 !== _p$.a && _$setStyleProperty4(_el$6, "min-width", _p$.a = _v$3);
                  _v$4 !== _p$.o && _$setAttribute9(_el$7, "data-active", _p$.o = _v$4);
                  _v$5 !== _p$.i && _$setAttribute9(_el$12, "d", _p$.i = _v$5);
                  return _p$;
                }, {
                  e: void 0,
                  t: void 0,
                  a: void 0,
                  o: void 0,
                  i: void 0
                });
                return _el$6;
              }
            });
          }
        });
      }
    }), null);
    _$effect10((_p$) => {
      var _v$6 = String(dropdown.isOpen()), _v$7 = String(!!activePreset()), _v$8 = dropdown.isOpen();
      _v$6 !== _p$.e && _$setAttribute9(_el$2, "data-open", _p$.e = _v$6);
      _v$7 !== _p$.t && _$setAttribute9(_el$2, "data-has-preset", _p$.t = _v$7);
      _v$8 !== _p$.a && _$setAttribute9(_el$2, "aria-expanded", _p$.a = _v$8);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0
    });
    return _el$;
  })();
}
_$delegateEvents9(["click", "keydown"]);

// src/solid/components/VersionGallery.tsx
import { template as _$template16 } from "solid-js/web";
import { use as _$use12 } from "solid-js/web";
import { createEffect as createEffect16, onCleanup as onCleanup16, onMount as onMount11 } from "solid-js";

// src/versions/appshot.ts
var APPSHOT = {
  shutterFadeIn: 150,
  // ms, ease-in-out
  moveFallbackDelay: 200,
  // ms; the flight starts when the shutter is in, or after this
  imageFadeIn: 180,
  // ms, ease-in, over the opaque shutter
  arcOvershoot: 50,
  // px the path swings past the target, vertically
  sizeBump: 0.06,
  // peak extra size mid-flight
  paddingX: 20,
  // px of shadow room around the flying frame
  paddingTop: 10,
  minCornerRadius: 2,
  landingAt: 0.75,
  // progress at which the real thumbnail shows underneath
  labelAt: 0.95
  // progress at which the thumbnail's label fades in
};
var EASE_IN = "cubic-bezier(0.42, 0, 1, 1)";
var EASE_IN_OUT = "cubic-bezier(0.42, 0, 0.58, 1)";
var lerp = (a, b, t) => a + (b - a) * t;
var clamp01 = (v) => Math.min(1, Math.max(0, v));
function frameAt(source, target, p) {
  const sx = source.x + source.width / 2;
  const sy = source.y + source.height / 2;
  const tx = target.x + target.width / 2;
  const ty = target.y + target.height / 2;
  const my = ty + (ty < sy ? -1 : 1) * APPSHOT.arcOvershoot;
  const cx = 2 * ((sx + tx) / 2 - 0.25 * sx - 0.25 * tx);
  const cy = 2 * (my - 0.25 * sy - 0.25 * ty);
  const q = 1 - p;
  const x = q * q * sx + 2 * p * q * cx + p * p * tx;
  const y = q * q * sy + 2 * p * q * cy + p * p * ty;
  const swell = 1 + q * Math.sin(Math.PI * p) * APPSHOT.sizeBump;
  const width = lerp(source.width, target.width, p) * swell;
  const height = lerp(source.height, target.height, p) * swell;
  return { x: x - width / 2, y: y - height / 2, width, height };
}
function startAppshot() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const source = { x: 0, y: 0, width: W, height: H };
  const container = layer("dialkit-appshot");
  const shadow = layer("dialkit-appshot-shadow");
  const card = layer("dialkit-appshot-card");
  const shutter = layer("dialkit-appshot-shutter");
  const image = layer("dialkit-appshot-image");
  card.append(shutter, image);
  container.append(shadow, card);
  for (const node of [card, shutter, image]) {
    node.style.width = `${W}px`;
    node.style.height = `${H}px`;
  }
  document.body.append(container);
  const shutterIn = shutter.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: APPSHOT.shutterFadeIn,
    easing: EASE_IN_OUT,
    fill: "forwards"
  });
  const ready = Promise.race([
    shutterIn.finished.catch(() => {
    }),
    new Promise((resolve) => setTimeout(resolve, APPSHOT.moveFallbackDelay))
  ]);
  const cancel = () => container.remove();
  const fly = async (frame, slot, { onLanding, onLabel }) => {
    await ready;
    const rect = slot?.getBoundingClientRect();
    if (!slot || !rect || rect.width === 0) {
      const out = shutter.animate([{ opacity: 1 }, { opacity: 0 }], { duration: APPSHOT.imageFadeIn, easing: EASE_IN, fill: "forwards" });
      await out.finished.catch(() => {
      });
      cancel();
      return;
    }
    const target = {
      x: rect.x - APPSHOT.paddingX,
      y: rect.y - APPSHOT.paddingTop,
      width: rect.width + APPSHOT.paddingX * 2,
      height: rect.height + APPSHOT.paddingTop
    };
    const slotRadius = Math.min(parseFloat(getComputedStyle(slot).borderRadius) || 0, rect.width / 2, rect.height / 2);
    const steps = 48;
    const samples = Array.from({ length: steps + 1 }, (_, i) => {
      const p = i / steps;
      const f = frameAt(source, target, p);
      const padX = Math.min(Math.floor((f.width - 1) / 2), APPSHOT.paddingX * p);
      const padTop = APPSHOT.paddingTop * p;
      const boxW = f.width - padX * 2;
      const boxH = f.height - padTop;
      const k = Math.min(boxW / W, boxH / H);
      const frameRadius = lerp(0, slotRadius, p);
      return {
        p,
        k,
        x: f.x + padX + (boxW - W * k) / 2,
        y: f.y + padTop,
        radius: lerp(frameRadius, Math.max(APPSHOT.minCornerRadius, slotRadius), p),
        fade: clamp01((p - APPSHOT.landingAt) * 4)
      };
    });
    const end = samples[steps];
    shadow.style.width = `${W * end.k}px`;
    shadow.style.height = `${H * end.k}px`;
    shadow.style.borderRadius = `${slotRadius}px`;
    frame.className = "dialkit-appshot-frame";
    image.append(frame);
    container.dataset.flying = "true";
    shutterIn.finish();
    image.animate([{ opacity: 0 }, { opacity: 1 }], { duration: APPSHOT.imageFadeIn, easing: EASE_IN, fill: "forwards" });
    const timing = { duration: GALLERY_SPRING.duration * 1e3, easing: GALLERY_SPRING.easing, fill: "forwards" };
    const flight = card.animate(samples.map((s) => ({
      offset: s.p,
      transform: `translate3d(${s.x}px, ${s.y}px, 0) scale(${s.k})`
    })), timing);
    card.animate(samples.map((s) => ({ offset: s.p, borderRadius: `${s.radius / s.k}px` })), timing);
    shadow.animate(samples.map((s) => ({
      offset: s.p,
      transform: `translate3d(${s.x}px, ${s.y}px, 0) scale(${s.k / end.k})`,
      opacity: s.p * (1 - 0.8 * s.fade)
    })), timing);
    let landed = false;
    let labeled = false;
    const land = () => {
      if (!landed) {
        landed = true;
        onLanding();
      }
    };
    const label = () => {
      land();
      if (!labeled) {
        labeled = true;
        onLabel();
      }
    };
    const landTimer = setTimeout(land, GALLERY_SPRING.timeAt(APPSHOT.landingAt) * 1e3);
    const labelTimer = setTimeout(label, GALLERY_SPRING.timeAt(APPSHOT.labelAt) * 1e3);
    await flight.finished.catch(() => {
    });
    clearTimeout(landTimer);
    clearTimeout(labelTimer);
    label();
    container.remove();
  };
  return { fly, cancel };
}
var ArrivalStoreImpl = class {
  constructor() {
    this.arrivals = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
  }
  get(panelId) {
    return this.arrivals.get(panelId) ?? null;
  }
  set(panelId, arrival) {
    if (arrival) this.arrivals.set(panelId, arrival);
    else this.arrivals.delete(panelId);
    callListeners(this.listeners);
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
};
var ArrivalStore = /* @__PURE__ */ pageSingleton("ArrivalStore", () => new ArrivalStoreImpl());
async function saveVersionWithAppshot(panelId, resolveSlot) {
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const previousKey = versionKey(DialStore.getActivePresetId(panelId));
  const capturedValues = JSON.stringify(DialStore.getValues(panelId));
  const appshot = reduceMotion ? null : startAppshot();
  const capture = await captureViewport();
  if (!DialStore.getPanel(panelId)) {
    appshot?.cancel();
    return null;
  }
  const edited = DialStore.hasEdits(panelId);
  let id;
  try {
    id = DialStore.saveNewPreset(panelId);
  } catch (error) {
    appshot?.cancel();
    throw error;
  }
  if (appshot && capture) ArrivalStore.set(panelId, { key: id, stage: "pending" });
  if (capture) {
    const matches = JSON.stringify(DialStore.getValues(panelId)) === capturedValues;
    ThumbnailStore.set(panelId, id, capture.thumbnail);
    if (!matches) ThumbnailStore.markStale(panelId, id);
    if (matches && !edited && (!ThumbnailStore.get(panelId, previousKey) || ThumbnailStore.isStale(panelId, previousKey))) {
      ThumbnailStore.set(panelId, previousKey, capture.thumbnail);
    }
  }
  if (!appshot || !capture) {
    appshot?.cancel();
    return id;
  }
  try {
    await appshot.fly(capture.canvas, await resolveSlot(id), {
      onLanding: () => ArrivalStore.set(panelId, { key: id, stage: "landing" }),
      onLabel: () => ArrivalStore.set(panelId, null)
    });
  } finally {
    ArrivalStore.set(panelId, null);
  }
  return id;
}
function layer(className) {
  const node = document.createElement("div");
  node.className = className;
  node.dataset.dialkitIgnore = "";
  return node;
}

// src/versions/gallery.ts
function mountVersionGallery(host, initial) {
  let props = initial;
  let overview = null;
  let opening = false;
  let saving = false;
  let editing = null;
  let switchingTo = null;
  let destroyed = false;
  const root = element4("div", "dialkit-versions");
  const actions = element4("div", "dialkit-versions-actions");
  const save = element4("button", "dialkit-versions-button");
  save.dataset.primary = "true";
  save.append(icon2(ICON_PLUS, "", "0 0 24 24"), "Save version");
  const toggle = element4("button", "dialkit-versions-button");
  toggle.dataset.icon = "true";
  const grid = svg("svg", { viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true" });
  for (const d of ICON_GRID) grid.append(svg("path", { d }));
  toggle.append(grid);
  actions.append(save, toggle);
  const strip = element4("div", "dialkit-versions-strip");
  strip.setAttribute("role", "listbox");
  strip.setAttribute("aria-label", "Versions");
  root.append(actions, strip);
  host.prepend(root);
  const thumbs = /* @__PURE__ */ new Map();
  const syncCopy = (disabled) => {
    const panel = root.closest(".dialkit-folder");
    panel?.toggleAttribute("data-version-overview", disabled);
    const copy = panel?.querySelector(".dialkit-toolbar-primary[data-wide]");
    if (copy) copy.disabled = disabled;
  };
  const busy = () => !!overview || opening || saving;
  const render = () => {
    const { panelId } = props;
    const versions = listVersions(panelId);
    const activeKey = versionKey(DialStore.getActivePresetId(panelId));
    const arrival = ArrivalStore.get(panelId);
    const many = versions.length > 1;
    root.dataset.panel = panelId;
    toggle.hidden = !many;
    toggle.setAttribute("aria-pressed", String(!!overview || opening));
    root.toggleAttribute("data-overview", !!overview);
    syncCopy(!!overview);
    save.disabled = busy();
    toggle.setAttribute("aria-label", `All versions (${versions.length})`);
    toggle.title = `All versions (${versions.length})`;
    strip.hidden = !many;
    const keys = new Set(versions.map((v) => v.key));
    for (const [key, node] of thumbs) {
      if (!keys.has(key)) {
        node.remove();
        thumbs.delete(key);
      }
    }
    versions.forEach((version, index) => {
      const node = thumbs.get(version.key) ?? createThumb(version.key);
      const frame = node.firstElementChild;
      node.dataset.active = String(version.key === activeKey);
      frame.setAttribute("aria-selected", String(version.key === activeKey));
      frame.setAttribute("aria-label", version.name);
      if (arrival?.key === version.key) node.dataset.arrival = arrival.stage;
      else delete node.dataset.arrival;
      const img = frame.querySelector("img");
      if (version.thumbnail && img?.getAttribute("src") !== version.thumbnail.src) {
        const next = img ?? element4("img");
        next.alt = "";
        next.draggable = false;
        next.src = version.thumbnail.src;
        if (!img) frame.append(next);
      }
      const label = node.querySelector(".dialkit-version-thumb-label");
      if (label && editing !== version.key) label.textContent = version.name;
      const remove = node.querySelector(".dialkit-version-thumb-delete");
      if (remove) remove.setAttribute("aria-label", `Delete ${version.name}`);
      if (strip.children[index] !== node) strip.insertBefore(node, strip.children[index] ?? null);
    });
  };
  const createThumb = (key) => {
    const node = element4("div", "dialkit-version-thumb");
    node.dataset.version = key;
    const frame = element4("button", "dialkit-version-thumb-frame");
    frame.setAttribute("role", "option");
    frame.addEventListener("click", () => {
      if (overview) overview.select(key);
      else void switchTo(key);
    });
    const label = element4("span", "dialkit-version-thumb-label");
    label.title = "Double-click to rename";
    label.addEventListener("dblclick", () => rename(key, label));
    node.append(frame, label);
    if (key !== versionKey(null)) {
      const remove = element4("button", "dialkit-version-thumb-delete");
      remove.append(icon2(ICON_CLOSE));
      remove.addEventListener("click", () => {
        if (!busy()) deleteVersion(props.panelId, key);
      });
      node.append(remove);
    }
    thumbs.set(key, node);
    return node;
  };
  const rename = (key, label) => {
    const current2 = listVersions(props.panelId).find((v) => v.key === key)?.name ?? "";
    const input = element4("input", "dialkit-version-thumb-label dialkit-version-thumb-input");
    input.value = current2;
    input.setAttribute("aria-label", "Version name");
    editing = key;
    let done = false;
    const end = (commit) => {
      if (done) return;
      done = true;
      editing = null;
      input.replaceWith(label);
      if (commit) renameVersion(props.panelId, key, input.value);
      render();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") end(true);
      else if (e.key === "Escape") end(false);
    });
    input.addEventListener("blur", () => end(true));
    label.replaceWith(input);
    input.focus();
    input.select();
  };
  const switchTo = async (key) => {
    if (switchingTo !== null) {
      switchingTo = key;
      return;
    }
    if (saving || opening) return;
    if (key === versionKey(DialStore.getActivePresetId(props.panelId))) return;
    switchingTo = key;
    await watcher.flush();
    const next = switchingTo;
    switchingTo = null;
    if (!destroyed) selectVersion(props.panelId, next);
  };
  save.addEventListener("click", async () => {
    if (busy()) return;
    saving = true;
    render();
    try {
      await saveVersionWithAppshot(props.panelId, async (key) => {
        await new Promise(requestAnimationFrame);
        const slot = thumbs.get(key)?.querySelector(".dialkit-version-thumb-frame") ?? null;
        slot?.scrollIntoView({ block: "nearest", inline: "nearest" });
        return slot;
      });
    } finally {
      saving = false;
      if (!destroyed) render();
    }
  });
  toggle.addEventListener("click", async () => {
    if (overview) {
      overview.dismiss();
      return;
    }
    if (opening || saving) return;
    opening = true;
    render();
    await watcher.flush();
    opening = false;
    if (destroyed) return;
    overview = openVersionsOverview(props.panelId, props.theme, () => {
      overview = null;
      render();
    });
    render();
  });
  const syncAspect = () => root.style.setProperty("--dialkit-version-aspect", String(window.innerWidth / window.innerHeight));
  syncAspect();
  window.addEventListener("resize", syncAspect);
  let watcher = watchVersionThumbnails(props.panelId);
  let stopStore = DialStore.subscribe(props.panelId, render);
  const stopThumbnails = ThumbnailStore.subscribe(render);
  const stopArrivals = ArrivalStore.subscribe(render);
  render();
  return {
    update(next) {
      if (next.panelId !== props.panelId) {
        watcher.stop();
        stopStore();
        thumbs.forEach((node) => node.remove());
        thumbs.clear();
        watcher = watchVersionThumbnails(next.panelId);
        stopStore = DialStore.subscribe(next.panelId, render);
      }
      props = next;
      render();
    },
    destroy() {
      destroyed = true;
      overview?.close();
      syncCopy(false);
      watcher.stop();
      stopStore();
      stopThumbnails();
      stopArrivals();
      window.removeEventListener("resize", syncAspect);
      root.remove();
    }
  };
}

// src/solid/components/VersionGallery.tsx
var _tmpl$31 = /* @__PURE__ */ _$template16(`<div class=dialkit-versions-host>`);
function VersionGallery(props) {
  let host;
  onMount11(() => {
    const gallery = mountVersionGallery(host, {
      panelId: props.panelId,
      theme: props.theme
    });
    createEffect16(() => gallery.update({
      panelId: props.panelId,
      theme: props.theme
    }));
    onCleanup16(() => gallery.destroy());
  });
  return (() => {
    var _el$ = _tmpl$31();
    var _ref$ = host;
    typeof _ref$ === "function" ? _$use12(_ref$, _el$) : host = _el$;
    return _el$;
  })();
}

// src/solid/components/Panel.tsx
var _tmpl$37 = /* @__PURE__ */ _$template17(`<button class="dialkit-toolbar-add dialkit-toolbar-primary"title="Copy parameters"aria-label="Copy parameters"><span class=dialkit-toolbar-copy-icon-wrap><span class=dialkit-toolbar-copy-icon style="opacity:1;transform:scale(1);filter:blur(0px);transform-origin:50% 50%"><svg viewBox="0 0 24 24"fill=none width=16 height=16><path stroke=currentColor stroke-width=2 stroke-linejoin=round></path><path stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round></path></svg></span><span class=dialkit-toolbar-copy-icon style="opacity:0;transform:scale(0.5);filter:blur(4px);transform-origin:50% 50%"><svg viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round width=16 height=16><path>`);
var _tmpl$211 = /* @__PURE__ */ _$template17(`<span>`);
var _tmpl$38 = /* @__PURE__ */ _$template17(`<div class=dialkit-panel-wrapper>`);
function Panel(props) {
  const panelId = props.panel.id;
  const [copied, setCopied] = createSignal11(false);
  let copyTimeout;
  const [values, setValues] = createSignal11(DialStore.getValues(panelId));
  const [presets, setPresets] = createSignal11(DialStore.getPresets(panelId));
  const [activePresetId, setActivePresetId] = createSignal11(DialStore.getActivePresetId(panelId));
  const [storeOpen, setStoreOpen] = createSignal11(DialStore.getPanelOpen(panelId));
  const isOpen = () => storeOpen() ?? props.defaultOpen ?? true;
  const versions = () => props.versions ?? "thumbnails";
  let copyButtonRef;
  let copyClipboardIconRef;
  let copyCheckIconRef;
  let copyTapAnim = null;
  let copyClipboardAnim = null;
  let copyCheckAnim = null;
  const tapTransition = {
    type: "spring",
    visualDuration: 0.15,
    bounce: 0.3
  };
  if (!isServer5) {
    onCleanup17(DialStore.subscribe(panelId, () => {
      batch(() => {
        setValues(DialStore.getValues(panelId));
        setPresets(DialStore.getPresets(panelId));
        setActivePresetId(DialStore.getActivePresetId(panelId));
        setStoreOpen(DialStore.getPanelOpen(panelId));
      });
    }));
  }
  onMount12(() => DialStore.initPanelOpen(panelId, props.defaultOpen ?? true));
  const handleCopy = async () => {
    if (!await copyText(buildCopyInstruction("createDialKit", props.panel.name, values()))) return;
    setCopied(true);
    clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => setCopied(false), 1500);
  };
  createEffect17(on6(copied, (isCopied) => {
    if (!copyClipboardIconRef || !copyCheckIconRef) return;
    copyClipboardAnim?.stop();
    copyCheckAnim?.stop();
    const transition = {
      type: "spring",
      visualDuration: 0.3,
      bounce: 0.2
    };
    copyClipboardAnim = animate6(copyClipboardIconRef, {
      opacity: isCopied ? 0 : 1,
      scale: isCopied ? 0.5 : 1,
      filter: isCopied ? "blur(4px)" : "blur(0px)"
    }, transition);
    copyCheckAnim = animate6(copyCheckIconRef, {
      opacity: isCopied ? 1 : 0,
      scale: isCopied ? 1 : 0.5,
      filter: isCopied ? "blur(0px)" : "blur(4px)"
    }, transition);
  }, {
    defer: true
  }));
  onCleanup17(() => {
    clearTimeout(copyTimeout);
    copyTapAnim?.stop();
    copyClipboardAnim?.stop();
    copyCheckAnim?.stop();
  });
  const handleCopyTapStart = () => {
    if (!copyButtonRef) return;
    copyTapAnim?.stop();
    copyTapAnim = animate6(copyButtonRef, {
      scale: 0.95
    }, tapTransition);
  };
  const handleCopyTapEnd = () => {
    if (!copyButtonRef) return;
    copyTapAnim?.stop();
    copyTapAnim = animate6(copyButtonRef, {
      scale: 1
    }, tapTransition);
  };
  const handleOpenChange = (open) => {
    DialStore.setPanelOpen(panelId, open);
    props.onOpenChange?.(open);
  };
  const toolbar = [_$memo9(() => _$memo9(() => versions() === "menu")() && _$createComponent11(PresetManager, {
    panelId,
    get presets() {
      return presets();
    },
    get activePresetId() {
      return activePresetId();
    }
  })), (() => {
    var _el$ = _tmpl$37(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild, _el$4 = _el$3.firstChild, _el$5 = _el$4.firstChild, _el$6 = _el$5.nextSibling, _el$7 = _el$3.nextSibling, _el$8 = _el$7.firstChild, _el$9 = _el$8.firstChild;
    _el$.addEventListener("pointerleave", handleCopyTapEnd);
    _el$.addEventListener("pointercancel", handleCopyTapEnd);
    _el$.$$pointerup = handleCopyTapEnd;
    _el$.$$pointerdown = handleCopyTapStart;
    _el$.$$click = handleCopy;
    var _ref$ = copyButtonRef;
    typeof _ref$ === "function" ? _$use13(_ref$, _el$) : copyButtonRef = _el$;
    var _ref$2 = copyClipboardIconRef;
    typeof _ref$2 === "function" ? _$use13(_ref$2, _el$3) : copyClipboardIconRef = _el$3;
    var _ref$3 = copyCheckIconRef;
    typeof _ref$3 === "function" ? _$use13(_ref$3, _el$7) : copyCheckIconRef = _el$7;
    _$setAttribute10(_el$9, "d", ICON_CHECK);
    _$insert12(_el$, (() => {
      var _c$ = _$memo9(() => versions() !== "menu");
      return () => _c$() && (() => {
        var _el$0 = _tmpl$211();
        _$insert12(_el$0, () => copied() ? "Copied" : "Copy parameters");
        return _el$0;
      })();
    })(), null);
    _$effect11((_p$) => {
      var _v$ = versions() !== "menu" ? "true" : void 0, _v$2 = ICON_CLIPBOARD_PLAIN.board, _v$3 = ICON_CLIPBOARD_PLAIN.body;
      _v$ !== _p$.e && _$setAttribute10(_el$, "data-wide", _p$.e = _v$);
      _v$2 !== _p$.t && _$setAttribute10(_el$5, "d", _p$.t = _v$2);
      _v$3 !== _p$.a && _$setAttribute10(_el$6, "d", _p$.a = _v$3);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0
    });
    return _el$;
  })(), _$memo9(() => props.toolbarExtra)];
  const content = () => [_$memo9(() => _$memo9(() => versions() !== "menu")() && _$createComponent11(VersionGallery, {
    panelId,
    get theme() {
      return props.theme;
    }
  })), _$createComponent11(ControlRenderer, {
    panelId,
    get controls() {
      return props.panel.controls;
    },
    get values() {
      return values();
    }
  })];
  if (props.variant === "section") {
    return _$createComponent11(Folder, {
      get title() {
        return props.panel.name;
      },
      get open() {
        return isOpen();
      },
      onOpenChange: handleOpenChange,
      toolbar,
      get children() {
        return content();
      }
    });
  }
  return (() => {
    var _el$1 = _tmpl$38();
    _$insert12(_el$1, _$createComponent11(RootPanel, {
      get title() {
        return props.panel.name;
      },
      get open() {
        return isOpen();
      },
      get inline() {
        return props.inline ?? false;
      },
      onOpenChange: handleOpenChange,
      toolbar,
      get children() {
        return content();
      }
    }));
    return _el$1;
  })();
}
_$delegateEvents10(["click", "pointerdown", "pointerup"]);

// src/solid/components/Timeline/TimelineToggleButton.tsx
import { template as _$template18 } from "solid-js/web";
import { delegateEvents as _$delegateEvents11 } from "solid-js/web";
import { setAttribute as _$setAttribute11 } from "solid-js/web";
import { effect as _$effect12 } from "solid-js/web";
import { insert as _$insert13 } from "solid-js/web";
import { createComponent as _$createComponent12 } from "solid-js/web";
import { For as For5 } from "solid-js";
var _tmpl$39 = /* @__PURE__ */ _$template18(`<button class="dialkit-toolbar-add dialkit-timeline-toolbar-toggle"><svg viewBox="0 0 24 24"fill=none aria-hidden=true>`);
var _tmpl$212 = /* @__PURE__ */ _$template18(`<svg><path fill=currentColor></svg>`, false, true, false);
function TimelineToggleButton() {
  const visible = fromStore(() => TimelineUiStore.getVisible(), (notify) => TimelineUiStore.subscribe(notify));
  const label = () => visible() ? "Hide timeline" : "Show timeline";
  return (() => {
    var _el$ = _tmpl$39(), _el$2 = _el$.firstChild;
    _el$.$$click = () => TimelineUiStore.toggle();
    _$insert13(_el$2, _$createComponent12(For5, {
      each: ICON_TIMELINE,
      children: (path) => (() => {
        var _el$3 = _tmpl$212();
        _$setAttribute11(_el$3, "d", path);
        return _el$3;
      })()
    }));
    _$effect12((_p$) => {
      var _v$ = visible() || void 0, _v$2 = visible(), _v$3 = label(), _v$4 = label();
      _v$ !== _p$.e && _$setAttribute11(_el$, "data-active", _p$.e = _v$);
      _v$2 !== _p$.t && _$setAttribute11(_el$, "aria-pressed", _p$.t = _v$2);
      _v$3 !== _p$.a && _$setAttribute11(_el$, "aria-label", _p$.a = _v$3);
      _v$4 !== _p$.o && _$setAttribute11(_el$, "title", _p$.o = _v$4);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0
    });
    return _el$;
  })();
}
_$delegateEvents11(["click"]);

// src/solid/components/DialRoot.tsx
var _tmpl$40 = /* @__PURE__ */ _$template19(`<div class=dialkit-panel-wrapper>`);
var _tmpl$213 = /* @__PURE__ */ _$template19(`<div class=dialkit-root><div class=dialkit-panel>`);
var _tmpl$310 = /* @__PURE__ */ _$template19(`<div class=dialkit-timeline-toolkit-only>Timeline`);
var isDevDefault2 = typeof process !== "undefined" && process?.env?.NODE_ENV ? process.env.NODE_ENV !== "production" : typeof import.meta !== "undefined" && import.meta.env?.MODE ? import.meta.env.MODE !== "production" : true;
function DialRoot(props) {
  const enabled = () => (props.productionEnabled ?? isDevDefault2) !== false;
  return _$createComponent13(Show9, {
    get when() {
      return enabled();
    },
    get children() {
      return _$createComponent13(DialRootInner, props);
    }
  });
}
function DialRootInner(props) {
  const panels = fromStore(() => DialStore.getPanels("panel"), (notify) => DialStore.subscribeGlobal(notify));
  const timelineCount = fromStore(() => TimelineUiStore.hasDock() ? TimelineStore.getTimelines().length : 0, (notify) => {
    const stopTimelines = TimelineStore.subscribeGlobal(notify);
    const stopDock = TimelineUiStore.subscribe(notify);
    return () => {
      stopTimelines();
      stopDock();
    };
  });
  const [mounted, setMounted] = createSignal12(false);
  const [dragOffset, setDragOffset] = createSignal12(null);
  const [activePosition, setActivePosition] = createSignal12(props.position ?? "top-right");
  const inline = () => (props.mode ?? "popover") === "inline";
  let panelRef;
  let lastDragOffset = null;
  let stopDrag = null;
  onMount13(() => setMounted(true));
  onCleanup18(() => stopDrag?.(false));
  const fallbackOpen = () => inline() || (props.defaultOpen ?? true);
  const [shellOpen, setShellOpen] = createSignal12(fallbackOpen());
  const panelCount = createMemo4(() => panels().length);
  const panelIds = createMemo4(() => panels().map((panel) => panel.id));
  const singleId = createMemo4(() => panelCount() === 1 ? panels()[0].id : void 0);
  const [singleOpenChanges, bumpSingleOpen] = createSignal12(0);
  createComputed(() => {
    const id = singleId();
    if (id && !isServer6) onCleanup18(DialStore.subscribe(id, () => bumpSingleOpen((count) => count + 1)));
  });
  const rootOpen = createMemo4(() => {
    singleOpenChanges();
    const id = singleId();
    return id ? DialStore.getPanelOpen(id) ?? fallbackOpen() : shellOpen();
  });
  const visible = createMemo4(() => mounted() && (panelCount() > 0 || timelineCount() > 0));
  let layout = null;
  let reportedOpen = null;
  const carryOpenState = (previous, count) => {
    if (count !== 1) {
      setShellOpen(previous.open);
      return true;
    }
    const id = panels()[0].id;
    if (previous.count > 1) {
      DialStore.setPanelOpen(id, previous.open);
      return true;
    }
    if (DialStore.getPanelOpen(id) === void 0) {
      DialStore.initPanelOpen(id, previous.open);
      return true;
    }
    return false;
  };
  createEffect18(() => {
    if (!visible()) return;
    const count = panelCount();
    const open = rootOpen();
    untrack5(() => {
      const previous = layout;
      layout = {
        count,
        open
      };
      if (previous && previous.count !== count && previous.open !== open && carryOpenState(previous, count)) {
        layout = {
          count,
          open: previous.open
        };
        return;
      }
      if (reportedOpen !== null && reportedOpen !== open) props.onOpenChange?.(open);
      reportedOpen = open;
    });
  });
  createEffect18(on7(rootOpen, (open) => {
    if (inline()) return;
    const offset = dragOffset();
    if (open) {
      const position = props.position ?? "top-right";
      lastDragOffset = offset ?? lastDragOffset;
      setActivePosition(offset ? getPanelCorner(position, offset) : position);
      setDragOffset(null);
    } else if (offset) {
      lastDragOffset = offset;
    } else if (lastDragOffset) {
      setDragOffset(lastDragOffset);
    }
  }, {
    defer: true
  }));
  createEffect18(on7(() => props.position, (position) => {
    if (!dragOffset() && !lastDragOffset) setActivePosition(position ?? "top-right");
  }, {
    defer: true
  }));
  createEffect18(() => {
    if (inline()) return;
    const onResize = () => {
      setDragOffset((offset) => offset && clampPanelOffset(offset, panelRef?.getBoundingClientRect().width));
      if (lastDragOffset) lastDragOffset = clampPanelOffset(lastDragOffset);
    };
    window.addEventListener("resize", onResize);
    onCleanup18(() => window.removeEventListener("resize", onResize));
  });
  onMount13(() => {
    onCleanup18(DialStore.subscribePanelOpen((id, open) => {
      const list = untrack5(panels);
      if (open && list.length > 1 && list.some((panel) => panel.id === id)) setShellOpen(true);
    }));
  });
  const handlePointerDown = (event) => {
    if (inline()) return;
    const panel = panelRef ?? null;
    const handle = getPanelDragHandle(event.target, panel);
    if (!panel || !handle || stopDrag) return;
    const start = getPanelDragStart(event.clientX, event.clientY, panel);
    const startOffset = dragOffset();
    let moved = false;
    stopDrag = startPointerGesture(event, handle, {
      move(next) {
        if (!moved && !hasPanelDragMoved(start, next.clientX, next.clientY)) return;
        moved = true;
        setDragOffset(getPanelDragOffset(start, next.clientX, next.clientY));
      },
      end(cancelled) {
        stopDrag = null;
        if (!moved) return;
        if (cancelled) setDragOffset(startOffset);
        else blockPanelDragClick(handle);
      }
    });
  };
  const dragStyle = () => {
    const offset = dragOffset();
    return offset ? {
      top: `${offset.y}px`,
      left: `${offset.x}px`,
      right: "auto",
      bottom: "auto"
    } : void 0;
  };
  const panelById = (id) => panels().find((panel) => panel.id === id);
  const timelineToggle = () => _$createComponent13(Show9, {
    get when() {
      return timelineCount() > 0;
    },
    get children() {
      return _$createComponent13(TimelineToggleButton, {});
    }
  });
  const content = () => _$createComponent13(ShortcutListener, {
    get children() {
      var _el$ = _tmpl$213(), _el$2 = _el$.firstChild;
      _el$2.$$pointerdown = handlePointerDown;
      var _ref$ = panelRef;
      typeof _ref$ === "function" ? _$use14(_ref$, _el$2) : panelRef = _el$2;
      _$insert14(_el$2, _$createComponent13(Show9, {
        get when() {
          return panelCount() > 0;
        },
        get fallback() {
          return (() => {
            var _el$4 = _tmpl$40();
            _$insert14(_el$4, _$createComponent13(RootPanel, {
              title: "DialKit",
              get open() {
                return shellOpen();
              },
              get defaultOpen() {
                return fallbackOpen();
              },
              get inline() {
                return inline();
              },
              onOpenChange: setShellOpen,
              get toolbar() {
                return timelineToggle();
              },
              get children() {
                return _tmpl$310();
              }
            }));
            return _el$4;
          })();
        },
        get children() {
          return _$createComponent13(Show9, {
            get when() {
              return panelCount() > 1;
            },
            get fallback() {
              return _$createComponent13(For6, {
                get each() {
                  return panelIds();
                },
                children: (id) => _$createComponent13(Panel, {
                  get panel() {
                    return panelById(id);
                  },
                  get defaultOpen() {
                    return fallbackOpen();
                  },
                  get inline() {
                    return inline();
                  },
                  get toolbarExtra() {
                    return timelineToggle();
                  },
                  get versions() {
                    return props.versions;
                  },
                  get theme() {
                    return props.theme;
                  }
                })
              });
            },
            get children() {
              var _el$3 = _tmpl$40();
              _$insert14(_el$3, _$createComponent13(RootPanel, {
                title: "DialKit",
                get open() {
                  return shellOpen();
                },
                get defaultOpen() {
                  return fallbackOpen();
                },
                get inline() {
                  return inline();
                },
                onOpenChange: setShellOpen,
                get toolbar() {
                  return timelineToggle();
                },
                get children() {
                  return _$createComponent13(For6, {
                    get each() {
                      return panelIds();
                    },
                    children: (id) => _$createComponent13(Panel, {
                      get panel() {
                        return panelById(id);
                      },
                      defaultOpen: true,
                      variant: "section",
                      get versions() {
                        return props.versions;
                      },
                      get theme() {
                        return props.theme;
                      }
                    })
                  });
                }
              }));
              return _el$3;
            }
          });
        }
      }));
      _$effect13((_p$) => {
        var _v$ = props.mode ?? "popover", _v$2 = props.theme ?? "system", _v$3 = inline() ? void 0 : dragOffset() ? void 0 : activePosition(), _v$4 = inline() ? void 0 : getPanelOriginX(activePosition(), dragOffset()), _v$5 = inline() ? void 0 : getPanelOriginY(activePosition(), dragOffset()), _v$6 = props.mode ?? "popover", _v$7 = panelCount() > 1 ? "true" : void 0, _v$8 = dragStyle();
        _v$ !== _p$.e && _$setAttribute12(_el$, "data-mode", _p$.e = _v$);
        _v$2 !== _p$.t && _$setAttribute12(_el$, "data-theme", _p$.t = _v$2);
        _v$3 !== _p$.a && _$setAttribute12(_el$2, "data-position", _p$.a = _v$3);
        _v$4 !== _p$.o && _$setAttribute12(_el$2, "data-origin-x", _p$.o = _v$4);
        _v$5 !== _p$.i && _$setAttribute12(_el$2, "data-origin-y", _p$.i = _v$5);
        _v$6 !== _p$.n && _$setAttribute12(_el$2, "data-mode", _p$.n = _v$6);
        _v$7 !== _p$.s && _$setAttribute12(_el$2, "data-multiple", _p$.s = _v$7);
        _p$.h = _$style2(_el$2, _v$8, _p$.h);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0,
        o: void 0,
        i: void 0,
        n: void 0,
        s: void 0,
        h: void 0
      });
      return _el$;
    }
  });
  return _$createComponent13(Show9, {
    get when() {
      return visible();
    },
    get children() {
      return _$createComponent13(Show9, {
        get when() {
          return !inline();
        },
        get fallback() {
          return content();
        },
        get children() {
          return _$createComponent13(Portal3, {
            get mount() {
              return document.body;
            },
            get children() {
              return content();
            }
          });
        }
      });
    }
  });
}
_$delegateEvents12(["pointerdown"]);

// src/solid/components/Timeline/DialTimeline.tsx
import { template as _$template20 } from "solid-js/web";
import { delegateEvents as _$delegateEvents13 } from "solid-js/web";
import { addEventListener as _$addEventListener2 } from "solid-js/web";
import { style as _$style3 } from "solid-js/web";
import { setStyleProperty as _$setStyleProperty5 } from "solid-js/web";
import { setAttribute as _$setAttribute13 } from "solid-js/web";
import { effect as _$effect14 } from "solid-js/web";
import { insert as _$insert15 } from "solid-js/web";
import { use as _$use15 } from "solid-js/web";
import { memo as _$memo10 } from "solid-js/web";
import { createComponent as _$createComponent14 } from "solid-js/web";
import { For as For7, Index, Show as Show10, batch as batch2, createEffect as createEffect19, createMemo as createMemo5, createSignal as createSignal13, onCleanup as onCleanup19, onMount as onMount14 } from "solid-js";
import { Portal as Portal4 } from "solid-js/web";
var _tmpl$41 = /* @__PURE__ */ _$template20(`<div class="dialkit-root dialkit-timeline"><div class=dialkit-timeline-resize-handle tabindex=0 role=separator aria-label="Resize timeline height"aria-orientation=horizontal title="Drag to resize timeline"></div><div class=dialkit-timeline-dock>`);
var _tmpl$214 = /* @__PURE__ */ _$template20(`<svg viewBox="0 0 24 24"fill=none aria-hidden=true>`);
var _tmpl$311 = /* @__PURE__ */ _$template20(`<button class=dialkit-toolbar-add><span style=position:relative;width:16px;height:16px>`);
var _tmpl$44 = /* @__PURE__ */ _$template20(`<svg viewBox="0 0 24 24"fill=none aria-hidden=true><path fill=currentColor>`);
var _tmpl$52 = /* @__PURE__ */ _$template20(`<svg><path fill=currentColor></svg>`, false, true, false);
var _tmpl$62 = /* @__PURE__ */ _$template20(`<button class=dialkit-toolbar-add title=Replay aria-label=Replay><svg viewBox="0 0 24 24"fill=none aria-hidden=true>`);
var _tmpl$72 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-overview title="Drag to scrub the full timeline"><div class=dialkit-timeline-overview-viewport></div><div class=dialkit-timeline-overview-progress></div><div class=dialkit-timeline-overview-playhead>`);
var _tmpl$82 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-playhead-control tabindex=0 role=slider aria-label="Timeline current time"aria-valuemin=0 title="Drag to scrub the timeline"><div class=dialkit-timeline-playhead-stem></div><div class=dialkit-timeline-playhead-anchor><div class=dialkit-timeline-playhead-flag>`);
var _tmpl$92 = /* @__PURE__ */ _$template20(`<div class="dialkit-timeline-row dialkit-timeline-group-row"><div class=dialkit-timeline-label><button class=dialkit-timeline-group-toggle></button><span></span></div><div class=dialkit-timeline-lane>`);
var _tmpl$02 = /* @__PURE__ */ _$template20(`<button class=dialkit-timeline-group-toggle>`);
var _tmpl$1 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-row><div class=dialkit-timeline-label></div><div class=dialkit-timeline-lane>`);
var _tmpl$102 = /* @__PURE__ */ _$template20(`<div class="dialkit-timeline-row dialkit-timeline-track-row"><div class=dialkit-timeline-label></div><div class=dialkit-timeline-lane>`);
var _tmpl$112 = /* @__PURE__ */ _$template20(`<svg viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round aria-hidden=true style=color:inherit><path>`);
var _tmpl$122 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-scroll-row><div class=dialkit-timeline-label></div><div class=dialkit-timeline-horizontal-scroll aria-label="Timeline horizontal scroll"><div>`);
var _tmpl$132 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-body><div class=dialkit-timeline-grid><div class="dialkit-timeline-row dialkit-timeline-ruler-row"><div class=dialkit-timeline-label></div><div class=dialkit-timeline-ruler title="Drag to seek \xB7 Option-drag or Cmd-scroll to zoom \xB7 Shift-drag to reset zoom">`);
var _tmpl$142 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-section><div class=dialkit-timeline-header><div class=dialkit-timeline-identity><span class=dialkit-timeline-title></span></div><div class=dialkit-timeline-actions><button class="dialkit-toolbar-add dialkit-toolbar-primary"title="Copy parameters"><span style=position:relative;width:16px;height:16px></span></button><button class=dialkit-timeline-chevron>`);
var _tmpl$152 = /* @__PURE__ */ _$template20(`<svg viewBox="0 0 24 24"fill=none aria-hidden=true style=color:inherit><path stroke=currentColor stroke-width=2 stroke-linejoin=round></path><path stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round>`);
var _tmpl$162 = /* @__PURE__ */ _$template20(`<div class="dialkit-timeline-tick dialkit-timeline-tick-fine">`);
var _tmpl$172 = /* @__PURE__ */ _$template20(`<div class="dialkit-timeline-tick dialkit-timeline-tick-medium">`);
var _tmpl$182 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-tick><span class=dialkit-timeline-tick-label>`);
var _tmpl$192 = /* @__PURE__ */ _$template20(`<svg viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2.5 stroke-linecap=round stroke-linejoin=round><path>`);
var _tmpl$202 = /* @__PURE__ */ _$template20(`<div class=dialkit-root><div class=dialkit-timeline-popover role=dialog><div class=dialkit-timeline-popover-header><span class=dialkit-timeline-popover-title></span><button class=dialkit-timeline-popover-close title="Close editor"aria-label="Close editor"><svg viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round><path d="M6 6L18 18M18 6L6 18"></path></svg></button></div><div class=dialkit-timeline-popover-body>`);
var _tmpl$215 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-clip-handle data-edge=start>`);
var _tmpl$222 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-clip tabindex=0 role=button>`);
var _tmpl$232 = /* @__PURE__ */ _$template20(`<span class=dialkit-timeline-loop-infinity aria-hidden=true title="Repeats indefinitely">\u221E`);
var _tmpl$242 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-clip-ghost aria-hidden=true>`);
var _tmpl$252 = /* @__PURE__ */ _$template20(`<span class=dialkit-timeline-clip-ghost-segment>`);
var _tmpl$262 = /* @__PURE__ */ _$template20(`<span class=dialkit-timeline-clip-duration>`);
var _tmpl$272 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-clip-handle data-edge=end>`);
var _tmpl$282 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-clip-segment>`);
var _tmpl$292 = /* @__PURE__ */ _$template20(`<div class=dialkit-timeline-clip-handle>`);
var DRAG_THRESHOLD_PX = 3;
var MAJOR_TICK_TARGET_PX = 140;
var MILLISECOND_STEP = 1e-3;
var SECOND_TICK_STEPS = [1e-3, 2e-3, 5e-3, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
var MIN_TIMELINE_MAX_ZOOM = 8;
var PLAYHEAD_FLAG_WIDTH = 52;
var PLAYHEAD_FLAG_EDGE_OVERHANG = 1;
var POPOVER_WIDTH = 280;
var ZOOM_DRAG_DISTANCE = 180;
var DEFAULT_DOCK_MAX_HEIGHT = 400;
function createScrubGesture(id) {
  let stop = null;
  onCleanup19(() => stop?.(false));
  return (event, handle, seek) => {
    if (stop) return false;
    stop = startScrubGesture(id(), event, handle, seek, () => {
      stop = null;
    });
    return stop !== null;
  };
}
function DialTimeline(props) {
  const enabled = () => (props.productionEnabled ?? isDevDefault) !== false;
  return _$createComponent14(Show10, {
    get when() {
      return enabled();
    },
    get children() {
      return _$createComponent14(DialTimelineDock, props);
    }
  });
}
function DialTimelineDock(props) {
  const timelines = fromStore(() => TimelineStore.getTimelines(), (notify) => TimelineStore.subscribeGlobal(notify));
  const visible = fromStore(() => TimelineUiStore.getVisible(), (notify) => TimelineUiStore.subscribe(notify));
  const [mounted, setMounted] = createSignal13(false);
  const [dockMaxHeight, setDockMaxHeight] = createSignal13(DEFAULT_DOCK_MAX_HEIGHT);
  const controllerId = /* @__PURE__ */ Symbol("dialkit-timeline-visibility");
  let dockRef;
  let stopResize = null;
  onMount14(() => {
    setMounted(true);
    const unregister = TimelineUiStore.registerController(controllerId, {
      visible: props.visible,
      defaultVisible: props.defaultVisible ?? true,
      onVisibilityChange: props.onVisibilityChange
    });
    onCleanup19(unregister);
  });
  createEffect19(() => {
    TimelineUiStore.updateController(controllerId, {
      visible: props.visible,
      defaultVisible: props.defaultVisible ?? true,
      onVisibilityChange: props.onVisibilityChange
    });
  });
  onCleanup19(() => stopResize?.(false));
  const handleResizePointerDown = (event) => {
    if (!dockRef || stopResize) return;
    event.preventDefault();
    event.stopPropagation();
    const pointerY = event.clientY;
    const startHeight = dockRef.getBoundingClientRect().height;
    stopResize = startPointerGesture(event, event.currentTarget, {
      move(next) {
        setDockMaxHeight(clampDockHeight(startHeight + pointerY - next.clientY));
      },
      end() {
        stopResize = null;
      }
    });
  };
  return _$createComponent14(Show10, {
    get when() {
      return _$memo10(() => !!mounted())() && timelines().length > 0;
    },
    get children() {
      return _$createComponent14(Portal4, {
        get mount() {
          return document.body;
        },
        get children() {
          var _el$ = _tmpl$41(), _el$2 = _el$.firstChild, _el$3 = _el$2.nextSibling;
          _el$2.$$keydown = (event) => resizeDockFromKey(dockRef, event, (height) => setDockMaxHeight(height));
          _el$2.$$pointerdown = handleResizePointerDown;
          var _ref$ = dockRef;
          typeof _ref$ === "function" ? _$use15(_ref$, _el$3) : dockRef = _el$3;
          _$insert15(_el$3, _$createComponent14(For7, {
            get each() {
              return timelines().map((timeline) => timeline.id);
            },
            children: (id) => _$createComponent14(TimelineSection, {
              get meta() {
                return timelines().find((timeline) => timeline.id === id);
              },
              get defaultOpen() {
                return props.defaultOpen ?? true;
              },
              get theme() {
                return props.theme ?? "system";
              },
              get dockVisible() {
                return visible();
              }
            })
          }));
          _$effect14((_p$) => {
            var _v$ = props.theme ?? "system", _v$2 = !visible(), _v$3 = `min(${dockMaxHeight()}px, calc(100vh - 24px))`;
            _v$ !== _p$.e && _$setAttribute13(_el$, "data-theme", _p$.e = _v$);
            _v$2 !== _p$.t && (_el$.hidden = _p$.t = _v$2);
            _v$3 !== _p$.a && _$setStyleProperty5(_el$3, "max-height", _p$.a = _v$3);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0
          });
          return _el$;
        }
      });
    }
  });
}
function PlayPauseButton(props) {
  const playing = fromStore(() => TimelineStore.getTransport(props.id).playing, (notify) => TimelineStore.subscribe(props.id, notify));
  const label = () => playing() ? "Pause" : "Play";
  return (() => {
    var _el$4 = _tmpl$311(), _el$5 = _el$4.firstChild;
    _el$4.$$click = () => playing() ? TimelineStore.pause(props.id) : TimelineStore.play(props.id);
    _$insert15(_el$5, _$createComponent14(Show10, {
      get when() {
        return playing();
      },
      get fallback() {
        return (() => {
          var _el$7 = _tmpl$44(), _el$8 = _el$7.firstChild;
          _$setAttribute13(_el$8, "d", ICON_PLAY);
          _$effect14((_$p) => _$style3(_el$7, iconStyle, _$p));
          return _el$7;
        })();
      },
      get children() {
        var _el$6 = _tmpl$214();
        _$insert15(_el$6, _$createComponent14(For7, {
          each: ICON_PAUSE,
          children: (path) => (() => {
            var _el$9 = _tmpl$52();
            _$setAttribute13(_el$9, "d", path);
            return _el$9;
          })()
        }));
        _$effect14((_$p) => _$style3(_el$6, iconStyle, _$p));
        return _el$6;
      }
    }));
    _$effect14((_p$) => {
      var _v$4 = label(), _v$5 = label();
      _v$4 !== _p$.e && _$setAttribute13(_el$4, "title", _p$.e = _v$4);
      _v$5 !== _p$.t && _$setAttribute13(_el$4, "aria-label", _p$.t = _v$5);
      return _p$;
    }, {
      e: void 0,
      t: void 0
    });
    return _el$4;
  })();
}
function ReplayButton(props) {
  return (() => {
    var _el$0 = _tmpl$62(), _el$1 = _el$0.firstChild;
    _$addEventListener2(_el$0, "click", props.onReplay, true);
    _$insert15(_el$1, _$createComponent14(For7, {
      each: ICON_REPLAY,
      children: (path) => (() => {
        var _el$10 = _tmpl$52();
        _$setAttribute13(_el$10, "d", path);
        return _el$10;
      })()
    }));
    return _el$0;
  })();
}
var iconStyle = {
  position: "absolute",
  inset: "0",
  width: "16px",
  height: "16px",
  color: "var(--dial-text-label)"
};
function TimelineOverview(props) {
  const time = fromStore(() => TimelineStore.getTransport(props.id).time, (notify) => TimelineStore.subscribe(props.id, notify));
  const startScrub = createScrubGesture(() => props.id);
  return (() => {
    var _el$11 = _tmpl$72(), _el$12 = _el$11.firstChild, _el$13 = _el$12.nextSibling, _el$14 = _el$13.nextSibling;
    _el$11.$$pointerdown = (event) => {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      startScrub(event, event.currentTarget, (clientX) => {
        if (rect.width <= 0 || props.duration <= 0) return;
        const next = clamp2((clientX - rect.left) / rect.width * props.duration, 0, props.duration);
        TimelineStore.seek(props.id, next);
        props.onNavigate(next);
      });
    };
    _$effect14((_p$) => {
      var _v$6 = (props.duration > 0 ? (props.viewEnd - props.viewStart) / props.duration * 100 : 100) < 99.999 || void 0, _v$7 = `${props.duration > 0 ? props.viewStart / props.duration * 100 : 0}%`, _v$8 = `${props.duration > 0 ? (props.viewEnd - props.viewStart) / props.duration * 100 : 100}%`, _v$9 = `${props.duration > 0 ? time() / props.duration * 100 : 0}%`, _v$0 = `${props.duration > 0 ? time() / props.duration * 100 : 0}%`;
      _v$6 !== _p$.e && _$setAttribute13(_el$12, "data-zoomed", _p$.e = _v$6);
      _v$7 !== _p$.t && _$setStyleProperty5(_el$12, "left", _p$.t = _v$7);
      _v$8 !== _p$.a && _$setStyleProperty5(_el$12, "width", _p$.a = _v$8);
      _v$9 !== _p$.o && _$setStyleProperty5(_el$13, "width", _p$.o = _v$9);
      _v$0 !== _p$.i && _$setStyleProperty5(_el$14, "left", _p$.i = _v$0);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0,
      i: void 0
    });
    return _el$11;
  })();
}
function TimelinePlayheadFlag(props) {
  const time = fromStore(() => TimelineStore.getTransport(props.id).time, (notify) => TimelineStore.subscribe(props.id, notify));
  const startScrub = createScrubGesture(() => props.id);
  const x = () => clamp2((time() - props.viewStart) * props.pxPerSecond, 0, props.laneWidth);
  const flagCenter = () => clamp2(x(), PLAYHEAD_FLAG_WIDTH / 2 - PLAYHEAD_FLAG_EDGE_OVERHANG, props.laneWidth - PLAYHEAD_FLAG_WIDTH / 2 + PLAYHEAD_FLAG_EDGE_OVERHANG);
  const flagOffset = () => flagCenter() - x();
  const edge = () => flagOffset() > 0.5 ? "start" : flagOffset() < -0.5 ? "end" : "center";
  return _$createComponent14(Show10, {
    get when() {
      return _$memo10(() => !!isTimeInView(time(), props.viewStart, props.viewEnd, props.pxPerSecond))() && props.laneWidth > 0;
    },
    get children() {
      var _el$15 = _tmpl$82(), _el$16 = _el$15.firstChild, _el$17 = _el$16.nextSibling, _el$18 = _el$17.firstChild;
      _el$15.$$keydown = (event) => batch2(() => seekFromKey(props.id, event, {
        start: props.viewStart,
        end: props.viewEnd,
        pxPerSecond: props.pxPerSecond,
        reveal: props.onNavigate
      }));
      _el$15.$$pointerdown = (event) => {
        const rect = props.ruler?.getBoundingClientRect();
        if (!rect) return;
        event.preventDefault();
        event.stopPropagation();
        const reset = event.shiftKey;
        const start = reset ? 0 : props.viewStart;
        const end = reset ? props.duration : props.viewEnd;
        const started = startScrub(event, null, (clientX) => {
          if (rect.width <= 0) return;
          TimelineStore.seek(props.id, clamp2(start + (clientX - rect.left) / rect.width * (end - start), start, end));
        });
        if (started && reset) props.onResetView();
      };
      _$insert15(_el$18, () => time().toFixed(2));
      _$effect14((_p$) => {
        var _v$1 = edge(), _v$10 = `calc(var(--dial-timeline-label-w) + ${x()}px)`, _v$11 = `${flagOffset()}px`, _v$12 = props.duration, _v$13 = time();
        _v$1 !== _p$.e && _$setAttribute13(_el$15, "data-edge", _p$.e = _v$1);
        _v$10 !== _p$.t && _$setStyleProperty5(_el$15, "left", _p$.t = _v$10);
        _v$11 !== _p$.a && _$setStyleProperty5(_el$15, "--dial-timeline-playhead-flag-offset", _p$.a = _v$11);
        _v$12 !== _p$.o && _$setAttribute13(_el$15, "aria-valuemax", _p$.o = _v$12);
        _v$13 !== _p$.i && _$setAttribute13(_el$15, "aria-valuenow", _p$.i = _v$13);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0,
        o: void 0,
        i: void 0
      });
      return _el$15;
    }
  });
}
function clampViewStart(start, duration, visibleDuration) {
  return clamp2(start, 0, Math.max(0, duration - visibleDuration));
}
function TimelineSection(props) {
  const [open, setOpen] = createSignal13(props.defaultOpen);
  const [copied, setCopied] = createSignal13(false);
  const [popover, setPopover] = createSignal13(null);
  const [collapsedGroups, setCollapsedGroups] = createSignal13(/* @__PURE__ */ new Set());
  const [expandedTracks, setExpandedTracks] = createSignal13(/* @__PURE__ */ new Set());
  const [zoom, setZoom] = createSignal13(1);
  const [viewStart, setViewStart] = createSignal13(0);
  const values = fromStore(() => DialStore.getValues(props.meta.id), (notify) => DialStore.subscribe(props.meta.id, notify));
  const presets = () => {
    values();
    return DialStore.getPresets(props.meta.id);
  };
  const activePresetId = () => {
    values();
    return DialStore.getActivePresetId(props.meta.id);
  };
  let sectionRef;
  let laneAreaRef;
  let horizontalScrollRef;
  const [laneWidth, setLaneWidth] = createSignal13(0);
  createEffect19(() => {
    if (!open() || !laneAreaRef) return;
    const measure = () => {
      if (laneAreaRef) setLaneWidth(laneAreaRef.getBoundingClientRect().width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(laneAreaRef);
    onCleanup19(() => observer.disconnect());
  });
  const visibleDuration = createMemo5(() => props.meta.duration > 0 ? props.meta.duration / zoom() : props.meta.duration);
  const safeViewStart = createMemo5(() => clampViewStart(viewStart(), props.meta.duration, visibleDuration()));
  const viewEnd = () => safeViewStart() + visibleDuration();
  const pxPerSecond = createMemo5(() => visibleDuration() > 0 && laneWidth() > 0 ? laneWidth() / visibleDuration() : 0);
  const maxZoom = () => Math.max(MIN_TIMELINE_MAX_ZOOM, laneWidth() > 0 && props.meta.duration > 0 ? MAJOR_TICK_TARGET_PX * props.meta.duration / (MILLISECOND_STEP * 10 * laneWidth()) : MIN_TIMELINE_MAX_ZOOM);
  createEffect19(() => setZoom((current2) => clamp2(current2, 1, maxZoom())));
  createEffect19(() => setViewStart((current2) => clampViewStart(current2, props.meta.duration, props.meta.duration / zoom())));
  createEffect19(() => {
    open();
    const scroller = horizontalScrollRef;
    const next = safeViewStart() * pxPerSecond();
    if (!scroller || pxPerSecond() <= 0) return;
    if (Math.abs(scroller.scrollLeft - next) > 0.5) scroller.scrollLeft = next;
  });
  createEffect19(() => {
    if (!props.dockVisible) setPopover(null);
  });
  const centerViewAt = (time) => {
    if (zoom() <= 1 || props.meta.duration <= 0) return;
    const duration = props.meta.duration / zoom();
    setViewStart(clampViewStart(time - duration / 2, props.meta.duration, duration));
  };
  const resetView = () => {
    setZoom(1);
    setViewStart(0);
  };
  const handleReplay = () => {
    setViewStart(0);
    TimelineStore.replay(props.meta.id);
  };
  const handleHorizontalScroll = (event) => {
    if (pxPerSecond() <= 0) return;
    setViewStart(clampViewStart(event.currentTarget.scrollLeft / pxPerSecond(), props.meta.duration, visibleDuration()));
  };
  const handleTimelineWheel = (event) => {
    wheelTimeline(event, {
      duration: props.meta.duration,
      maxZoom: maxZoom(),
      zoom: zoom(),
      viewStart: safeViewStart(),
      lane: laneAreaRef,
      scroller: horizontalScrollRef,
      setView(view) {
        setZoom(view.zoom);
        setViewStart(view.viewStart);
      }
    });
  };
  const startRulerScrub = createScrubGesture(() => props.meta.id);
  const startTrackScrub = createScrubGesture(() => props.meta.id);
  let stopZoom = null;
  onCleanup19(() => stopZoom?.(false));
  const handleRulerPointerDown = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const rect = handle.getBoundingClientRect();
    if (rect.width <= 0) return;
    if (!event.altKey) {
      const reset = event.shiftKey;
      const start = reset ? 0 : safeViewStart();
      const span = reset ? props.meta.duration : visibleDuration();
      const started = startRulerScrub(event, handle, (clientX) => {
        TimelineStore.seek(props.meta.id, clamp2(start + (clientX - rect.left) / rect.width * span, start, start + span));
      });
      if (started && reset) resetView();
      return;
    }
    if (stopZoom) return;
    const pointerX = event.clientX;
    const startZoom = zoom();
    const startView = safeViewStart();
    const anchorRatio = clamp2((pointerX - rect.left) / rect.width, 0, 1);
    const anchorTime = startView + anchorRatio * visibleDuration();
    let moved = false;
    stopZoom = startPointerGesture(event, handle, {
      move(next) {
        if (props.meta.duration <= 0) return;
        const dx = next.clientX - pointerX;
        if (!moved && Math.abs(dx) <= DRAG_THRESHOLD_PX) return;
        moved = true;
        const nextZoom = clamp2(startZoom * Math.exp(dx / ZOOM_DRAG_DISTANCE), 1, maxZoom());
        const nextDuration = props.meta.duration / nextZoom;
        setZoom(nextZoom);
        setViewStart(clampViewStart(anchorTime - anchorRatio * nextDuration, props.meta.duration, nextDuration));
      },
      end(cancelled) {
        stopZoom = null;
        if (cancelled && moved) {
          setZoom(startZoom);
          setViewStart(startView);
        }
      }
    });
  };
  const handleTrackPointerDown = (event) => {
    const target = event.target;
    if (target.closest(".dialkit-timeline-label, .dialkit-timeline-scroll-row, button")) return;
    if (!event.shiftKey && target.closest(".dialkit-timeline-clip")) return;
    const rect = laneAreaRef?.getBoundingClientRect();
    if (!rect) return;
    event.preventDefault();
    const reset = event.shiftKey;
    const start = reset ? 0 : safeViewStart();
    const span = reset ? props.meta.duration : visibleDuration();
    const started = startTrackScrub(event, event.currentTarget, (clientX) => {
      if (rect.width <= 0) return;
      TimelineStore.seek(props.meta.id, clamp2(start + (clientX - rect.left) / rect.width * span, start, start + span));
    });
    if (!started) return;
    if (reset) resetView();
    setPopover(null);
  };
  let copyTimeout;
  onCleanup19(() => clearTimeout(copyTimeout));
  const handleCopy = async () => {
    const normalized = normalizeTimelineValuesForCopy(DialStore.getValues(props.meta.id), props.meta.clips);
    if (!await copyText(buildCopyInstruction("createDialTimeline", props.meta.name, normalized))) return;
    setCopied(true);
    clearTimeout(copyTimeout);
    copyTimeout = setTimeout(() => setCopied(false), 1500);
  };
  const popoverClipKey = createMemo5(() => popover()?.clip.key);
  const popoverStepKey = createMemo5(() => popover()?.stepKey);
  createEffect19(() => {
    const clipKey = popoverClipKey();
    const stepKey = popoverStepKey();
    values();
    void props.meta.clips;
    collapsedGroups();
    expandedTracks();
    open();
    if (clipKey && !clipAnchorRect(sectionRef ?? null, clipKey, stepKey)) setPopover(null);
  });
  createEffect19(() => {
    const clipKey = popoverClipKey();
    const stepKey = popoverStepKey();
    pxPerSecond();
    safeViewStart();
    if (!clipKey) return;
    const follow = () => {
      const anchor = clipAnchorRect(sectionRef ?? null, clipKey, stepKey);
      if (anchor) setPopover((current2) => current2 && {
        ...current2,
        anchor
      });
    };
    follow();
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    onCleanup19(() => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    });
  });
  const closePopover = () => setPopover(null);
  const dismissPopover = () => {
    const current2 = popover();
    if (current2) returnFocusToClip(sectionRef ?? null, current2.clip.key);
    setPopover(null);
  };
  const openClipPopover = (clip, rect, stepKey) => {
    const targetPath = stepKey ? `${clip.key}.${stepKey}` : clip.key;
    if (getClipControls(props.meta.id, targetPath, stepKey ? void 0 : clipPopoverExclusions(clip)).length === 0) return;
    setPopover((previous) => previous?.clip.key === clip.key && previous.stepKey === stepKey ? null : {
      clip,
      stepKey,
      anchor: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height
      }
    });
  };
  const toggleSet = (setter, key) => {
    setter((current2) => {
      const next = new Set(current2);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleTracks = (key) => toggleSet(setExpandedTracks, key);
  const toggleGroup = (key) => toggleSet(setCollapsedGroups, key);
  const handleBarClick = (clip, rect, stepKey) => {
    if (!stepKey && clip.tracks?.length) toggleTracks(clip.key);
    else openClipPopover(clip, rect, stepKey);
  };
  const ticks = createMemo5(() => {
    const rawStep = pxPerSecond() > 0 ? MAJOR_TICK_TARGET_PX / pxPerSecond() : 1;
    const adaptive = SECOND_TICK_STEPS.find((step) => step >= rawStep) ?? SECOND_TICK_STEPS[SECOND_TICK_STEPS.length - 1];
    const majorStep = zoom() < 1.5 && props.meta.duration >= 1 ? Math.max(1, adaptive) : adaptive;
    const fineStep = majorStep / 10;
    const major = [];
    const medium = [];
    const fine = [];
    const firstMajor = Math.ceil((safeViewStart() - 1e-6) / majorStep) * majorStep;
    for (let time = firstMajor; time <= viewEnd() + 1e-6; time += majorStep) {
      major.push(Number(time.toFixed(4)));
    }
    const firstFine = Math.ceil((safeViewStart() - 1e-6) / fineStep);
    const lastFine = Math.floor((viewEnd() + 1e-6) / fineStep);
    for (let index = firstFine; index <= lastFine; index++) {
      if (index % 10 === 0) continue;
      const tick = Number((index * fineStep).toFixed(6));
      if (index % 5 === 0) medium.push(tick);
      else fine.push(tick);
    }
    return {
      major,
      medium,
      fine,
      majorStep
    };
  });
  const rows = createMemo5(() => {
    const result = [];
    let lastGroup;
    for (const clip of props.meta.clips) {
      if (clip.group !== lastGroup) {
        lastGroup = clip.group;
        if (clip.group) result.push({
          kind: "group",
          key: `group:${clip.group}`,
          group: clip.group
        });
      }
      if (clip.group && collapsedGroups().has(clip.group)) continue;
      result.push({
        kind: "clip",
        key: `clip:${clip.key}`,
        clip
      });
      if (!clip.tracks?.length || !expandedTracks().has(clip.key)) continue;
      for (const track of clip.tracks) {
        result.push({
          kind: "track",
          key: `track:${clip.key}.${track.prop}`,
          clip,
          track
        });
      }
    }
    return result;
  });
  const rowKeys = createMemo5(() => rows().map((row) => row.key));
  const rowByKey = (key) => rows().find((row) => row.key === key);
  const clipStats = createMemo5(() => new Map(props.meta.clips.map((clip) => [clip.key, computeClipStaticFromValues(values(), clip, props.meta.duration)])));
  const renderGroupRow = (group) => {
    const collapsed = () => collapsedGroups().has(group);
    return (() => {
      var _el$19 = _tmpl$92(), _el$20 = _el$19.firstChild, _el$21 = _el$20.firstChild, _el$22 = _el$21.nextSibling;
      _el$21.$$click = () => toggleGroup(group);
      _$insert15(_el$21, _$createComponent14(ChevronIcon, {}));
      _$insert15(_el$22, () => formatLabel(group));
      _$effect14((_p$) => {
        var _v$14 = !collapsed(), _v$15 = collapsed() ? "Expand layer" : "Collapse layer";
        _v$14 !== _p$.e && _$setAttribute13(_el$21, "data-open", _p$.e = _v$14);
        _v$15 !== _p$.t && _$setAttribute13(_el$21, "title", _p$.t = _v$15);
        return _p$;
      }, {
        e: void 0,
        t: void 0
      });
      return _el$19;
    })();
  };
  const renderClipRow = (clip) => {
    const stat = () => clipStats().get(clip().key);
    const isProps = () => Boolean(clip().tracks?.length);
    const tracksOpen = () => isProps() && expandedTracks().has(clip().key);
    const selected = () => popoverClipKey() === clip().key;
    const steps = () => clip().stepKeys?.length ? stat().tracks[0]?.steps : void 0;
    const fixedDuration = () => isProps() || stat().isPhysics;
    const selectedStepKey = () => selected() ? popoverStepKey() : void 0;
    return (() => {
      var _el$23 = _tmpl$1(), _el$24 = _el$23.firstChild, _el$26 = _el$24.nextSibling;
      _$insert15(_el$24, _$createComponent14(Show10, {
        get when() {
          return isProps();
        },
        get children() {
          var _el$25 = _tmpl$02();
          _el$25.$$click = (event) => {
            event.stopPropagation();
            toggleTracks(clip().key);
          };
          _$insert15(_el$25, _$createComponent14(ChevronIcon, {}));
          _$effect14((_p$) => {
            var _v$16 = tracksOpen(), _v$17 = tracksOpen() ? "Collapse properties" : "Expand properties";
            _v$16 !== _p$.e && _$setAttribute13(_el$25, "data-open", _p$.e = _v$16);
            _v$17 !== _p$.t && _$setAttribute13(_el$25, "title", _p$.t = _v$17);
            return _p$;
          }, {
            e: void 0,
            t: void 0
          });
          return _el$25;
        }
      }), null);
      _$insert15(_el$24, () => clip().label, null);
      _$insert15(_el$26, _$createComponent14(TimelineClip, {
        get timelineId() {
          return props.meta.id;
        },
        get clip() {
          return clip();
        },
        get at() {
          return stat().at;
        },
        get duration() {
          return stat().duration;
        },
        get loop() {
          return stat().loop;
        },
        get steps() {
          return steps();
        },
        get fixedDuration() {
          return fixedDuration();
        },
        get composite() {
          return isProps();
        },
        get pxPerSecond() {
          return pxPerSecond();
        },
        get viewStart() {
          return safeViewStart();
        },
        get timelineDuration() {
          return props.meta.duration;
        },
        get selected() {
          return selected();
        },
        get selectedStepKey() {
          return selectedStepKey();
        },
        onClick: handleBarClick,
        onDrag: closePopover
      }));
      _$effect14(() => _$setAttribute13(_el$23, "data-grouped", clip().group ? "" : void 0));
      return _el$23;
    })();
  };
  const renderTrackRow = (clip, trackRef) => {
    const stat = () => clipStats().get(clip().key);
    const track = () => stat().tracks.find((candidate) => candidate.prop === trackRef().prop);
    const trackMeta = createMemo5(() => ({
      key: `${clip().key}.${trackRef().prop}`,
      label: `${clip().label} \xB7 ${formatLabel(trackRef().prop)}`,
      color: clip().color,
      loop: clip().loop,
      group: clip().group,
      stepKeys: trackRef().stepKeys
    }));
    const selected = () => popoverClipKey() === trackMeta().key;
    const selectedStepKey = () => selected() ? popoverStepKey() : void 0;
    return _$createComponent14(Show10, {
      get when() {
        return track();
      },
      children: (current2) => {
        const steps = () => trackRef().stepKeys?.length ? current2().steps : void 0;
        const fixedDuration = () => !trackRef().stepKeys?.length && current2().steps[0]?.isPhysics === true;
        return (() => {
          var _el$27 = _tmpl$102(), _el$28 = _el$27.firstChild, _el$29 = _el$28.nextSibling;
          _$insert15(_el$28, () => formatLabel(trackRef().prop));
          _$insert15(_el$29, _$createComponent14(TimelineClip, {
            get timelineId() {
              return props.meta.id;
            },
            get clip() {
              return trackMeta();
            },
            get at() {
              return stat().at + current2().delay;
            },
            get duration() {
              return current2().duration;
            },
            get loop() {
              return stat().loop;
            },
            get steps() {
              return steps();
            },
            get fixedDuration() {
              return fixedDuration();
            },
            get baseAt() {
              return stat().at;
            },
            delayMode: true,
            get pxPerSecond() {
              return pxPerSecond();
            },
            get viewStart() {
              return safeViewStart();
            },
            get timelineDuration() {
              return props.meta.duration;
            },
            get selected() {
              return selected();
            },
            get selectedStepKey() {
              return selectedStepKey();
            },
            onClick: openClipPopover,
            onDrag: closePopover
          }));
          _$effect14(() => _$setAttribute13(_el$27, "data-grouped", clip().group ? "" : void 0));
          return _el$27;
        })();
      }
    });
  };
  const renderRow = (key) => {
    const row = rowByKey(key);
    if (row.kind === "group") return renderGroupRow(row.group);
    const clip = () => rowByKey(key).clip;
    if (row.kind === "clip") return renderClipRow(clip);
    return renderTrackRow(clip, () => rowByKey(key).track);
  };
  return (() => {
    var _el$30 = _tmpl$142(), _el$31 = _el$30.firstChild, _el$32 = _el$31.firstChild, _el$33 = _el$32.firstChild, _el$34 = _el$32.nextSibling, _el$35 = _el$34.firstChild, _el$36 = _el$35.firstChild, _el$39 = _el$35.nextSibling;
    var _ref$2 = sectionRef;
    typeof _ref$2 === "function" ? _$use15(_ref$2, _el$30) : sectionRef = _el$30;
    _$insert15(_el$33, () => props.meta.name);
    _$insert15(_el$31, _$createComponent14(Show10, {
      get when() {
        return !open();
      },
      get children() {
        return _$createComponent14(TimelineOverview, {
          get id() {
            return props.meta.id;
          },
          get duration() {
            return props.meta.duration;
          },
          get viewStart() {
            return safeViewStart();
          },
          get viewEnd() {
            return viewEnd();
          },
          onNavigate: centerViewAt
        });
      }
    }), _el$34);
    _$insert15(_el$34, _$createComponent14(PlayPauseButton, {
      get id() {
        return props.meta.id;
      }
    }), _el$35);
    _$insert15(_el$34, _$createComponent14(ReplayButton, {
      onReplay: handleReplay
    }), _el$35);
    _$insert15(_el$34, _$createComponent14(PresetManager, {
      get panelId() {
        return props.meta.id;
      },
      get presets() {
        return presets();
      },
      get activePresetId() {
        return activePresetId();
      }
    }), _el$35);
    _el$35.$$click = handleCopy;
    _$insert15(_el$36, _$createComponent14(Show10, {
      get when() {
        return copied();
      },
      get fallback() {
        return (() => {
          var _el$49 = _tmpl$152(), _el$50 = _el$49.firstChild, _el$51 = _el$50.nextSibling;
          _$effect14((_p$) => {
            var _v$23 = {
              ...iconStyle
            }, _v$24 = ICON_CLIPBOARD_PLAIN.board, _v$25 = ICON_CLIPBOARD_PLAIN.body;
            _p$.e = _$style3(_el$49, _v$23, _p$.e);
            _v$24 !== _p$.t && _$setAttribute13(_el$50, "d", _p$.t = _v$24);
            _v$25 !== _p$.a && _$setAttribute13(_el$51, "d", _p$.a = _v$25);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0
          });
          return _el$49;
        })();
      },
      get children() {
        var _el$37 = _tmpl$112(), _el$38 = _el$37.firstChild;
        _$setAttribute13(_el$38, "d", ICON_CHECK);
        _$effect14((_$p) => _$style3(_el$37, {
          ...iconStyle
        }, _$p));
        return _el$37;
      }
    }));
    _el$39.$$click = () => setOpen((current2) => !current2);
    _$insert15(_el$39, _$createComponent14(ChevronIcon, {}));
    _$insert15(_el$30, _$createComponent14(Show10, {
      get when() {
        return open();
      },
      get children() {
        var _el$40 = _tmpl$132(), _el$41 = _el$40.firstChild, _el$42 = _el$41.firstChild, _el$43 = _el$42.firstChild, _el$44 = _el$43.nextSibling;
        _el$40.$$pointerdown = handleTrackPointerDown;
        _el$40.addEventListener("wheel", handleTimelineWheel);
        _el$44.$$pointerdown = handleRulerPointerDown;
        var _ref$3 = laneAreaRef;
        typeof _ref$3 === "function" ? _$use15(_ref$3, _el$44) : laneAreaRef = _el$44;
        _$insert15(_el$44, _$createComponent14(For7, {
          get each() {
            return ticks().fine;
          },
          children: (time) => (() => {
            var _el$52 = _tmpl$162();
            _$effect14((_$p) => _$setStyleProperty5(_el$52, "left", `${(time - safeViewStart()) * pxPerSecond()}px`));
            return _el$52;
          })()
        }), null);
        _$insert15(_el$44, _$createComponent14(For7, {
          get each() {
            return ticks().medium;
          },
          children: (time) => (() => {
            var _el$53 = _tmpl$172();
            _$effect14((_$p) => _$setStyleProperty5(_el$53, "left", `${(time - safeViewStart()) * pxPerSecond()}px`));
            return _el$53;
          })()
        }), null);
        _$insert15(_el$44, _$createComponent14(For7, {
          get each() {
            return ticks().major;
          },
          children: (time) => (() => {
            var _el$54 = _tmpl$182(), _el$55 = _el$54.firstChild;
            _$insert15(_el$55, () => formatRulerSeconds(time, ticks().majorStep));
            _$effect14((_$p) => _$setStyleProperty5(_el$54, "left", `${(time - safeViewStart()) * pxPerSecond()}px`));
            return _el$54;
          })()
        }), null);
        _$insert15(_el$41, _$createComponent14(For7, {
          get each() {
            return rowKeys();
          },
          children: renderRow
        }), null);
        _$insert15(_el$41, _$createComponent14(Show10, {
          get when() {
            return pxPerSecond() > 0;
          },
          get children() {
            return _$createComponent14(TimelinePlayheadFlag, {
              get id() {
                return props.meta.id;
              },
              get duration() {
                return props.meta.duration;
              },
              get pxPerSecond() {
                return pxPerSecond();
              },
              get viewStart() {
                return safeViewStart();
              },
              get viewEnd() {
                return viewEnd();
              },
              get laneWidth() {
                return laneWidth();
              },
              ruler: laneAreaRef,
              onResetView: resetView,
              onNavigate: centerViewAt
            });
          }
        }), null);
        _$insert15(_el$40, _$createComponent14(Show10, {
          get when() {
            return zoom() > 1;
          },
          get children() {
            var _el$45 = _tmpl$122(), _el$46 = _el$45.firstChild, _el$47 = _el$46.nextSibling, _el$48 = _el$47.firstChild;
            _el$47.addEventListener("scroll", handleHorizontalScroll);
            var _ref$4 = horizontalScrollRef;
            typeof _ref$4 === "function" ? _$use15(_ref$4, _el$47) : horizontalScrollRef = _el$47;
            _$effect14((_$p) => _$setStyleProperty5(_el$48, "width", `${laneWidth() * zoom()}px`));
            return _el$45;
          }
        }), null);
        return _el$40;
      }
    }), null);
    _$insert15(_el$30, _$createComponent14(Show10, {
      get when() {
        return popover();
      },
      children: (current2) => _$createComponent14(ClipPopover, {
        get panelId() {
          return props.meta.id;
        },
        get popover() {
          return current2();
        },
        get values() {
          return values();
        },
        get theme() {
          return props.theme;
        },
        onClose: closePopover,
        onDismiss: dismissPopover
      })
    }), null);
    _$effect14((_p$) => {
      var _v$18 = open() || void 0, _v$19 = copied() ? "Copied parameters" : "Copy parameters", _v$20 = open(), _v$21 = open(), _v$22 = open() ? "Collapse timeline" : "Expand timeline";
      _v$18 !== _p$.e && _$setAttribute13(_el$31, "data-open", _p$.e = _v$18);
      _v$19 !== _p$.t && _$setAttribute13(_el$35, "aria-label", _p$.t = _v$19);
      _v$20 !== _p$.a && _$setAttribute13(_el$39, "data-open", _p$.a = _v$20);
      _v$21 !== _p$.o && _$setAttribute13(_el$39, "aria-expanded", _p$.o = _v$21);
      _v$22 !== _p$.i && _$setAttribute13(_el$39, "title", _p$.i = _v$22);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0,
      i: void 0
    });
    return _el$30;
  })();
}
function ChevronIcon() {
  return (() => {
    var _el$56 = _tmpl$192(), _el$57 = _el$56.firstChild;
    _$setAttribute13(_el$57, "d", ICON_CHEVRON);
    return _el$56;
  })();
}
function ClipPopover(props) {
  const [element5, setElement] = createSignal13();
  const [naturalHeight, setNaturalHeight] = createSignal13(0);
  const [viewport, setViewport] = createSignal13(readViewport());
  const target = createMemo5(() => `${props.popover.clip.key}/${props.popover.stepKey ?? ""}`);
  const measured = createMemo5(() => naturalHeight() > 0);
  let closeButton;
  createEffect19(() => {
    target();
    if (measured()) closeButton?.focus({
      preventScroll: true
    });
  });
  createEffect19(() => {
    target();
    const current2 = element5();
    if (!current2) return;
    const measure = () => setNaturalHeight(current2.scrollHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(current2.querySelector(".dialkit-timeline-popover-body") ?? current2);
    onCleanup19(() => observer.disconnect());
  });
  onMount14(() => {
    const updateViewport = () => setViewport(readViewport());
    const outside = (event) => {
      const pressed = event.target;
      if (element5()?.contains(pressed) || isFloatingControlTarget(pressed)) return;
      if (pressed.closest?.(".dialkit-timeline-clip") || pressed.closest?.(".dialkit-timeline-label")) return;
      props.onClose();
    };
    const keydown = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) props.onDismiss();
    };
    window.addEventListener("resize", updateViewport);
    window.visualViewport?.addEventListener("resize", updateViewport);
    window.visualViewport?.addEventListener("scroll", updateViewport);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", keydown);
    onCleanup19(() => {
      window.removeEventListener("resize", updateViewport);
      window.visualViewport?.removeEventListener("resize", updateViewport);
      window.visualViewport?.removeEventListener("scroll", updateViewport);
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", keydown);
    });
  });
  const presentation = createMemo5(() => {
    const {
      clip,
      stepKey
    } = props.popover;
    let controls;
    let title;
    if (stepKey) {
      controls = getClipControls(props.panelId, `${clip.key}.${stepKey}`);
      if (stepKey === clip.stepKeys?.[0]) {
        const from2 = getControlAt(props.panelId, `${clip.key}.from`);
        if (from2) {
          const target2 = `${clip.key}.${stepKey}.to`;
          const index = controls.findIndex((control) => control.path === target2);
          controls = index >= 0 ? [...controls.slice(0, index), from2, ...controls.slice(index)] : [...controls, from2];
        }
      }
      title = `${clip.label} \xB7 ${formatStepLabel(stepKey)}`;
    } else {
      controls = getClipControls(props.panelId, clip.key, clipPopoverExclusions(clip));
      title = clip.label;
    }
    const targetPath = stepKey ? `${clip.key}.${stepKey}` : clip.key;
    const durationMeta = getControlAt(props.panelId, `${targetPath}.duration`);
    const durationValue = durationMeta ? props.values[durationMeta.path] : void 0;
    const transitionDuration = durationMeta?.type === "slider" && typeof durationValue === "number" ? {
      value: durationValue,
      onChange: (next) => DialStore.updateValue(props.panelId, durationMeta.path, next),
      min: Math.max(TIMELINE_MIN_CLIP_DURATION, durationMeta.min ?? 0),
      max: durationMeta.max,
      step: durationMeta.step
    } : void 0;
    return {
      controls,
      title,
      transitionDuration,
      displayValues: timelinePopoverDisplayValues(props.values, clip.key, clip.stepKeys, stepKey)
    };
  });
  const position = createMemo5(() => {
    const current2 = viewport();
    const right = current2.offsetLeft + current2.width;
    const bottom = current2.offsetTop + current2.height;
    const width = Math.min(POPOVER_WIDTH, Math.max(220, current2.width - 24));
    const left = clamp2(props.popover.anchor.left + props.popover.anchor.width / 2 - width / 2, current2.offsetLeft + 12, Math.max(current2.offsetLeft + 12, right - width - 12));
    const above = Math.max(0, props.popover.anchor.top - current2.offsetTop - 22);
    const below = Math.max(0, bottom - props.popover.anchor.bottom - 22);
    const placeAbove = naturalHeight() === 0 ? above >= below : naturalHeight() <= above || naturalHeight() > below && above >= below;
    const availableHeight = placeAbove ? above : below;
    const renderedHeight = Math.min(naturalHeight() || availableHeight, availableHeight);
    const rawTop = placeAbove ? props.popover.anchor.top - 10 - renderedHeight : props.popover.anchor.bottom + 10;
    return {
      width,
      left,
      top: clamp2(rawTop, current2.offsetTop + 12, Math.max(current2.offsetTop + 12, bottom - renderedHeight - 12)),
      availableHeight,
      placeAbove
    };
  });
  return _$createComponent14(Show10, {
    get when() {
      return presentation().controls.length > 0;
    },
    get children() {
      return _$createComponent14(Portal4, {
        get mount() {
          return document.body;
        },
        get children() {
          var _el$58 = _tmpl$202(), _el$59 = _el$58.firstChild, _el$60 = _el$59.firstChild, _el$61 = _el$60.firstChild, _el$62 = _el$61.nextSibling, _el$63 = _el$60.nextSibling;
          _$use15((el) => setElement(el), _el$59);
          _$insert15(_el$61, () => presentation().title);
          _$addEventListener2(_el$62, "click", props.onDismiss, true);
          var _ref$5 = closeButton;
          typeof _ref$5 === "function" ? _$use15(_ref$5, _el$62) : closeButton = _el$62;
          _$insert15(_el$63, _$createComponent14(ControlRenderer, {
            get panelId() {
              return props.panelId;
            },
            get controls() {
              return presentation().controls;
            },
            get values() {
              return presentation().displayValues;
            },
            get transitionDuration() {
              return presentation().transitionDuration;
            }
          }));
          _$effect14((_p$) => {
            var _v$26 = props.theme, _v$27 = position().placeAbove ? "above" : "below", _v$28 = `${position().left}px`, _v$29 = `${position().top}px`, _v$30 = `${position().width}px`, _v$31 = `${position().availableHeight}px`, _v$32 = naturalHeight() > 0 ? "visible" : "hidden", _v$33 = `Edit ${presentation().title}`;
            _v$26 !== _p$.e && _$setAttribute13(_el$58, "data-theme", _p$.e = _v$26);
            _v$27 !== _p$.t && _$setAttribute13(_el$59, "data-placement", _p$.t = _v$27);
            _v$28 !== _p$.a && _$setStyleProperty5(_el$59, "left", _p$.a = _v$28);
            _v$29 !== _p$.o && _$setStyleProperty5(_el$59, "top", _p$.o = _v$29);
            _v$30 !== _p$.i && _$setStyleProperty5(_el$59, "width", _p$.i = _v$30);
            _v$31 !== _p$.n && _$setStyleProperty5(_el$59, "max-height", _p$.n = _v$31);
            _v$32 !== _p$.s && _$setStyleProperty5(_el$59, "visibility", _p$.s = _v$32);
            _v$33 !== _p$.h && _$setAttribute13(_el$59, "aria-label", _p$.h = _v$33);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0,
            o: void 0,
            i: void 0,
            n: void 0,
            s: void 0,
            h: void 0
          });
          return _el$58;
        }
      });
    }
  });
}
function readViewport() {
  return {
    width: window.visualViewport?.width ?? window.innerWidth,
    height: window.visualViewport?.height ?? window.innerHeight,
    offsetLeft: window.visualViewport?.offsetLeft ?? 0,
    offsetTop: window.visualViewport?.offsetTop ?? 0
  };
}
function clipPopoverExclusions(clip) {
  return /* @__PURE__ */ new Set([...clip.stepKeys ?? [], ...clip.tracks?.map((track) => track.prop) ?? []]);
}
function getClipControls(panelId, path, exclusions) {
  const panel = DialStore.getPanel(panelId);
  const folder = panel ? findControl(panel.controls, path) : null;
  if (!folder?.children) return [];
  return folder.children.filter((control) => {
    const key = control.path.slice(path.length + 1);
    return key !== "at" && key !== "duration" && !exclusions?.has(key);
  });
}
function getControlAt(panelId, path) {
  const panel = DialStore.getPanel(panelId);
  return panel ? findControl(panel.controls, path) : null;
}
function TimelineClip(props) {
  let stop = null;
  let disposed = false;
  const [dragging, setDragging] = createSignal13(false);
  const isSteps = () => Boolean(props.steps?.length);
  onCleanup19(() => {
    disposed = true;
    stop?.(false);
  });
  const handlePointerDown = (event) => {
    if (event.shiftKey) return;
    event.stopPropagation();
    if (stop) return;
    const clip = props.clip;
    stop = startClipDrag(event, event.currentTarget, {
      timelineId: props.timelineId,
      clipKey: clip.key,
      at: props.at,
      duration: props.duration,
      steps: props.steps,
      fixedDuration: props.fixedDuration,
      baseAt: props.baseAt,
      delayMode: props.delayMode,
      getScale: () => ({
        pxPerSecond: props.pxPerSecond,
        timelineDuration: props.timelineDuration
      }),
      onDragStart: () => {
        setDragging(true);
        props.onDrag();
      },
      onClick: (stepKey, anchor) => {
        if (!disposed) props.onClick(clip, anchor.getBoundingClientRect(), stepKey);
      },
      onEnd: () => {
        stop = null;
        setDragging(false);
      }
    });
  };
  const ghostCycles = createMemo5(() => {
    const cycles = [];
    if (props.loop !== "repeat" || props.duration <= 0) return cycles;
    const first = Math.max(1, Math.floor((props.viewStart - props.at) / props.duration));
    for (let offset = 0; offset < 256; offset++) {
      const index = first + offset;
      const start = props.at + props.duration * index;
      if (start >= props.timelineDuration - 1e-6) break;
      cycles.push({
        start,
        duration: Math.min(props.duration, props.timelineDuration - start),
        index
      });
    }
    return cycles;
  });
  const boundaries = createMemo5(() => {
    let total = 0;
    return props.steps?.map((step) => total += step.duration) ?? [];
  });
  const width = () => Math.max(props.duration * props.pxPerSecond, 14);
  const resizable = () => props.duration > 0 && !props.fixedDuration && !props.composite;
  const durationText = () => `${props.fixedDuration && !props.composite ? "~" : ""}${formatSeconds(props.duration)}`;
  const looping = () => props.loop === "repeat" && props.duration > 0;
  const title = () => props.composite ? `${props.clip.label} \u2014 composite of its property tracks${looping() ? " \xB7 repeats through timeline" : ""} \xB7 click to expand` : `${props.clip.label} \u2014 ${formatSeconds(props.at)} for ${durationText()}${props.fixedDuration ? " (duration set by spring physics)" : ""}${looping() ? " \xB7 repeats through timeline" : ""}${props.delayMode ? " \xB7 drag to phase-shift" : ""}`;
  return [_$createComponent14(Index, {
    get each() {
      return ghostCycles();
    },
    children: (cycle) => (() => {
      var _el$67 = _tmpl$242();
      _$insert15(_el$67, _$createComponent14(Index, {
        get each() {
          return props.steps;
        },
        children: (step) => (() => {
          var _el$68 = _tmpl$252();
          _$effect14((_$p) => _$setStyleProperty5(_el$68, "width", `${step().duration * props.pxPerSecond}px`));
          return _el$68;
        })()
      }));
      _$effect14((_p$) => {
        var _v$44 = isSteps() || void 0, _v$45 = `${(cycle().start - props.viewStart) * props.pxPerSecond + 1}px`, _v$46 = `${Math.max(1, cycle().duration * props.pxPerSecond - 2)}px`, _v$47 = props.clip.color;
        _v$44 !== _p$.e && _$setAttribute13(_el$67, "data-steps", _p$.e = _v$44);
        _v$45 !== _p$.t && _$setStyleProperty5(_el$67, "left", _p$.t = _v$45);
        _v$46 !== _p$.a && _$setStyleProperty5(_el$67, "width", _p$.a = _v$46);
        _v$47 !== _p$.o && _$setStyleProperty5(_el$67, "background", _p$.o = _v$47);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0,
        o: void 0
      });
      return _el$67;
    })()
  }), (() => {
    var _el$64 = _tmpl$222();
    _el$64.$$keydown = (event) => pressClipFromKey(event, () => props.onClick(props.clip, event.currentTarget.getBoundingClientRect()));
    _el$64.$$pointerdown = handlePointerDown;
    _$insert15(_el$64, _$createComponent14(Show10, {
      get when() {
        return !props.composite;
      },
      get fallback() {
        return _$createComponent14(Show10, {
          get when() {
            return width() > 56;
          },
          get children() {
            var _el$69 = _tmpl$262();
            _$insert15(_el$69, durationText);
            return _el$69;
          }
        });
      },
      get children() {
        return _$createComponent14(Show10, {
          get when() {
            return isSteps();
          },
          get fallback() {
            return [_$createComponent14(Show10, {
              get when() {
                return resizable();
              },
              get children() {
                return _tmpl$215();
              }
            }), _$createComponent14(Show10, {
              get when() {
                return width() > 56;
              },
              get children() {
                var _el$71 = _tmpl$262();
                _$insert15(_el$71, durationText);
                return _el$71;
              }
            }), _$createComponent14(Show10, {
              get when() {
                return resizable();
              },
              get children() {
                return _tmpl$272();
              }
            })];
          },
          get children() {
            return [_$createComponent14(Index, {
              get each() {
                return props.steps;
              },
              children: (step) => {
                const segmentWidth = () => step().duration * props.pxPerSecond;
                return (() => {
                  var _el$73 = _tmpl$282();
                  _$insert15(_el$73, _$createComponent14(Show10, {
                    get when() {
                      return segmentWidth() > 52;
                    },
                    get children() {
                      var _el$74 = _tmpl$262();
                      _$insert15(_el$74, () => formatSeconds(step().duration));
                      return _el$74;
                    }
                  }));
                  _$effect14((_p$) => {
                    var _v$48 = step().key ?? void 0, _v$49 = props.selectedStepKey === step().key || void 0, _v$50 = `${segmentWidth()}px`;
                    _v$48 !== _p$.e && _$setAttribute13(_el$73, "data-step", _p$.e = _v$48);
                    _v$49 !== _p$.t && _$setAttribute13(_el$73, "data-selected", _p$.t = _v$49);
                    _v$50 !== _p$.a && _$setStyleProperty5(_el$73, "width", _p$.a = _v$50);
                    return _p$;
                  }, {
                    e: void 0,
                    t: void 0,
                    a: void 0
                  });
                  return _el$73;
                })();
              }
            }), _$createComponent14(Index, {
              get each() {
                return props.steps;
              },
              children: (step, index) => _$createComponent14(Show10, {
                get when() {
                  return !step().isPhysics;
                },
                get children() {
                  var _el$75 = _tmpl$292();
                  _$setAttribute13(_el$75, "data-boundary", index);
                  _$effect14((_$p) => _$setStyleProperty5(_el$75, "left", `${boundaries()[index] * props.pxPerSecond - 4}px`));
                  return _el$75;
                }
              })
            }), _$createComponent14(Show10, {
              get when() {
                return !props.steps?.[0]?.isPhysics;
              },
              get children() {
                return _tmpl$215();
              }
            })];
          }
        });
      }
    }));
    _$effect14((_p$) => {
      var _v$34 = props.clip.key, _v$35 = isSteps() || void 0, _v$36 = props.composite || void 0, _v$37 = props.selected || void 0, _v$38 = dragging() || void 0, _v$39 = `${(props.at - props.viewStart) * props.pxPerSecond}px`, _v$40 = `${width()}px`, _v$41 = props.composite ? `${props.clip.color}80` : props.clip.color, _v$42 = `Edit ${props.clip.label}`, _v$43 = title();
      _v$34 !== _p$.e && _$setAttribute13(_el$64, "data-clip-key", _p$.e = _v$34);
      _v$35 !== _p$.t && _$setAttribute13(_el$64, "data-steps", _p$.t = _v$35);
      _v$36 !== _p$.a && _$setAttribute13(_el$64, "data-composite", _p$.a = _v$36);
      _v$37 !== _p$.o && _$setAttribute13(_el$64, "data-selected", _p$.o = _v$37);
      _v$38 !== _p$.i && _$setAttribute13(_el$64, "data-dragging", _p$.i = _v$38);
      _v$39 !== _p$.n && _$setStyleProperty5(_el$64, "left", _p$.n = _v$39);
      _v$40 !== _p$.s && _$setStyleProperty5(_el$64, "width", _p$.s = _v$40);
      _v$41 !== _p$.h && _$setStyleProperty5(_el$64, "background", _p$.h = _v$41);
      _v$42 !== _p$.r && _$setAttribute13(_el$64, "aria-label", _p$.r = _v$42);
      _v$43 !== _p$.d && _$setAttribute13(_el$64, "title", _p$.d = _v$43);
      return _p$;
    }, {
      e: void 0,
      t: void 0,
      a: void 0,
      o: void 0,
      i: void 0,
      n: void 0,
      s: void 0,
      h: void 0,
      r: void 0,
      d: void 0
    });
    return _el$64;
  })(), _$createComponent14(Show10, {
    get when() {
      return looping();
    },
    get children() {
      return _tmpl$232();
    }
  })];
}
_$delegateEvents13(["pointerdown", "keydown", "click"]);

// src/solid/components/ButtonGroup.tsx
import { template as _$template21 } from "solid-js/web";
import { delegateEvents as _$delegateEvents14 } from "solid-js/web";
import { addEventListener as _$addEventListener3 } from "solid-js/web";
import { insert as _$insert16 } from "solid-js/web";
import { createComponent as _$createComponent15 } from "solid-js/web";
import { For as For8 } from "solid-js";
var _tmpl$45 = /* @__PURE__ */ _$template21(`<div class=dialkit-button-group>`);
var _tmpl$216 = /* @__PURE__ */ _$template21(`<button class=dialkit-button>`);
function ButtonGroup(props) {
  return (() => {
    var _el$ = _tmpl$45();
    _$insert16(_el$, _$createComponent15(For8, {
      get each() {
        return props.buttons;
      },
      children: (button) => (() => {
        var _el$2 = _tmpl$216();
        _$addEventListener3(_el$2, "click", button.onClick, true);
        _$insert16(_el$2, () => button.label);
        return _el$2;
      })()
    }));
    return _el$;
  })();
}
_$delegateEvents14(["click"]);

// src/solid/components/SpringControl.tsx
import { template as _$template22 } from "solid-js/web";
import { memo as _$memo11 } from "solid-js/web";
import { insert as _$insert17 } from "solid-js/web";
import { createComponent as _$createComponent16 } from "solid-js/web";
import { createEffect as createEffect20, createMemo as createMemo6 } from "solid-js";
var _tmpl$46 = /* @__PURE__ */ _$template22(`<div style=display:flex;flex-direction:column;gap:6px><div class=dialkit-labeled-control><span class=dialkit-labeled-control-label>Type`);
function SpringControl(props) {
  const mode = createMemo6(() => isPhysicsSpring(props.spring) ? "advanced" : "simple");
  const isSimpleMode = () => mode() === "simple";
  const cache = {
    simple: props.spring.visualDuration !== void 0 ? props.spring : {
      type: "spring",
      visualDuration: 0.3,
      bounce: 0.2
    },
    advanced: props.spring.stiffness !== void 0 ? props.spring : {
      type: "spring",
      stiffness: 200,
      damping: 25,
      mass: 1
    }
  };
  createEffect20(() => {
    const spring = props.spring;
    if (isPhysicsSpring(spring)) cache.advanced = spring;
    else cache.simple = spring;
  });
  const handleModeChange = (newMode) => props.onChange(cache[newMode]);
  const handleUpdate = (key, value) => {
    if (isSimpleMode()) {
      const {
        stiffness,
        damping,
        mass,
        ...rest
      } = props.spring;
      props.onChange({
        ...rest,
        [key]: value
      });
    } else {
      const {
        visualDuration,
        bounce,
        ...rest
      } = props.spring;
      props.onChange({
        ...rest,
        [key]: value
      });
    }
  };
  return _$createComponent16(Folder, {
    get title() {
      return props.label;
    },
    defaultOpen: true,
    get children() {
      var _el$ = _tmpl$46(), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild;
      _$insert17(_el$, _$createComponent16(SpringVisualization, {
        get spring() {
          return props.spring;
        },
        get isSimpleMode() {
          return isSimpleMode();
        }
      }), _el$2);
      _$insert17(_el$2, _$createComponent16(SegmentedControl, {
        options: [{
          value: "simple",
          label: "Time"
        }, {
          value: "advanced",
          label: "Physics"
        }],
        get value() {
          return mode();
        },
        onChange: handleModeChange
      }), null);
      _$insert17(_el$, (() => {
        var _c$ = _$memo11(() => !!isSimpleMode());
        return () => _c$() ? [_$createComponent16(Slider, {
          label: "Duration",
          get value() {
            return props.spring.visualDuration ?? SPRING_DEFAULTS.visualDuration;
          },
          onChange: (v) => handleUpdate("visualDuration", v),
          min: 0.1,
          max: 1,
          step: 0.05,
          unit: "s"
        }), _$createComponent16(Slider, {
          label: "Bounce",
          get value() {
            return props.spring.bounce ?? SPRING_DEFAULTS.bounce;
          },
          onChange: (v) => handleUpdate("bounce", v),
          min: 0,
          max: 1,
          step: 0.05
        })] : [_$createComponent16(Slider, {
          label: "Stiffness",
          get value() {
            return props.spring.stiffness ?? SPRING_DEFAULTS.stiffness;
          },
          onChange: (v) => handleUpdate("stiffness", v),
          min: 1,
          max: 1e3,
          step: 10
        }), _$createComponent16(Slider, {
          label: "Damping",
          get value() {
            return props.spring.damping ?? SPRING_DEFAULTS.damping;
          },
          onChange: (v) => handleUpdate("damping", v),
          min: 1,
          max: 100,
          step: 1
        }), _$createComponent16(Slider, {
          label: "Mass",
          get value() {
            return props.spring.mass ?? SPRING_DEFAULTS.mass;
          },
          onChange: (v) => handleUpdate("mass", v),
          min: 0.1,
          max: 10,
          step: 0.1
        })];
      })(), null);
      return _el$;
    }
  });
}

// src/solid/components/ShortcutsMenu.tsx
import { template as _$template23 } from "solid-js/web";
import { delegateEvents as _$delegateEvents15 } from "solid-js/web";
import { setStyleProperty as _$setStyleProperty6 } from "solid-js/web";
import { insert as _$insert18 } from "solid-js/web";
import { createComponent as _$createComponent17 } from "solid-js/web";
import { setAttribute as _$setAttribute14 } from "solid-js/web";
import { effect as _$effect15 } from "solid-js/web";
import { use as _$use16 } from "solid-js/web";
import { createSignal as createSignal14, createEffect as createEffect21, onCleanup as onCleanup20, Show as Show11, For as For9 } from "solid-js";
import { Portal as Portal5 } from "solid-js/web";
import { animate as animate7 } from "motion";
var _tmpl$47 = /* @__PURE__ */ _$template23(`<button class=dialkit-shortcuts-trigger title="Keyboard shortcuts"type=button aria-haspopup=dialog><svg viewBox="0 0 24 24"fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round><rect x=2 y=6 width=20 height=12 rx=2></rect><path d="M6 10H6.01"></path><path d="M10 10H10.01"></path><path d="M14 10H14.01"></path><path d="M18 10H18.01"></path><path d="M8 14H16">`);
var _tmpl$217 = /* @__PURE__ */ _$template23(`<div class="dialkit-root dialkit-shortcuts-dropdown"style=position:fixed><div class=dialkit-shortcuts-title>Keyboard Shortcuts</div><div class=dialkit-shortcuts-list></div><div class=dialkit-shortcuts-hint>See pill badges on controls for keys`);
var _tmpl$312 = /* @__PURE__ */ _$template23(`<div class=dialkit-shortcuts-row><span class=dialkit-shortcuts-row-key></span><span class=dialkit-shortcuts-row-label></span><span class=dialkit-shortcuts-row-mode>`);
function formatShortcutKey(sc) {
  if (!sc.key) return "\u2014";
  const mod = sc.modifier === "alt" ? "\u2325" : sc.modifier === "shift" ? "\u21E7" : sc.modifier === "meta" ? "\u2318" : "";
  return `${mod}${sc.key.toUpperCase()}`;
}
function formatInteraction(sc) {
  const interaction = sc.interaction ?? "scroll";
  switch (interaction) {
    case "scroll":
      return sc.key ? "key+scroll" : "scroll";
    case "drag":
      return "key+drag";
    case "move":
      return "key+move";
    case "scroll-only":
      return "scroll";
  }
}
function ShortcutsMenu(props) {
  const [pos, setPos] = createSignal14({
    top: 0,
    right: 0
  });
  let triggerRef;
  let dropdownRef;
  let triggerTapAnim = null;
  const tapTransition = {
    type: "spring",
    visualDuration: 0.15,
    bounce: 0.3
  };
  const dropdown = createDropdownPresence((el, done) => animate7(el, {
    opacity: 0,
    y: 4,
    scale: 0.97
  }, {
    type: "spring",
    visualDuration: 0.15,
    bounce: 0,
    onComplete: done
  }));
  const open = () => {
    const rect = triggerRef?.getBoundingClientRect();
    if (rect) {
      setPos({
        top: rect.bottom + 4,
        right: window.innerWidth - rect.right
      });
    }
    dropdown.open();
  };
  const toggle = () => {
    if (dropdown.isOpen()) dropdown.close();
    else open();
  };
  createDropdownDismiss({
    isOpen: dropdown.isOpen,
    contains: (target) => triggerRef?.contains(target) || dropdown.contains(target),
    onDismiss: dropdown.close
  });
  createEffect21(() => {
    if (!dropdown.isOpen()) return;
    onCleanup20(observeDropdownKeyboard(triggerRef, () => dropdownRef, dropdown.close, "help"));
  });
  onCleanup20(() => triggerTapAnim?.stop());
  const [panel, setPanel] = createSignal14(DialStore.getPanel(props.panelId));
  createEffect21(() => {
    const id = props.panelId;
    const update = () => setPanel(DialStore.getPanel(id));
    onCleanup20(DialStore.subscribeGlobal(update));
    update();
  });
  const rows = () => {
    const p = panel();
    if (!p) return [];
    const shortcuts = Object.entries(p.shortcuts);
    if (shortcuts.length === 0) return [];
    return shortcuts.map(([path, shortcut]) => {
      const findLabel = (controls) => {
        for (const c of controls) {
          if (c.path === path) return c.label;
          if (c.type === "folder" && c.children) {
            const found = findLabel(c.children);
            if (found) return found;
          }
        }
        return path;
      };
      return {
        path,
        shortcut,
        label: findLabel(p.controls)
      };
    });
  };
  const tapTo = (scale) => {
    triggerTapAnim?.stop();
    triggerTapAnim = animate7(triggerRef, {
      scale
    }, tapTransition);
  };
  return [(() => {
    var _el$ = _tmpl$47();
    _el$.addEventListener("pointerleave", () => tapTo(1));
    _el$.addEventListener("pointercancel", () => tapTo(1));
    _el$.$$pointerup = () => tapTo(1);
    _el$.$$pointerdown = () => tapTo(0.9);
    _el$.$$click = toggle;
    var _ref$ = triggerRef;
    typeof _ref$ === "function" ? _$use16(_ref$, _el$) : triggerRef = _el$;
    _$effect15(() => _$setAttribute14(_el$, "aria-expanded", dropdown.isOpen()));
    return _el$;
  })(), _$createComponent17(Show11, {
    get when() {
      return dropdown.mounted();
    },
    get children() {
      return _$createComponent17(Portal5, {
        get mount() {
          return document.body;
        },
        get children() {
          var _el$2 = _tmpl$217(), _el$3 = _el$2.firstChild, _el$4 = _el$3.nextSibling;
          _$use16((el) => {
            dropdownRef = el;
            dropdown.setRef(el);
            animate7(el, {
              opacity: [0, 1],
              y: [4, 0],
              scale: [0.97, 1]
            }, {
              type: "spring",
              visualDuration: 0.15,
              bounce: 0
            });
          }, _el$2);
          _$insert18(_el$4, _$createComponent17(For9, {
            get each() {
              return rows();
            },
            children: (row) => (() => {
              var _el$5 = _tmpl$312(), _el$6 = _el$5.firstChild, _el$7 = _el$6.nextSibling, _el$8 = _el$7.nextSibling;
              _$insert18(_el$6, () => formatShortcutKey(row.shortcut));
              _$insert18(_el$7, () => row.label);
              _$insert18(_el$8, () => formatInteraction(row.shortcut));
              return _el$5;
            })()
          }));
          _$effect15((_p$) => {
            var _v$ = `${pos().top}px`, _v$2 = `${pos().right}px`;
            _v$ !== _p$.e && _$setStyleProperty6(_el$2, "top", _p$.e = _v$);
            _v$2 !== _p$.t && _$setStyleProperty6(_el$2, "right", _p$.t = _v$2);
            return _p$;
          }, {
            e: void 0,
            t: void 0
          });
          return _el$2;
        }
      });
    }
  })];
}
_$delegateEvents15(["click", "pointerdown", "pointerup"]);
export {
  ButtonGroup,
  ColorControl,
  ControlRenderer,
  DialPad,
  DialRoot,
  DialStore,
  DialTimeline,
  EasingVisualization,
  Folder,
  ImageControl,
  PresetManager,
  RootPanel,
  SelectControl,
  ShortcutsMenu,
  Slider,
  SpringControl,
  SpringVisualization,
  TextControl,
  Toggle,
  TransitionControl,
  VersionGallery,
  createDialKit,
  createDialKitController,
  createDialTimeline
};
//# sourceMappingURL=index.js.map