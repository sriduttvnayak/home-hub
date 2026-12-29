/* The paper cutout pictures, one file each in paper/; their shared parts are in routine-paper.js. */
import potty from "./paper/potty.js";
import teeth from "./paper/teeth.js";
import hair from "./paper/hair.js";
import dressed from "./paper/dressed.js";
import breakfast from "./paper/breakfast.js";
import dinner from "./paper/dinner.js";
import milk from "./paper/milk.js";
import sunscreen from "./paper/sunscreen.js";
import shoes from "./paper/shoes.js";
import toys from "./paper/toys.js";
import bath from "./paper/bath.js";
import pajamas from "./paper/pajamas.js";
import story from "./paper/story.js";

const MODELS = { potty, teeth, hair, dressed, breakfast, dinner, milk, sunscreen, shoes, toys, bath, pajamas, story,
  "b-milk": () => milk("#33333f", true), // a black and white cow; the white rim keeps the eye visible on its patch
};

export { MODELS };
