# Popovers on react-native-web: the raise chain

The most repeated layout defect in this product: a dropdown, menu or picker
opens and is **cropped** — cut at its box's edge, or painted over by the section
below it. It has come back with nearly every new popover (drawer schedule,
assignee, priority, spaces, labels, sub-tasks, board column menu, note space
picker, reminders).

## Why it happens

- Every react-native-web `View` is `position: relative; z-index: 0`, so every
  `View` is its own stacking context.
- A popover's `zIndex` only competes **inside its nearest ancestor View**. A
  later sibling of any ancestor, at the same resting z, paints over it — ties go
  to document order.
- `overflow: auto/hidden` on any ancestor (a scroller, a sheet body) clips it
  outright, whatever its z.

## The rule

When you add a popover, walk **every** ancestor View up to the one whose later
siblings it must cover, and raise each while the popover is open:

1. Raise the popover's own row (`sectionAbove`, `zIndex: 30`) — not the popup.
2. Raise each enclosing block too. A raise inside `propsGrid` does not escape
   `header`; `TaskDetailView`'s header lists, by name, every popover it hosts.
   **A new popover must join that list** (the Reminders panel did not, and was
   drawn under Description).
3. Raise nothing that is a *later* sibling of the open row: a tie at 30 goes to
   document order and buries the popover again.
4. Inside a scroll box, hoist the panel (`hoistPanel`, a portal to `<body>`) or
   open it in flow outside the scroller — z-index cannot beat `overflow`.

## How to check

A jsdom test cannot see this. Open the popover in a real browser (headless
Playwright is enough) on a row with content **below** it, and assert with
`document.elementFromPoint()` at the panel's bottom corners that the panel, not
the next section, is on top. Do it on the web and in the desktop window.

## Toolbar pickers are anchored popovers, never a band

Since 2026-09-26 ([plan](../../2026-09-26-toolbar-popovers.md)) every `App/Mine` picker opens as
a card under its trigger; do not restore the full-width band (Search and Files still use it).
- The Tier B wrapper `.tasks-picker[data-picker-anchor="<coordinator id>"]` is the positioned
  box; `shared/mine.css` hangs the panel `absolute` from it — `right: 0`, Saved `left: 0`.
- Wrapper orders sit on the wrapper; inside the view-tool slot they need their own
  `> [data-mine-view-tool-slot] >` rule, because `display: contents` changes layout, not the DOM.
- Tier A owns the card's look and its vertical list; CSS owns placement, width, shadow and the
  `@container` phone sheet (the toolbar is the size container).
- `useMinePickerOutsidePress()` closes on a press outside every `.tasks-picker`; it never moves
  focus, and stands aside for a pending confirm, `[aria-modal]`, the search box and
  `[data-mine-floating]` (a hoisted floating panel, below) — its OWN marker, not `HoistedPanel`'s
  shared `[data-popover-open]`, which also wraps the task panel's popovers and would exempt those
  too.
- Filter scrolls like every other panel, since step 9: its Add-filter menu and every field's own
  inline listbox draw through `MineFilterPanel`/`MineInlinePicker`'s `renderFloating` prop, which
  `FilterPicker.tsx` fills with `HoistedPanel` (`web/app/task/HoistedPanel.tsx`) wrapping a
  `data-mine-floating` div — a portal to `<body>`, so `overflow-y: auto` never clips either.
  `renderFloating`'s own hoisted style variant cancels the box's `position: absolute` offsets
  (`HoistedPanel`'s wrapper is itself fixed and already placed) but keeps its margin, the gap
  under the trigger; `undefined` keeps every other caller drawing in place, unchanged.
