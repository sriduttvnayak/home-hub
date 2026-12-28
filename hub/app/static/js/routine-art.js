/* Pictures for the routine chart. Original drawings on a 100 x 100 canvas, still (no animation). */
const pic = (body) => `<svg viewBox="0 0 100 100" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const bubbles = (list) => list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#e6f7ff" stroke="#9bdcff" stroke-width="1.5"/>`).join("");
const star = (x, y, s, fill = "#ffd84d") =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0-10 3-3.5 10-3 4.5 2 6 9 0 5-6 9-4.5 2-10-3-3-3.5Z" fill="${fill}"/>`;

const ROUTINE_ART = {
  potty: pic(`<rect x="28" y="10" width="44" height="30" rx="8" fill="#cfe3ff"/><circle cx="62" cy="20" r="3.5" fill="#7aa7e8"/>
    <path d="M22 44H78Q78 68 60 74V88H40V74Q22 68 22 44Z" fill="#fff"/><ellipse cx="50" cy="45" rx="30" ry="9" fill="#ff9ec4"/><ellipse cx="50" cy="45" rx="19" ry="5" fill="#7cc8f5"/><path d="M34 90H66" stroke="#cfe3ff" stroke-width="6"/>`),
  teeth: pic(`<path d="M16 38C16 22 32 22 38 28 44 22 60 22 60 38 60 54 54 58 52 74 50 84 43 82 42 72 41 64 35 64 34 72 33 82 26 84 24 74 22 58 16 54 16 38Z" fill="#fff"/>
    <circle cx="31" cy="42" r="2.5" fill="#334"/><circle cx="45" cy="42" r="2.5" fill="#334"/><path d="M32 50Q38 56 44 50" stroke="#e0567a" stroke-width="3"/>
    <path d="M86 86 66 32" stroke="#ff6fa5" stroke-width="9"/><path d="M69 37 61 17" stroke="#ffb3d1" stroke-width="9"/><path d="M57 34 51 19M61 32 55 17" stroke="#7fe0f0" stroke-width="5"/>${bubbles([[72, 14, 5], [82, 24, 3.5], [66, 8, 3]])}`),
  face: pic(`<circle cx="50" cy="52" r="30" fill="#e2a878"/><path d="M20 50C18 14 82 14 80 50 70 40 60 34 48 34 36 34 28 40 20 50Z" fill="#4a2b1c"/>
    <path d="M36 55Q40 51 44 55M56 55Q60 51 64 55" stroke="#2b1b17" stroke-width="3"/><path d="M41 66Q50 74 59 66" stroke="#a83246" stroke-width="3"/>
    ${bubbles([[25, 66, 8], [33, 76, 7], [75, 66, 8], [67, 76, 7], [50, 82, 6]])}<path d="M12 18q-7 10 0 13 7-3 0-13ZM88 14q-7 10 0 13 7-3 0-13ZM92 42q-5 8 0 10 5-2 0-10Z" fill="#5ec1f7"/>`),
  dressed: pic(`<path d="M36 14 44 22H56L64 14 82 28 74 42 66 37 84 84Q50 94 16 84L34 37 26 42 18 28Z" fill="#ff8a5c"/><path d="M44 22Q50 30 56 22L58 14H42Z" fill="#ffd2b8"/>
    <path d="M34 50H66" stroke="#fff" stroke-width="5"/><path d="M18 78Q50 88 82 78" stroke="#ffd84d" stroke-width="5"/><circle cx="38" cy="66" r="4" fill="#fff"/><circle cx="52" cy="70" r="4" fill="#fff"/><circle cx="65" cy="65" r="4" fill="#fff"/>`),
  breakfast: pic(`<path d="M12 50H76Q74 82 44 82 14 82 12 50Z" fill="#5aa9f0"/><ellipse cx="44" cy="50" rx="32" ry="10" fill="#fff6dc"/>
    <circle cx="32" cy="48" r="6" fill="#e5263d"/><circle cx="47" cy="51" r="5" fill="#5566d6"/><circle cx="58" cy="47" r="5" fill="#5566d6"/><path d="M38 44q7-7 13 0" stroke="#f7c948" stroke-width="6"/>
    <path d="M88 84V46" stroke="#c4cedd" stroke-width="6"/><ellipse cx="88" cy="34" rx="8" ry="12" fill="#c4cedd"/><path d="M30 30q-5-6 0-11t0-11M50 30q-5-6 0-11t0-11" stroke="#dfe8f5" stroke-width="3.5"/><path d="M28 88H60" stroke="#3b82c9" stroke-width="6"/>`),
  shoes: pic(`<path d="M10 34H32Q36 48 52 50 62 52 62 64H10Z" fill="#8b5cf6"/><path d="M8 64H64V72H8Z" fill="#fff"/><path d="M30 42 40 36M37 47 46 41" stroke="#fff" stroke-width="4"/>
    <path d="M38 56H60Q64 70 80 72 92 74 92 84H38Z" fill="#a78bfa"/><path d="M36 84H94V92H36Z" fill="#fff"/><path d="M58 64 68 58M65 69 74 63" stroke="#fff" stroke-width="4"/>${star(48, 72, 0.7)}${star(20, 52, 0.7)}`),
  toys: pic(`<path d="M12 54H88L82 90H18Z" fill="#f2a03d"/><path d="M12 54H88V62H12Z" fill="#d9822b"/><circle cx="34" cy="38" r="15" fill="#b9794a"/><circle cx="23" cy="26" r="6" fill="#b9794a"/><circle cx="45" cy="26" r="6" fill="#b9794a"/>
    <circle cx="29" cy="36" r="2" fill="#222"/><circle cx="39" cy="36" r="2" fill="#222"/><ellipse cx="34" cy="43" rx="5" ry="3.5" fill="#f0cfa8"/><path d="M12 54H88V60H12Z" fill="#d9822b"/>
    <rect x="56" y="34" width="20" height="20" rx="3" fill="#4fb0ff"/><rect x="62" y="14" width="18" height="20" rx="3" fill="#ff6f91"/>${star(50, 76, 0.9, "#fff3c4")}`),
  bath: pic(`<path d="M8 50H92Q92 80 72 82H28Q8 80 8 50Z" fill="#fff"/><path d="M8 50H92V57H8Z" fill="#bfe3ff"/><path d="M26 82 22 91M74 82 78 91" stroke="#f0b429" stroke-width="6"/><path d="M84 50V20Q84 12 75 12T66 20" stroke="#c4cedd" stroke-width="6"/>
    <path d="M36 46Q34 32 46 32 48 24 55 26 60 28 59 33L65 35 59 38Q62 46 50 48Z" fill="#ffd23f"/><circle cx="54" cy="31" r="1.8" fill="#222"/>${bubbles([[18, 44, 8], [29, 40, 6], [70, 44, 8], [80, 42, 5], [24, 28, 4], [66, 28, 3.5]])}`),
  pajamas: pic(`<path d="M34 10 43 16H57L66 10 86 30 76 42 68 35V56H32V35L24 42 14 30Z" fill="#6d7ff2"/><path d="M32 60H68L72 92H54L50 70 46 92H28Z" fill="#6d7ff2"/><path d="M50 18V54" stroke="#fff" stroke-width="2.5"/>
    ${star(40, 30, 0.55)}${star(60, 40, 0.55)}${star(38, 78, 0.5)}${star(62, 80, 0.5)}<path d="M62 22a6 6 0 1 0 6 8 5 5 0 0 1-6-8Z" fill="#fff3b0"/>`),
  story: pic(`<path d="M50 34Q32 20 8 26V78Q32 72 50 86 68 72 92 78V26Q68 20 50 34Z" fill="#e5487a"/><path d="M50 32Q34 20 14 22V72Q34 68 50 80 66 68 86 72V22Q66 20 50 32Z" fill="#fff8e7"/><path d="M50 32V80" stroke="#e8d5ae" stroke-width="3"/>
    <path d="M22 60V46H30V40H38V60ZM30 40 34 32 38 40ZM22 46 26 39 30 46Z" fill="#8f7bea"/><path d="M58 38H78M58 47H78M58 56H72" stroke="#c9b68f" stroke-width="3"/>${star(28, 12, 0.6)}${star(70, 10, 0.8)}`),
};

export { ROUTINE_ART };
