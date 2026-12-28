// Keeps a wide table inside the page on narrow screens: only this area scrolls sideways.
// It can receive the focus, so it can also be scrolled from the keyboard.
export default function ScrollArea({ label, children }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} style={{ overflowX: "auto" }}>
      {children}
    </div>
  );
}
