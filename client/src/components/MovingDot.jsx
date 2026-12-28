import { useEffect, useRef } from "react";

// A dot that moves all the time. It stops when the page is blocked.
// It is moved from JavaScript, because some CSS animations continue on a blocked page.
export default function MovingDot() {
  const dot = useRef(null);

  useEffect(() => {
    let frame = requestAnimationFrame(function move(time) {
      dot.current.style.left = `${50 - 48 * Math.cos(time / 600)}%`;
      frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div aria-hidden="true" style={{ position: "relative", height: 20, maxWidth: 400, background: "#e5e7eb" }}>
      <div ref={dot} style={{ position: "absolute", top: 4, width: 12, height: 12, borderRadius: "50%", background: "#2563eb" }} />
    </div>
  );
}
