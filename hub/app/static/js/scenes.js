/* Storybook scenes for themes.js: a castle, a princess in a gown and big story objects. All original drawings,
   built from shared parts and still (no animation). Canvas is 240 x 150 with the ground at y = 140. */

const at = (x, y, body, scale = 1) => `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;
const dots = (points, r, fill) => points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`).join("");
const star = (x, y, s, fill = "#fff7c2") => at(x, y, `<path d="M0-6 1.6-1.6 6 0 1.6 1.6 0 6-1.6 1.6-6 0-1.6-1.6Z" fill="${fill}"/>`, s);
const scene = (ground, body) =>
  `<svg viewBox="0 0 240 150" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><ellipse cx="120" cy="141" rx="118" ry="9" fill="${ground}"/>${body}</svg>`;

const cone = (x, y, w, h) => `<path d="M${x - w} ${y}L${x} ${y - h}L${x + w} ${y}Z"/>`;
const dome = (x, y, w, h) => `<path d="M${x - w + 3} ${y}C${x - w - 5} ${y - h * 0.5} ${x - 3} ${y - h * 0.6} ${x} ${y - h}C${x + 3} ${y - h * 0.6} ${x + w + 5} ${y - h * 0.5} ${x + w - 3} ${y}Z"/>`;

function castle({ wall, shade, roof, door, light = "#fff3b0", top = cone }) {
  return `<g fill="${wall}"><path d="M20 84h80v56H20ZM45 44h30v45H45Z"/></g>
    <path d="M8 62h23v78H8ZM89 62h23v78H89Z" fill="${shade}"/>
    <path d="M31 84v-7h8v7h7v-7h8v7h12v-7h8v7h7v-7h8v7Z" fill="${wall}"/>
    <g fill="${roof}">${top(60, 45, 20, 38)}${top(19.5, 63, 16, 32)}${top(100.5, 63, 16, 32)}</g>
    <path d="M47 140v-22a13 13 0 0 1 26 0v22Z" fill="${door}"/>
    <path d="M55 70v-9a5 5 0 0 1 10 0v9ZM16 88v-7a3.5 3.5 0 0 1 7 0v7ZM97 88v-7a3.5 3.5 0 0 1 7 0v7ZM32 108v-7a3.5 3.5 0 0 1 7 0v7ZM81 108v-7a3.5 3.5 0 0 1 7 0v7Z" fill="${light}"/>`;
}

/* Feet at 0,0 and about 110 tall. `back` is drawn behind her (long hair, cape), `front` over her (scarf). */
function princess({ skin, hair, dress, panel, trim, back = "", front = "", skirt, crown = "#ffd84d" }) {
  const gown = skirt || `<path d="M-7-53C-12-34-36-18-38-1Q0 8 38-1C36-18 12-34 7-53Z" fill="${dress}"/>
    <path d="M0-52C-8-34-15-14-15 2.500Q0 5 15 2.500C15-14 8-34 0-52Z" fill="${panel}"/>
    <path d="M-37-5q6 6 12 2.5 6 5 12 1.5 6 4 13 0 7 4 13 0 6 3.5 12-1.5 6 3.5 12-2.5" fill="none" stroke="${trim}" stroke-width="3" stroke-linecap="round"/>`;
  return `${back}<path d="M-11-66-21-50M11-66 21-50" stroke="${skin}" stroke-width="4.5" stroke-linecap="round"/>${gown}
    <path d="M-10-71Q0-65 10-71L7-51H-7Z" fill="${dress}"/><path d="M-7-52H7" stroke="${trim}" stroke-width="3"/>
    <circle cx="-11" cy="-68" r="5.5" fill="${panel}"/><circle cx="11" cy="-68" r="5.5" fill="${panel}"/>
    <path d="M-3-78h6v9q-3 3-6 0Z" fill="${skin}"/><circle cy="-86" r="12" fill="${skin}"/>
    <path d="M-12.5-84C-14-103 14-103 12.5-84 9-93 2-94 0-95-2-94-9-93-12.5-84Z" fill="${hair}"/>${front}
    <circle cx="-4.5" cy="-85" r="1.7" fill="#2b1b17"/><circle cx="4.5" cy="-85" r="1.7" fill="#2b1b17"/>
    <path d="M-4-80Q0-76.5 4-80" fill="none" stroke="#a83246" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="-7.5" cy="-81" r="2" fill="#ff7d92" opacity=".5"/><circle cx="7.5" cy="-81" r="2" fill="#ff7d92" opacity=".5"/>
    <path d="M-9-96-11-107-5-102 0-111 5-102 11-107 9-96Q0-100-9-96Z" fill="${crown}"/><circle cy="-101" r="1.8" fill="#ff5d8f"/>`;
}

