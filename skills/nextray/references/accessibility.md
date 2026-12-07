# Accessibility

Target WCAG 2.2 AA for public interfaces. Automated checks catch only a minority of issues; pair them with keyboard and screen-reader testing.

## Semantics first

```tsx
// bad
<div onClick={submit}>Save</div>

// good
<button type="button" onClick={submit}>Save</button>
```

- Use `<button>` for actions and `<a href>` for navigation.
- Do not put `onClick` on a `div`/`span` without `role`, `tabIndex`, and Enter/Space handling.
- Use one `<h1>` and a logical heading order.
- Use `<main>`, `<nav>`, `<header>`, `<footer>`, `<article>`, `<section>` where they fit.
- Landmarks should have accessible names when there are multiple (`aria-label="Primary"`).

## Images

```tsx
<Image src="/chart.png" alt="Revenue grew 18% from Q1 to Q2" width={800} height={400} />
<Image src="/divider.svg" alt="" width={800} height={2} />
```

- Informative image: describe the information, not the file.
- Decorative image: `alt=""` and hide it from assistive technology if needed.
- Complex chart: provide a text summary or data table nearby.
- Do not put essential text only inside an image.

## Forms

```tsx
<label htmlFor="email">Email</label>
<input id="email" name="email" type="email" autoComplete="email" aria-describedby="email-error" />
<p id="email-error" role="alert">Enter a valid email address.</p>
```

- Every input needs a programmatic label (`label htmlFor`, `aria-label`, or `aria-labelledby`).
- Placeholders are not labels.
- Mark required fields and describe format constraints.
- Announce errors with `role="alert"` or `aria-live`.
- Do not disable submit without explaining why.

## Keyboard and focus

- All interactive controls must be reachable and operable by keyboard.
- Visible focus indicator: never `outline: none` without a `:focus-visible` replacement.
- Avoid positive `tabIndex`; DOM order should define sequence.
- Modals: focus trap, restore focus on close, Escape to close, `aria-modal`, labelled dialog.
- Skip link to main content on repeated navigation.
- Custom menus/comboboxes need arrow-key behavior and correct ARIA state.

```css
:focus-visible {
  outline: 3px solid #0e7c75;
  outline-offset: 2px;
}
```

## Viewport and zoom

Do not disable zoom:

```html
<!-- bad -->
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />

<!-- good -->
<meta name="viewport" content="width=device-width, initial-scale=1" />
```

Text must remain readable at 200% zoom and reflow at 320 CSS pixels without loss of content.

## Motion and timing

- Respect `prefers-reduced-motion` for large animations and parallax.
- Do not auto-play meaningful audio/video; provide controls and captions.
- Avoid content that disappears before users can read it; allow pause/stop for moving content.
- Do not use color alone to convey status.

## Contrast

Check text and UI components against their actual backgrounds, including hover/focus/disabled states. Automated scanners miss gradients, images, and overlays. Aim for 4.5:1 for normal text and 3:1 for large text and UI boundaries.

## ARIA

- Prefer native HTML semantics; ARIA is a repair tool, not a default.
- Every `aria-labelledby`/`aria-describedby` must point to an existing ID.
- Do not put `aria-hidden="true"` on focusable content.
- Keep `aria-expanded`, `aria-selected`, `aria-checked`, and `aria-pressed` in sync with state.
- Icon-only buttons need an accessible name.

## URL-level checks

The URL scanner checks:

- `lang`, title, viewport, zoom restrictions.
- Images without `alt` or dimensions.
- Empty buttons, anchors without `href`, unlabeled inputs.
- Positive `tabIndex`, `target=_blank` without `noopener`.
- Iframes without `title`, video without captions.
- Missing skip link (low confidence).

It cannot verify screen-reader output, focus order in dynamic UI, color contrast, caption quality, or full keyboard operability. State that in the report.

## Test script

1. Tab through the page: is every control reachable, visible, and operable?
2. Shift+Tab back: does focus order make sense?
3. Open/close every modal and menu with keyboard only.
4. Zoom to 200% and 320px width: is content still usable?
5. Run a screen reader smoke test on the primary flow.
6. Check forms with errors and success states.
7. Re-run automated checks after fixes; do not treat a 100 score as proof of accessibility.
