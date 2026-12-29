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
    <div className="moving-dot" aria-hidden="true">
      <div ref={dot} />
    </div>
  );
}
