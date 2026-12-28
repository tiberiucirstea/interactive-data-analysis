import { useState } from "react";
import { formatShort } from "../format.js";

const WIDTH = 640;
const HEIGHT = 300;
const LEFT = 50;
const RIGHT = 25;
const TOP = 30;
const BOTTOM = 30;

// "2025-03" becomes a number of months, so the distance between two months is easy to find, and back.
const monthNumber = (key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;
const monthName = (number) => `${Math.floor(number / 12)}-${String((number % 12) + 1).padStart(2, "0")}`;

// Round values for the horizontal lines, for example 0, 2M, 4M, 6M, 8M.
function axisValues(largest) {
  const minimum = Math.max(1, largest / 4);
  const power = 10 ** Math.floor(Math.log10(minimum));
  const step = [1, 2, 5, 10].map((number) => number * power).find((value) => value >= minimum);
  const count = Math.ceil(largest / step);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}

// A line through the value of each month. A month without sales leaves a gap in the line.
// The value of a month is shown while the mouse is over its point.
export default function LineChart({ groups, title, format }) {
  const [activeKey, setActiveKey] = useState(null);
  const lines = axisValues(Math.max(...groups.map((group) => group.value)));
  const first = monthNumber(groups[0].key);
  const months = monthNumber(groups.at(-1).key) - first;

  const x = (month) => (months === 0
    ? (LEFT + WIDTH - RIGHT) / 2
    : LEFT + ((month - first) / months) * (WIDTH - LEFT - RIGHT));
  const y = (value) => HEIGHT - BOTTOM - (value / lines.at(-1)) * (HEIGHT - TOP - BOTTOM);

  const points = groups.map((group) => ({ ...group, month: monthNumber(group.key) }));
  const active = points.find((point) => point.key === activeKey);
  // "M" moves to a point without drawing and "L" draws a line to it.
  const path = points.map((point, index) => {
    const continues = index > 0 && points[index - 1].month === point.month - 1;
    return `${continues ? "L" : "M"} ${x(point.month)} ${y(point.value)}`;
  }).join(" ");
  // At most about eight month names, so that they do not cover each other.
  const labelEvery = Math.ceil((months + 1) / 8);
  const labels = [];
  for (let month = first; month <= first + months; month += labelEvery) labels.push(month);

  return (
    <svg role="img" aria-label={`Line chart: ${title}`} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      style={{ width: "100%", minWidth: 500, maxWidth: 760 }} fontSize="13">
      {lines.map((value) => (
        <g key={value}>
          <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(value)} y2={y(value)} stroke="#d1d5db" />
          <text x={LEFT - 8} y={y(value)} textAnchor="end" dominantBaseline="central">{formatShort(value)}</text>
        </g>
      ))}
      {labels.map((month) => (
        <text key={month} x={x(month)} y={HEIGHT - 8} textAnchor="middle">{monthName(month)}</text>
      ))}
      <path d={path} fill="none" stroke="#2563eb" strokeWidth="2" />
      {points.map((point) => (
        <g key={point.key}>
          <circle cx={x(point.month)} cy={y(point.value)} r="4" fill="#2563eb" />
          {/* A larger invisible circle, so the point is easy to reach with the mouse. */}
          <circle cx={x(point.month)} cy={y(point.value)} r="12" fill="transparent" data-month={point.key}
            onPointerEnter={() => setActiveKey(point.key)} onPointerLeave={() => setActiveKey(null)} />
        </g>
      ))}
      {active && (
        // Kept inside the drawing at both ends. The white outline keeps the text readable over the line.
        <text x={Math.min(Math.max(x(active.month), 75), WIDTH - 75)} y={y(active.value) - 14} textAnchor="middle"
          fontWeight="bold" stroke="white" strokeWidth="4" paintOrder="stroke" pointerEvents="none">
          {`${active.label}: ${format(active.value)}`}
        </text>
      )}
    </svg>
  );
}