const flake = '<path d="M0-11V11M-9.5-5.5 9.5 5.500M9.5-5.5-9.5 5.500M-3-9 0-6 3-9M-3 9 0 6 3 9" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none"/>';
const fish = (c) => `<path d="M-9 0Q0-8 8 0L15-6V6L8 0Q0 8-9 0Z" fill="${c}"/><circle cx="-4" cy="-1" r="1.3" fill="#123"/>`;
const rose = '<path d="M0 6V40M0 28q-13 0-14-10 12 0 14 10ZM0 34q12 0 13-9-11 0-13 9Z" stroke="#2f9e54" stroke-width="3" fill="#3dbb68"/><circle r="14" fill="#e11d48"/><circle cy="-1" r="9" fill="#fb4d74"/><path d="M-5 0a5 5 0 1 1 6 4M-11 5Q0 15 11 5" fill="none" stroke="#a30f33" stroke-width="2" stroke-linecap="round"/>';
const lantern = '<path d="M-9-12H9L12 10H-12Z" fill="#ffb938"/><path d="M-5-9H5L7 7H-7Z" fill="#fff0a6"/><path d="M-9-12Q0-19 9-12ZM-8 10H8V14H-8Z" fill="#e8772e"/>';
const apple = '<path d="M0-10C-9-18-23-12-21 5-20 18-9 25 0 20 9 25 20 18 21 5 23-12 9-18 0-10Z" fill="#e5192d"/><path d="M0-10Q0-19 5-23" stroke="#6b3d1e" stroke-width="3" fill="none"/><path d="M3-17Q9-28 20-23 15-13 3-17Z" fill="#4cc25a"/><path d="M-14-1Q-14-8-8-9" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/>';
const tree = '<path d="M-4 0V-20H4V0Z" fill="#7a4a24"/><circle cy="-34" r="19" fill="#2f9e54"/><circle cx="-9" cy="-27" r="12" fill="#37b364"/>';
const slipper = '<path d="M-24-16C-12-13-8 1 4 6 13 10 24 9 27 13 28 16 27 17 24 17H6C-5 17-13 9-17-1L-20 17H-24L-24-3C-24-8-27-12-24-16Z" fill="#c9f1ff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M-17-9Q-9 3 3 9" stroke="#fff" stroke-width="2.5" fill="none"/>';
const coach = '<path d="M0-38Q-3-45 4-48" stroke="#3f8f3f" stroke-width="4" fill="none" stroke-linecap="round"/><ellipse cy="-19" rx="27" ry="19" fill="#ff9a2e"/><ellipse cy="-19" rx="15" ry="19" fill="#ffb257"/><path d="M-8-9V-20a8 8 0 0 1 16 0v11Z" fill="#fff3c4"/><g fill="none" stroke="#ffe07a" stroke-width="3"><circle cx="-17" cy="0" r="8"/><circle cx="17" cy="0" r="8"/></g>';
const lamp = '<path d="M-14-4Q-27-13-29-3T-15 8" fill="none" stroke="#e09a16" stroke-width="4"/><path d="M-17-4H11Q22-5 31-14 30 11 4 14H-5Q-17 9-17-4Z" fill="#ffc933"/><path d="M-11-4Q-3-18 6-4ZM-9 14H8L12 21H-13Z" fill="#e09a16"/><circle cx="-3" cy="-14" r="3" fill="#ffc933"/><path d="M31-16q-7-9 1-15t0-14" stroke="#c4b5fd" stroke-width="5" stroke-linecap="round" fill="none"/>';
const carpet = '<path d="M-27 0Q-13-9 0 0T27 0V8Q13 17 0 8T-27 8Z" fill="#c026d3"/><path d="M-22 3Q-11-3 0 4T22 4" stroke="#ffd84d" stroke-width="2.5" fill="none"/><path d="M-27 0v11M27 0v11" stroke="#ffd84d" stroke-width="3" stroke-dasharray="2 1.5"/>';
const pine = '<path d="M-3 0V-10H3V0Z" fill="#7a4a24"/><path d="M-17-8 0-32 17-8ZM-13-24 0-46 13-24Z" fill="#2c8a63"/><path d="M-6-36 0-46 6-36 0-33Z" fill="#fff"/>';
const lodge = '<path d="M0 100 42 20 84 100Z" fill="#8c9bd6"/><path d="M29 45 42 20 55 45 47 41 41 48 36 41Z" fill="#fff"/><path d="M14 92H98V140H14Z" fill="#b8703a"/><path d="M14 104H98M14 116H98M14 128H98" stroke="#955527" stroke-width="2"/><path d="M80 78V58H91V88Z" fill="#8d6a5a"/><path d="M4 96 56 58 108 96Z" fill="#fff"/><path d="M18 96 56 69 94 96Z" fill="#7b3f1d"/><path d="M47 140V116a9 9 0 0 1 18 0v24Z" fill="#1f7a78"/><path d="M22 106H38V121H22ZM74 106H90V121H74Z" fill="#ffe27a"/>';
const sled = '<path d="M-26 0H18Q28 0 27-10" stroke="#8a4b22" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M-16 0V-9M10 0V-9" stroke="#8a4b22" stroke-width="3"/><path d="M-25-14H18V-8H-25Z" fill="#18a7a0"/>';
const fox = '<path d="M12-4Q30-4 27-22 16-20 9-9Z" fill="#f27a2a"/><path d="M27-22Q19-21 17-15L25-13Z" fill="#fff"/><path d="M-9 0Q-11-20 0-22 13-20 13 0Z" fill="#f27a2a"/><path d="M-15-37-11-26-3-31ZM11-37 7-26-1-31Z" fill="#c9551a"/><path d="M-14-30Q-2-36 10-30L-2-15Z" fill="#f27a2a"/><path d="M-9-23-2-15 5-23-2-21Z" fill="#fff"/><circle cx="-6" cy="-26" r="1.5" fill="#222"/><circle cx="2" cy="-26" r="1.5" fill="#222"/><circle cx="-2" cy="-16" r="1.8" fill="#222"/>';

