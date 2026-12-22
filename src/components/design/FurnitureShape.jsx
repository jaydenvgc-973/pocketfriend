import React from "react";

/**
 * FurnitureShape — the drawn form of one catalogue item.
 *
 * Every piece is vector geometry in a three-quarter view: a visible top surface, a front face,
 * seams, legs and a contact shadow, so it reads as a real object standing in a room rather than
 * a flat icon. Colour is the finish the person chose. No external asset and no generated image
 * is involved, so a room can be furnished and rearranged instantly.
 */

function shade(hex, amount) {
  const h = String(hex || "#8b9c86").replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const num = parseInt(n, 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (num & 255) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

const GROUND = 90;

function ContactShadow({ rx = 44, cy = GROUND, ry = 5 }) {
  return <ellipse cx="50" cy={cy} rx={rx} ry={ry} fill="rgba(0,0,0,0.32)" />;
}

function Leg({ x, top = 76, bottom = GROUND, width = 5, color }) {
  return <path d={`M${x} ${top} l${width} 0 l-1 ${bottom - top} l-${width - 1} 0 z`} fill={color} />;
}

export default function FurnitureShape({ type, color = "#8b9c86", accent = "#6b4a34" }) {
  const light = shade(color, 26);
  const lighter = shade(color, 46);
  const dark = shade(color, -34);
  const darker = shade(color, -52);
  const wood = shade(accent, 0);
  const woodLight = shade(accent, 24);
  const stroke = { stroke: darker, strokeWidth: 0.7, strokeLinejoin: "round", strokeLinecap: "round" };

  switch (type) {
    case "sofa":
    case "loveseat":
    case "sectional":
      return (
        <g {...stroke}>
          <ContactShadow rx={45} />
          {/* backrest and its two cushions */}
          <rect x="15" y="22" width="70" height="36" rx="8" fill={light} />
          <rect x="19" y="25" width="30" height="28" rx="7" fill={color} />
          <rect x="51" y="25" width="30" height="28" rx="7" fill={color} />
          <path d="M20 40 h29 M52 40 h28" stroke={dark} strokeWidth="0.7" opacity="0.55" />
          {/* arms */}
          <rect x="7" y="42" width="15" height="38" rx="7" fill={dark} />
          <rect x="78" y="42" width="15" height="38" rx="7" fill={dark} />
          <path d="M10 44 h9 M81 44 h9" stroke={shade(color, -10)} strokeWidth="1.2" opacity="0.7" />
          {/* seat block with a visible top surface */}
          <rect x="15" y="60" width="70" height="17" rx="4" fill={dark} />
          <path d="M17 61 h66 v5 h-66 z" fill={light} opacity="0.55" />
          <rect x="18" y="55" width="31" height="15" rx="5" fill={color} />
          <rect x="51" y="55" width="31" height="15" rx="5" fill={color} />
          <path d="M19 55 q15 -3 29 0 M52 55 q15 -3 29 0" stroke={lighter} strokeWidth="1" fill="none" opacity="0.8" />
          {type === "sectional" && (
            <>
              <rect x="58" y="62" width="34" height="20" rx="5" fill={color} />
              <path d="M60 63 h30 v5 h-30 z" fill={light} opacity="0.5" />
            </>
          )}
          {type !== "loveseat" && <path d="M49.5 56 v14" stroke={darker} strokeWidth="0.8" opacity="0.5" />}
          <Leg x={22} color={wood} />
          <Leg x={73} color={wood} />
        </g>
      );

    case "accent_chair":
      return (
        <g {...stroke}>
          <ContactShadow rx={30} />
          <rect x="26" y="20" width="48" height="34" rx="12" fill={light} />
          <rect x="31" y="24" width="38" height="26" rx="10" fill={color} />
          <rect x="20" y="48" width="60" height="28" rx="9" fill={dark} />
          <path d="M23 49 h54 v5 h-54 z" fill={light} opacity="0.5" />
          <rect x="25" y="44" width="50" height="16" rx="7" fill={color} />
          <path d="M27 44 q23 -4 46 0" stroke={lighter} strokeWidth="1" fill="none" opacity="0.8" />
          <path d="M28 76 l-3 14 M72 76 l3 14" stroke={wood} strokeWidth="3.4" strokeLinecap="round" />
        </g>
      );

    case "bed_frame":
    case "mattress":
    case "bedding":
      return (
        <g {...stroke}>
          <ContactShadow rx={45} />
          {/* headboard against the wall */}
          <rect x="10" y="12" width="80" height="26" rx="6" fill={wood} />
          <path d="M12 14 h76 v5 h-76 z" fill={woodLight} opacity="0.7" />
          {/* frame and mattress */}
          <rect x="12" y="40" width="76" height="42" rx="4" fill={wood} />
          <rect x="15" y="38" width="70" height="34" rx="4" fill={shade(color, 8)} />
          <path d="M16 39 h68 v6 h-68 z" fill={lighter} opacity="0.45" />
          {/* duvet and pillows */}
          {type !== "bed_frame" && <rect x="15" y="56" width="70" height="18" rx="4" fill={light} opacity="0.92" />}
          {type === "bedding" && <path d="M15 56 h70" stroke={lighter} strokeWidth="1.2" opacity="0.9" />}
          <rect x="20" y="26" width="26" height="13" rx="6" fill="#f7f6f3" opacity="0.95" />
          <rect x="54" y="26" width="26" height="13" rx="6" fill="#f7f6f3" opacity="0.95" />
          <path d="M22 30 q11 -3 22 0 M56 30 q11 -3 22 0" stroke="#d9d6cf" strokeWidth="0.8" fill="none" />
          <Leg x={18} top={80} bottom={GROUND} width={6} color={darker} />
          <Leg x={76} top={80} bottom={GROUND} width={6} color={darker} />
        </g>
      );

    case "dresser":
      return (
        <g {...stroke}>
          <ContactShadow rx={40} />
          <rect x="8" y="26" width="84" height="52" rx="4" fill={color} />
          <path d="M10 27 h80 v7 h-80 z" fill={light} opacity="0.5" />
          {[38, 52, 66].map((y) => (
            <g key={y}>
              <rect x="12" y={y} width="76" height="12" rx="2" fill={shade(color, y % 2 ? -8 : 8)} />
              <circle cx="50" cy={y + 6} r="1.9" fill={shade(accent, 30)} />
            </g>
          ))}
          <Leg x={14} top={78} width={6} color={darker} />
          <Leg x={80} top={78} width={6} color={darker} />
        </g>
      );

    case "nightstand":
      return (
        <g {...stroke}>
          <ContactShadow rx={24} />
          <rect x="22" y="32" width="56" height="46" rx="3" fill={color} />
          <path d="M24 33 h52 v6 h-52 z" fill={light} opacity="0.5" />
          <rect x="26" y="44" width="48" height="14" rx="2" fill={shade(color, 8)} />
          <circle cx="50" cy="51" r="2" fill={shade(accent, 30)} />
          <rect x="26" y="62" width="48" height="12" rx="2" fill={shade(color, -8)} />
          <Leg x={26} top={78} width={5} color={darker} />
          <Leg x={70} top={78} width={5} color={darker} />
        </g>
      );

    case "dining_set":
      return (
        <g {...stroke}>
          <ContactShadow rx={46} />
          {/* table top in perspective */}
          <path d="M10 48 L50 38 L90 48 L50 58 Z" fill={light} />
          <path d="M10 48 L50 58 L90 48 L90 54 L50 64 L10 54 Z" fill={dark} />
          {/* chairs around the table */}
          <g fill={color}>
            <rect x="18" y="24" width="17" height="18" rx="3" />
            <rect x="65" y="24" width="17" height="18" rx="3" />
            <rect x="20" y="60" width="17" height="18" rx="3" />
            <rect x="63" y="60" width="17" height="18" rx="3" />
          </g>
          <path d="M20 40 h13 M67 40 h13" stroke={darker} strokeWidth="1.4" />
          <path d="M48 60 l-3 22 M52 60 l3 22" stroke={wood} strokeWidth="3" strokeLinecap="round" />
        </g>
      );

    case "coffee_table":
      return (
        <g {...stroke}>
          <ContactShadow rx={42} cy={84} ry={4} />
          <ellipse cx="50" cy="52" rx="44" ry="16" fill={dark} />
          <ellipse cx="50" cy="47" rx="44" ry="16" fill={light} />
          <ellipse cx="50" cy="47" rx="36" ry="12" fill="none" stroke={lighter} strokeWidth="0.9" opacity="0.7" />
          <ellipse cx="50" cy="49" rx="44" ry="15" fill="none" stroke={darker} strokeWidth="0.8" />
          <path d="M26 58 l-4 26 M74 58 l4 26" stroke={wood} strokeWidth="3.4" strokeLinecap="round" />
        </g>
      );

    case "entertainment_center":
      return (
        <g {...stroke}>
          <ContactShadow rx={42} />
          <rect x="8" y="28" width="84" height="48" rx="3" fill={color} />
          <path d="M10 29 h80 v6 h-80 z" fill={light} opacity="0.45" />
          <rect x="18" y="40" width="64" height="26" rx="2" fill="#0f1115" />
          <rect x="22" y="44" width="56" height="18" rx="1" fill="#1c2027" />
          <path d="M22 58 q18 -14 30 0 q12 -10 26 -2 v6 h-56 z" fill="#2c3440" opacity="0.9" />
          <circle cx="24" cy="70" r="1.8" fill={shade(accent, 40)} />
          <circle cx="32" cy="70" r="1.8" fill={shade(accent, 40)} />
          <Leg x={16} top={76} width={5} color={darker} />
          <Leg x={79} top={76} width={5} color={darker} />
        </g>
      );

    case "desk":
      return (
        <g {...stroke}>
          <ContactShadow rx={44} />
          <path d="M8 46 L50 38 L92 46 L50 54 Z" fill={light} />
          <path d="M8 46 L50 54 L92 46 L92 51 L50 59 L8 51 Z" fill={dark} />
          <rect x="14" y="51" width="6" height="30" rx="1.5" fill={wood} />
          <rect x="80" y="51" width="6" height="30" rx="1.5" fill={wood} />
          {/* monitor and paper on the desk */}
          <rect x="36" y="22" width="30" height="17" rx="2" fill="#161a20" />
          <rect x="39" y="25" width="24" height="11" rx="1" fill="#2a3340" />
          <rect x="49" y="39" width="4" height="5" fill="#2a3340" />
          <rect x="20" y="44" width="12" height="7" rx="1" fill="#efece4" opacity="0.9" transform="rotate(-6 26 47)" />
        </g>
      );

    case "bookshelf":
      return (
        <g {...stroke}>
          <rect x="12" y="6" width="76" height="86" rx="3" fill={color} />
          <path d="M14 7 h72 v5 h-72 z" fill={light} opacity="0.45" />
          {[26, 44, 62, 80].map((y, i) => (
            <g key={y}>
              <rect x="14" y={y} width="72" height="3" fill={shade(color, -22)} />
              <rect x={18} y={y - 14} width="7" height="14" fill={shade(color, i % 2 ? -16 : 16)} />
              <rect x={27} y={y - 16} width="6" height="16" fill={shade(accent, 18)} />
              <rect x={35} y={y - 13} width="8" height="13" fill={shade(color, -8)} />
              <rect x={45} y={y - 15} width="6" height="15" fill={shade(accent, -6)} />
              <rect x={68} y={y - 12} width="12" height="12" rx="1" fill={shade(color, 6)} opacity="0.9" />
            </g>
          ))}
          <path d="M12 90 h76" stroke={darker} strokeWidth="1.4" />
        </g>
      );

    case "rug":
      return (
        <g>
          <ellipse cx="50" cy="54" rx="48" ry="26" fill={shade(color, -30)} opacity="0.9" />
          <ellipse cx="50" cy="50" rx="48" ry="26" fill={color} />
          <ellipse cx="50" cy="50" rx="39" ry="19" fill="none" stroke={lighter} strokeWidth="1.6" opacity="0.85" />
          <ellipse cx="50" cy="50" rx="24" ry="11" fill="none" stroke={lighter} strokeWidth="1" opacity="0.7" />
          <ellipse cx="50" cy="50" rx="10" ry="4.5" fill="none" stroke={lighter} strokeWidth="0.8" opacity="0.55" />
          {[...Array(14)].map((_, i) => (
            <path
              key={i}
              d={`M${8 + i * 6.4} 24 q3 26 0 52`}
              stroke={shade(color, i % 2 ? 12 : -12)}
              strokeWidth="1"
              opacity="0.35"
              fill="none"
            />
          ))}
        </g>
      );

    case "lighting":
      return (
        <g {...stroke}>
          <ContactShadow rx={20} cy={90} ry={3.5} />
          <path d="M50 34 v42" stroke={shade(accent, -10)} strokeWidth="2.2" />
          <path d="M32 84 h36" stroke={shade(accent, -10)} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M30 22 h40 l-8 22 h-24 z" fill={color} />
          <path d="M30 22 h40 l-2 5 h-36 z" fill={lighter} opacity="0.6" />
          <ellipse cx="50" cy="44" rx="12" ry="3" fill={lighter} opacity="0.85" />
          <ellipse cx="50" cy="48" rx="9" ry="2.4" fill="#ffe9a8" opacity="0.9" />
          <ellipse cx="50" cy="58" rx="18" ry="7" fill="#ffe9a8" opacity="0.10" />
        </g>
      );

    case "curtains":
      return (
        <g>
          <rect x="4" y="4" width="92" height="5" rx="2.5" fill={shade(accent, -10)} />
          {[8, 30, 52, 74].map((x, i) => (
            <g key={x}>
              <path d={`M${x} 9 q7 40 0 84 l16 0 q-7 -44 0 -84 Z`} fill={i % 2 ? shade(color, -12) : color} />
              <path d={`M${x + 4} 9 q3 42 0 84`} stroke={shade(color, 22)} strokeWidth="0.8" opacity="0.5" fill="none" />
            </g>
          ))}
        </g>
      );

    case "artwork":
      return (
        <g {...stroke}>
          <rect x="12" y="12" width="76" height="76" rx="1.5" fill={shade(accent, -14)} />
          <rect x="17" y="17" width="66" height="66" fill={lighter} />
          <path d="M17 64 L38 40 L54 58 L64 48 L83 68 L83 83 L17 83 Z" fill={shade(color, -6)} opacity="0.95" />
          <path d="M17 74 L34 62 L48 74 L60 66 L83 78 L83 83 L17 83 Z" fill={shade(color, -34)} opacity="0.85" />
          <circle cx="62" cy="34" r="7" fill="#f6e2a8" opacity="0.9" />
          <rect x="12" y="12" width="76" height="76" rx="1.5" fill="none" stroke={shade(accent, -34)} strokeWidth="2.4" />
        </g>
      );

    case "plant":
      return (
        <g {...stroke}>
          <ContactShadow rx={22} cy={89} ry={4} />
          <path d="M36 68 h28 l-5 21 h-18 z" fill={shade(accent, 4)} />
          <path d="M36 68 h28 l-1 5 h-26 z" fill={shade(accent, 26)} opacity="0.8" />
          <path d="M50 68 C48 50 36 44 26 36 C42 34 50 48 50 60" fill={shade(color, -8)} />
          <path d="M50 68 C52 46 64 40 76 32 C60 30 50 46 50 58" fill={color} />
          <path d="M50 66 C50 46 50 30 50 18 C58 30 58 50 50 66" fill={lighter} />
          <path d="M50 66 C48 48 40 36 34 26" stroke={shade(color, -22)} strokeWidth="0.9" fill="none" />
          <path d="M50 64 C52 46 60 36 68 26" stroke={shade(color, -22)} strokeWidth="0.9" fill="none" />
        </g>
      );

    case "accessory":
    default:
      return (
        <g {...stroke}>
          <ContactShadow rx={20} cy={88} ry={3.5} />
          <ellipse cx="50" cy="76" rx="18" ry="7" fill={shade(accent, -18)} />
          <ellipse cx="50" cy="73" rx="18" ry="7" fill={woodLight} />
          <path d="M50 72 C46 58 38 52 32 46 C44 44 50 54 50 64" fill={color} />
          <path d="M50 72 C54 56 62 50 68 44 C56 42 50 52 50 62" fill={shade(color, 14)} />
          <ellipse cx="50" cy="46" rx="6" ry="6" fill={lighter} opacity="0.9" />
        </g>
      );
  }
}