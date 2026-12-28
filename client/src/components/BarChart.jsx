const WIDTH = 640;
const LABEL_WIDTH = 150;
const VALUE_WIDTH = 110;
const ROW_HEIGHT = 26;
const BAR_HEIGHT = 18;

const shorten = (text) => (text.length > 20 ? `${text.slice(0, 19)}…` : text);

// Horizontal bars: one row for each group, with its name on the left and its value after the bar.
// The largest value fills the available width and the other bars are proportional to it.
export default function BarChart({ groups, title, format }) {
  const largest = Math.max(...groups.map((group) => group.value));
  const barWidth = (value) => (value / largest) * (WIDTH - LABEL_WIDTH - VALUE_WIDTH);

  return (
    <svg role="img" aria-label={`Bar chart: ${title}`} viewBox={`0 0 ${WIDTH} ${groups.length * ROW_HEIGHT}`}
      style={{ width: "100%", minWidth: 500, maxWidth: 760 }} fontSize="14">
      {groups.map((group, index) => (
        <g key={group.key} transform={`translate(0, ${index * ROW_HEIGHT})`}>
          <text x={LABEL_WIDTH - 8} y={ROW_HEIGHT / 2} textAnchor="end" dominantBaseline="central">
            {shorten(group.label)}
          </text>
          <rect x={LABEL_WIDTH} y={(ROW_HEIGHT - BAR_HEIGHT) / 2} width={barWidth(group.value)} height={BAR_HEIGHT}
            fill="#2563eb" />
          <text x={LABEL_WIDTH + barWidth(group.value) + 6} y={ROW_HEIGHT / 2} dominantBaseline="central">
            {format(group.value)}
          </text>
        </g>
      ))}
    </svg>
  );
}
