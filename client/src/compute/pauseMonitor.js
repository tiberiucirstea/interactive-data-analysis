export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

// Measures the longest pause between two animation frames, in milliseconds.
// A long pause means that the page was blocked. The returned function stops the measurement.
export function startPauseMonitor() {
  let previous = performance.now();
  let longest = 0;
  let frame = requestAnimationFrame(function check() {
    const now = performance.now();
    longest = Math.max(longest, now - previous);
    previous = now;
    frame = requestAnimationFrame(check);
  });

  return () => {
    cancelAnimationFrame(frame);
    return longest;
  };
}
