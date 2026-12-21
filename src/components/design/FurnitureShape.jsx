import React from "react";

/**
 * FurnitureShape — the drawn form of one catalogue item.
 *
 * Every piece is drawn as vector geometry with a colour the person chose, so a room can be
 * furnished, recoloured and rearranged without generating an image and without any external
 * asset dependency. The drawing is the room's visual authority for the design experience.
 */
export default function FurnitureShape({ type, color = "#8b9c86", accent = "#6b4a34", seed = 0 }) {
  const shade = (hex, amount) => {
    const h = String(hex).replace("#", "");
    const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const num = parseInt(n, 16);
    const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amount));
    const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amount));
    const b = Math.max(0, Math.min(255, (num & 255) + amount));
    return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
  };
  const light = shade(color, 26);
  const dark = shade(color, -34);

  const common = { stroke: dark, strokeWidth: 0.8, strokeLinejoin: "round" };

  switch (type) {
    case "sofa":
    case "loveseat":
    case "sectional":
      return (
        <g {...common}>
          <rect x="6" y="34" width="88" height="40" rx="6" fill={color} />
          <rect x="6" y="24" width="88" height="18" rx="6" fill={light} />
          <rect x="2" y="30" width="12" height="44" rx="5" fill={dark} />
          <rect x="86" y="30" width="12" height="44" rx="5" fill={dark} />
          {type !== "loveseat" && <line x1="50" y1="30" x2="50" y2="72" stroke={dark} strokeWidth="1" opacity="0.5" />}
          <rect x="10" y="74" width="6" height="10" rx="2" fill={accent} />
          <rect x="84" y="74" width="6" height="10" rx="2" fill={accent} />
          {type === "sectional" && <rect x="62" y="58" width="34" height="26" rx="5" fill={light} />}
        </g>
      );
    case "accent_chair":
      return (
        <g {...common}>
          <rect x="24" y="26" width="52" height="34" rx="9" fill={light} />
          <rect x="20" y="52" width="60" height="26" rx="7" fill={color} />
          <rect x="26" y="76" width="5" height="14" rx="2" fill={accent} />
          <rect x="69" y="76" width="5" height="14" rx="2" fill={accent} />
        </g>
      );
    case "bed_frame":
    case "mattress":
    case "bedding":
      return (
        <g {...common}>
          <rect x="6" y="30" width="88" height="52" rx="5" fill={accent} />
          <rect x="10" y="36" width="80" height="42" rx="4" fill={color} />
          <rect x="12" y="18" width="76" height="22" rx="6" fill={light} />
          {type !== "bed_frame" && <rect x="10" y="52" width="80" height="26" rx="4" fill={light} opacity="0.85" />}
          <rect x="18" y="24" width="26" height="12" rx="5" fill="#f4f4f5" opacity="0.9" />
          <rect x="56" y="24" width="26" height="12" rx="5" fill="#f4f4f5" opacity="0.9" />
        </g>
      );
    case "dresser":
      return (
        <g {...common}>
          <rect x="8" y="30" width="84" height="46" rx="4" fill={color} />
          <line x1="8" y1="45" x2="92" y2="45" stroke={dark} strokeWidth="1" />
          <line x1="8" y1="60" x2="92" y2="60" stroke={dark} strokeWidth="1" />
          <circle cx="50" cy="37" r="2" fill={accent} />
          <circle cx="50" cy="52" r="2" fill={accent} />
          <circle cx="50" cy="67" r="2" fill={accent} />
          <rect x="14" y="76" width="6" height="9" rx="2" fill={accent} />
          <rect x="80" y="76" width="6" height="9" rx="2" fill={accent} />
        </g>
      );
    case "nightstand":
      return (
        <g {...common}>
          <rect x="20" y="34" width="60" height="42" rx="4" fill={color} />
          <line x1="20" y1="55" x2="80" y2="55" stroke={dark} strokeWidth="1" />
          <circle cx="50" cy="44" r="2.4" fill={accent} />
          <rect x="26" y="76" width="6" height="10" rx="2" fill={accent} />
          <rect x="68" y="76" width="6" height="10" rx="2" fill={accent} />
        </g>
      );
    case "dining_set":
      return (
        <g {...common}>
          <rect x="6" y="40" width="88" height="12" rx="3" fill={color} />
          <rect x="14" y="52" width="5" height="30" rx="2" fill={accent} />
          <rect x="81" y="52" width="5" height="30" rx="2" fill={accent} />
          <rect x="14" y="24" width="16" height="18" rx="3" fill={light} />
          <rect x="70" y="24" width="16" height="18" rx="3" fill={light} />
          <rect x="14" y="58" width="16" height="20" rx="3" fill={light} />
          <rect x="70" y="58" width="16" height="20" rx="3" fill={light} />
        </g>
      );
    case "coffee_table":
      return (
        <g {...common}>
          <ellipse cx="50" cy="52" rx="44" ry="15" fill={color} />
          <ellipse cx="50" cy="47" rx="44" ry="15" fill={light} />
          <rect x="22" y="56" width="5" height="18" rx="2" fill={accent} />
          <rect x="73" y="56" width="5" height="18" rx="2" fill={accent} />
        </g>
      );
    case "entertainment_center":
      return (
        <g {...common}>
          <rect x="6" y="30" width="88" height="46" rx="4" fill={color} />
          <rect x="16" y="38" width="68" height="26" rx="3" fill={shade("#101014", 8)} />
          <rect x="16" y="38" width="68" height="26" rx="3" fill="#0f1115" opacity="0.85" />
          <circle cx="24" cy="70" r="2" fill={accent} />
          <circle cx="34" cy="70" r="2" fill={accent} />
        </g>
      );
    case "desk":
      return (
        <g {...common}>
          <rect x="6" y="44" width="88" height="10" rx="3" fill={color} />
          <rect x="12" y="54" width="5" height="26" rx="2" fill={accent} />
          <rect x="83" y="54" width="5" height="26" rx="2" fill={accent} />
          <rect x="30" y="30" width="34" height="14" rx="2" fill={light} opacity="0.9" />
          <rect x="20" y="34" width="8" height="10" rx="2" fill={light} />
        </g>
      );
    case "bookshelf":
      return (
        <g {...common}>
          <rect x="14" y="8" width="72" height="84" rx="3" fill={color} />
          {[26, 44, 62, 80].map((y, i) => (
            <g key={y}>
              <line x1="14" y1={y} x2="86" y2={y} stroke={dark} strokeWidth="1.2" />
              <rect x={18 + (i % 2) * 4} y={y - 13} width="7" height="13" fill={shade(color, i % 2 ? -18 : 12)} />
              <rect x={28 + (i % 3) * 3} y={y - 15} width="6" height="15" fill={shade(accent, 20)} />
              <rect x={38} y={y - 12} width="8" height="12" fill={shade(color, -10)} />
            </g>
          ))}
        </g>
      );
    case "rug":
      return (
        <g>
          <ellipse cx="50" cy="50" rx="48" ry="26" fill={color} opacity="0.95" />
          <ellipse cx="50" cy="50" rx="38" ry="19" fill="none" stroke={light} strokeWidth="1.4" />
          <ellipse cx="50" cy="50" rx="24" ry="11" fill="none" stroke={light} strokeWidth="1" opacity="0.8" />
        </g>
      );
    case "lighting":
      return (
        <g {...common}>
          <path d="M50 8 L50 34" stroke={accent} strokeWidth="2" fill="none" />
          <path d="M26 34 H74 L64 60 H36 Z" fill={color} />
          <path d="M36 60 H64" stroke={light} strokeWidth="1.4" />
          <circle cx="50" cy="64" r="4" fill="#fde68a" opacity="0.85" />
        </g>
      );
    case "curtains":
      return (
        <g>
          <rect x="4" y="4" width="92" height="6" rx="2" fill={accent} />
          {[10, 30, 52, 74].map((x) => (
            <path key={x} d={`M${x} 10 q6 40 0 84 l14 0 q-7 -44 0 -84 Z`} fill={color} opacity="0.92" />
          ))}
        </g>
      );
    case "artwork":
      return (
        <g {...common}>
          <rect x="14" y="14" width="72" height="72" rx="2" fill={accent} />
          <rect x="19" y="19" width="62" height="62" fill={light} />
          <path d="M19 62 L40 40 L56 58 L66 48 L81 66 L81 81 L19 81 Z" fill={color} opacity="0.9" />
          <circle cx="60" cy="34" r="7" fill={shade("#fde68a", -10)} opacity="0.9" />
        </g>
      );
    case "plant":
      return (
        <g {...common}>
          <path d="M38 66 H62 L58 92 H42 Z" fill={shade(accent, 6)} />
          <path d="M50 66 C50 46 40 40 32 34 C44 32 50 44 50 56" fill={color} />
          <path d="M50 66 C50 44 60 38 70 32 C58 30 50 42 50 54" fill={shade(color, 14)} />
          <path d="M50 64 C50 48 50 34 50 24 C56 34 56 50 50 64" fill={light} />
        </g>
      );
    default:
      return (
        <g {...common}>
          <rect x="26" y="40" width="48" height="34" rx="6" fill={color} />
          <rect x="34" y="28" width="32" height="14" rx="5" fill={light} />
          <circle cx="50" cy="46" r={3 + (seed % 3)} fill={accent} />
        </g>
      );
  }
}