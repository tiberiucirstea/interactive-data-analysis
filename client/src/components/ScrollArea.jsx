// Keeps a wide table inside the page on narrow screens: only this area scrolls sideways.
// With "maxHeight", a long table also scrolls up and down.
// It can receive the focus, so it can also be scrolled from the keyboard.
export default function ScrollArea({ label, maxHeight, children }) {
  return (
    <div className="scroll-area" role="region" aria-label={label} tabIndex={0} style={{ maxHeight }}>
      {children}
    </div>
  );
}
