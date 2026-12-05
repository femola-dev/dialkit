# DialKit Inspector

![DialKit inspector tuning a live page, with the Copy parameters button showing a badge of 2 changes](https://raw.githubusercontent.com/femola-dev/dialkit/main/docs/images/inspector.webp)

Point at any element on your running page, tune its size, spacing, shape, type and colour with live dials, change as many elements as you like, then copy every change as one prompt. Give that prompt to an agent and it can implement the whole batch in your codebase in one pass.

This is a fork of [DialKit](https://github.com/joshpuckett/dialkit) by [Josh Puckett](https://joshpuckett.me) (MIT). DialKit is a library for tuning values from code; this fork adds the element inspector and the batch copy. The library's own features (controls, panels, versions, timelines) work as before. See [Dials in code](#dials-in-code) and the [upstream reference](https://github.com/joshpuckett/dialkit/blob/main/docs/reference.md).

## Install

```bash
npm install dialkit-inspector motion
```

The package is published as `dialkit-inspector` because `dialkit` is taken on npm. Import everything from `dialkit-inspector`.

## Element inspector

The inspector is for React. Add `inspector` to the root:

```tsx
import { DialRoot } from "dialkit-inspector";
import "dialkit-inspector/styles.css";

export default function App() {
  return (
    <>
      {/* your app */}
      <DialRoot inspector />
    </>
  );
}
```

Until you pick an element, the root shows only a select-element button, so the page stays clear.

### How it works

1. **Pick.** Press the select-element button, then hover the page. The element under the pointer gets a ring with its tag and size. Click it, or press Enter, to select it. Arrow Up and Arrow Down move to the parent and back.
2. **Tune.** The element's dials appear, built from its computed styles:
   - **Size:** width and height
   - **Spacing:** padding and margin per side, and gap on flex and grid containers
   - **Shape:** corner radius, border width and opacity
   - **Type** (elements with text): size, weight, line height and letter spacing
   - **Colour:** text, fill and border

   Each change applies live, inline, and only to the properties you touched. Everything else keeps following your CSS.
3. **Change more.** Pick another element and tune it too. Changes stack up: every element keeps its changes on the page, so you can adjust a heading, then a button, then a card.
4. **Copy.** **Copy parameters** compiles every change into one prompt. Its badge counts the property changes so far.
5. **Deselect or discard.** **Escape** (or **Close**) deselects the element and keeps its changes. **Discard all changes** puts every element back exactly as it was and clears the batch.

| Control | What it does |
| --- | --- |
| **Copy parameters** | Copies one prompt covering every changed element. Badge: property changes so far. |
| **Reset** | Puts the selected element's dials back to where it started. |
| **Pick another** | Keeps picking, so the next click selects a different element. |
| **Close** / **Escape** | Deselects the element. Its changes stay on the page and in the copy. |
| **Discard all changes** | Restores every changed element and clears the batch. |

Changes live in the page until you copy them and implement them, or discard them. Reloading the page clears them.

### What the copy looks like

Copy parameters writes a prompt like this to your clipboard:

````markdown
Update the styles of these 2 elements, picked and tuned with DialKit's inspector. Apply all of them in one pass:

### 1. h1.v3-name

- Element: `h1.v3-name`
- Selector: `main.v3.v3-home > header.v3-hero > div.v3-hero-txt > h1.v3-name`
- React component: `V3Home`
- Text: "Oluwafemi Isaac"

```css
h1.v3-name {
  color: #ff0000; /* was rgb(0, 0, 0) */
}
```

### 2. span.v3-status-fill

- Element: `span.v3-status-fill`
- Selector: `div.v3-hero-txt > p.v3-bio > span.v3-status > span.v3-status-fill`
- React component: `V3Home`
- Text: "Currently Open to Work"

```css
span.v3-status-fill {
  color: #0000ff; /* was rgb(0, 0, 0) */
}
```

Make these the elements' styles in the codebase (their stylesheets or components, wherever these properties are set now), not inline styles. Keep everything else about them as it is.
````

Each section gives the element's tag and classes, a selector path, the React component that renders it, its text, and each changed CSS property with the value it started from. That's usually enough for an agent to find the right stylesheet or component.

### Using the inspector from your own UI

The same actions are exported:

| Export | Purpose |
| --- | --- |
| `startPicking()` / `cancelPicking()` / `togglePicking()` | Start, stop or toggle picking |
| `inspect(element)` | Select an element to tune |
| `closeInspector()` | Deselect the element, keeping its changes |
| `discardInspectorChanges()` | Restore every changed element and clear the batch |
| `buildInspectCopy()` | Build the prompt for every change |
| `InspectorStore` | Subscribe to `picking`, `selected` and `changes` |

## Install and quick start

| Framework | Install | Import from |
| --- | --- | --- |
| React | `npm install dialkit-inspector motion` | `dialkit-inspector` |
| Solid | `npm install dialkit-inspector motion` | `dialkit-inspector/solid` |
| Svelte | `npm install dialkit-inspector` | `dialkit-inspector/svelte` |
| Vue | `npm install dialkit-inspector motion motion-v` | `dialkit-inspector/vue` |
| Plain JavaScript | `npm install dialkit-inspector` | `dialkit-inspector/vanilla` |

The inspector and batch copy are React only. The rest of the library works in every framework above.

## Dials in code

Define controls with an object. Keys become labels, and returned values keep the same nesting.

```tsx
import { DialRoot, useDialKit } from "dialkit-inspector";
import "dialkit-inspector/styles.css";

export default function App() {
  const values = useDialKit("Card", {
    radius: [24, 0, 64],
    color: "#a78bfa",
  });

  return (
    <>
      <div style={{ borderRadius: values.radius, background: values.color }}>
        Card
      </div>
      <DialRoot />
    </>
  );
}
```

| Control | Definition | Returned value |
| --- | --- | --- |
| Slider | `radius: [24, 0, 64]` | `number` |
| Slider with step | `radius: [24, 0, 64, 2]` | `number` |
| Toggle | `visible: true` | `boolean` |
| Text | `title: "Hello"` | `string` |
| Color | `accent: "#a78bfa"` | CSS color string |
| Select | `layout: { type: "select", options: ["stack", "grid"] }` | Selected string |
| Image | `cover: { type: "image", options: ["/cover.jpg"] }` | URL or data URL |
| XY pad | `position: { type: "pad" }` | `{ x, y }` |
| Spring | `motion: { type: "spring", visualDuration: 0.3, bounce: 0.2 }` | `TransitionConfig` |
| Easing | `motion: { type: "easing", duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }` | `TransitionConfig` |
| Action | `replay: { type: "action" }` | Calls `onAction(path)` |
| Folder | `shadow: { blur: [12, 0, 40] }` | Nested values |

Other things the library does: panels and their values can persist with `persist: true`, saved versions let you compare variations, and `DialTimeline` tunes animation clips. The layout options (`position`, `theme`, `mode`, `versions`) are on the root, and `DialRoot` is hidden in production builds unless you set `productionEnabled`.

For the full API, see the [upstream reference](https://github.com/joshpuckett/dialkit/blob/main/docs/reference.md), the [timeline guide](https://github.com/joshpuckett/dialkit/blob/main/docs/timeline.md), and the [plain HTML example](https://github.com/joshpuckett/dialkit/tree/main/examples/vanilla).

## Contributing

- Open an issue before a pull request, and reference it in the PR.
- Keep each PR focused on one feature or fix.
- Run `npm run typecheck` and `npm run build` before submitting.

## License

[MIT](https://github.com/joshpuckett/dialkit/blob/main/LICENSE). Original DialKit by [Josh Puckett](https://joshpuckett.me), author of [Interface Craft](https://interfacecraft.dev/).
