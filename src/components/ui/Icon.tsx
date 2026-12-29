import { createElement } from "react";
import { findIcon } from "../../lib/financial/icons";
const paths: Record<string, string> = {
  cash: "M3 6h18v12H3zM7 10h.01M17 14h.01M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  debit: "M3 5h18v14H3zM3 10h18M7 15h3",
  bank: "M3 10h18M4 10V8l8-5 8 5v2M6 11v7m6-7v7m6-7v7M3 21h18",
  transfer: "M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4",
  allocation: "M4 20V10m8 10V4m8 16v-7M2 22h20",
  close: "m6 6 12 12M18 6 6 18",
  check: "m4 12 5 5L20 6",
  income: "M12 3v18M17 7H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6",
  home: "M3 10 12 3l9 7M5 9v11h5v-6h4v6h5V9",
  budget: "M5 4h14v17H5zM8 2v4m8-4v4M8 10h8M8 14h3m3 0h2M8 18h3",
  card: "M3 6h18v13H3zM3 10h18M6 15h4",
  wishlist:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2",
  plus: "M12 5v14M5 12h14",
};
export function Icon({ name, size = 23 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {findIcon(name) ? (
        findIcon(name)!.nodes.map(([tag, attrs], index) =>
          createElement(tag as string, {
            ...(attrs as Record<string, string>),
            key: index,
          }),
        )
      ) : paths[name] ? (
        <path d={paths[name]} />
      ) : /\p{Extended_Pictographic}/u.test(name) ? (
        <text
          x="12"
          y="18"
          textAnchor="middle"
          stroke="none"
          fill="currentColor"
          fontSize="18"
        >
          {name}
        </text>
      ) : (
        <path d={paths.budget} />
      )}
    </svg>
  );
}