const SCENES = {
  ice: scene("#e8f8ff",
    at(2, 0, `<path d="M4 140 14 84 24 140ZM98 140 109 78 120 140Z" fill="#8fdcff"/>` + castle({ wall: "#c5efff", shade: "#9adcf8", roof: "#5bb8ee", door: "#3f86c9", light: "#fff" })) +
    at(158, 138, princess({ skin: "#b87650", hair: "#33203a", dress: "#5cc8f5", panel: "#e3f8ff", trim: "#fff", crown: "#dff6ff",
      back: '<path d="M-10-68C-34-44-44-18-46 0H46C44-18 34-44 10-68Z" fill="#f4fbff"/><circle cy="-101" r="8" fill="#33203a"/>' })) +
    at(216, 140, '<circle cy="-13" r="14" fill="#fff"/><circle cy="-34" r="10.5" fill="#fff"/><path d="M-8-28H8" stroke="#ef4466" stroke-width="4"/><path d="M0-34 9-32 0-31Z" fill="#ff8a2a"/>' + dots([[-3.5, -37], [3.5, -37], [0, -17], [0, -10]], 1.6, "#223")) +
    at(120, 22, flake) + at(200, 40, flake, 0.8) + at(222, 14, flake, 0.6) + at(98, 12, flake, 0.5)),
  ocean: scene("#f2d58f",
    at(2, 0, castle({ wall: "#ffb3c7", shade: "#ff94b4", roof: "#a96be8", door: "#6d3fb0", top: dome })) +
    '<path d="M118 140q-6-14 1-24t0-20M232 140q7-13 0-25t1-20" stroke="#37c98b" stroke-width="5" fill="none" stroke-linecap="round"/>' +
    at(162, 134, princess({ skin: "#8d5a3b", hair: "#3b5bdb", dress: "#ff7eb0", panel: "#ffc2da", trim: "#ffd84d",
      back: '<path d="M-12-92C-30-76-16-62-27-42-12-46-8-60 0-64 8-60 12-46 27-42 16-62 30-76 12-92Z" fill="#3b5bdb"/>',
      skirt: '<path d="M-7-53C-19-34-14-16 4-9 12-6 17-9 19-14L38-19Q35-6 26-3 34 3 32 13 20 11 15 3-22 6-26-24-26-42-7-53H7Q14-40 5-27-6-15 4-9Z" fill="#22cdb0"/><path d="M-15-34q6 5 11 0 5 4 9-1M-19-23q6 5 11 0 4 3 7 0M-14-12q5 4 9 0" stroke="#b5fff0" stroke-width="2" fill="none"/>' })) +
    at(212, 126, '<path d="M0 13C-17 7-23-6-17-13-13-19-8-16-7-13-6-21 6-21 7-13 8-16 13-19 17-13 23-6 17 7 0 13Z" fill="#ffe1a8"/><path d="M0 12V-16M0 12-10-13M0 12 10-13" stroke="#e89a5b" stroke-width="2"/>') +
    at(132, 40, fish("#ffa62b")) + at(210, 58, fish("#ffe14d"), 0.9) + dots([[124, 70], [129, 60], [196, 30], [203, 20], [226, 82]], 3, "#c9fbff")),
  rose: scene("#4f9a50",
    at(2, 0, castle({ wall: "#f3d9a4", shade: "#e2bd7d", roof: "#c2264f", door: "#7b2d3f" })) +
    at(162, 138, princess({ skin: "#6f4430", hair: "#1f1418", dress: "#ffc928", panel: "#ffe58a", trim: "#fff6cf",
      back: dots([[-13, -90], [13, -90], [-16, -80], [16, -80], [-13, -71], [13, -71], [0, -98]], 8, "#1f1418") })) +
    at(216, 98, rose) + at(127, 116, rose, 0.6) + star(120, 22, 1.4) + star(206, 40, 1.2) + star(226, 22, 1)),
  slipper: scene("#7c9be8",
    at(2, 0, castle({ wall: "#eef3ff", shade: "#cfdcff", roof: "#4b7bec", door: "#5a4bb0" }) + '<circle cx="60" cy="98" r="9" fill="#fff" stroke="#ffd84d" stroke-width="3"/><path d="M60 98V92M60 98H64" stroke="#334" stroke-width="2"/>') +
    at(146, 138, princess({ skin: "#f0bd98", hair: "#a33b1f", dress: "#5fa8ff", panel: "#d3e9ff", trim: "#fff",
      back: '<circle cy="-103" r="9" fill="#a33b1f"/>' })) +
    at(209, 135, coach) + at(206, 58, slipper) + star(180, 30, 1.6) + star(230, 34, 1.3) + star(118, 18, 1.2)),
  lantern: scene("#5da35a",
    '<path d="M38 140 42 58H78L82 140Z" fill="#d9c7ee"/><path d="M33 40H87V62H33Z" fill="#eee2fb"/><path d="M25 42 60 2 95 42Z" fill="#8b4fd9"/><path d="M52 58V50a8 8 0 0 1 16 0v8Z" fill="#fff3b0"/><path d="M44 120q8-8 6-20t9-18 2-18" stroke="#3aa655" stroke-width="4" fill="none"/>' + dots([[47, 114], [50, 98], [59, 82], [61, 68]], 4, "#ff8fc0") +
    at(16, 140, tree, 0.7) + at(104, 140, tree, 0.6) +
    at(156, 138, princess({ skin: "#d59a6d", hair: "#5b2e16", dress: "#a65be8", panel: "#e3c4ff", trim: "#ffd1ec",
      back: '<path d="M8-94C34-84 26-60 33-40S28-10 40 0" stroke="#5b2e16" stroke-width="11" fill="none" stroke-linecap="round"/>' + dots([[27, -72], [31, -52], [32, -34], [31, -17]], 4, "#ff8fc0") })) +
    at(120, 30, lantern) + at(208, 34, lantern, 1.3) + at(226, 84, lantern, 0.8) + at(182, 16, lantern, 0.7)),
  apple: scene("#3f9150",
    at(2, 0, castle({ wall: "#f4e6cf", shade: "#e2cba6", roof: "#3a6fd0", door: "#8a4b22" })) + at(12, 141, tree, 0.8) + at(121, 141, tree, 0.8) +
    at(162, 138, princess({ skin: "#f3c5a4", hair: "#b5521b", dress: "#d9223d", panel: "#ffe08a", trim: "#fff",
      back: '<path d="M-12-92C-26-80-16-66-24-52-14-52-10-60 0-62 10-60 14-52 24-52 16-66 26-80 12-92Z" fill="#b5521b"/>' })) +
    at(214, 112, apple, 1.05) + at(204, 44, '<path d="M-12 2Q-4-9 7-3L13-5 9 2Q3 10-5 6L-14 9Z" fill="#59b8ff"/><path d="M-4 1Q2-14 9-13 7-3 1 3Z" fill="#a5dbff"/><circle cx="6.5" cy="-1.5" r="1.3" fill="#123"/>', 1.2)),
  mountain: scene("#eef6ff",
    at(2, 0, lodge) + at(118, 140, pine, 0.9) +
    at(158, 138, princess({ skin: "#c98a5e", hair: "#17171f", dress: "#148f86", panel: "#ffd166", trim: "#fff", crown: "#ffb03b",
      back: '<path d="M-13-92Q-19-74-12-71H12Q19-74 13-92Z" fill="#17171f"/>',
      front: '<path d="M-11-73Q0-67 11-73L10-67Q0-61-10-67Z" fill="#ff7a59"/><path d="M5-67 11-47 4-48 1-65Z" fill="#ff7a59"/>' })) +
    at(208, 139, sled) + at(206, 126, fox, 0.95) + at(200, 34, flake, 0.6) + at(224, 58, flake, 0.5) + at(124, 28, flake, 0.6)),
  lamp: scene("#e9b562",
    at(2, 0, castle({ wall: "#ffe3b0", shade: "#f7c77e", roof: "#19b5b0", door: "#8a3fb5", top: dome })) + '<path d="M118 22a13 13 0 1 0 12 18 11 11 0 0 1-12-18Z" fill="#fff3b0"/>' +
    at(158, 138, princess({ skin: "#a86b43", hair: "#2a1a1f", dress: "#ff8a3d", panel: "#ffd08a", trim: "#ffe9a8",
      back: '<path d="M-12-94C-32-70-26-34-34-8H34C26-34 32-70 12-94Z" fill="#f05c9c" opacity=".9"/>' })) +
    at(209, 124, lamp, 0.72) + at(204, 42, carpet) + star(182, 20, 1.3) + star(228, 18, 1.1) + star(146, 12, 1)),
};

export { SCENES };
