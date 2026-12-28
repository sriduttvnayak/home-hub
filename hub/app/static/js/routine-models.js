/* Which 3D picture each routine step uses. The pictures live in pictures/, one file each; their shared parts are in routine-kit.js.
   Each maker returns { group, tick(p, done, justDone) }: p runs 0..1 through one short show, and 0 and 1 are the same resting pose.
   Most ignore the other two: `done` is whether the step is finished, `justDone` whether this show is for finishing it. */
import potty from "./pictures/potty.js";
import teeth from "./pictures/teeth.js";
import combHair from "./pictures/hair.js";
import dress from "./pictures/dressed.js";
import breakfast from "./pictures/breakfast.js";
import milk from "./pictures/milk.js";
import sunscreen from "./pictures/sunscreen.js";
import shoes from "./pictures/shoes.js";
import toys from "./pictures/toys.js";
import bath from "./pictures/bath.js";
import pajamas from "./pictures/pajamas.js";
import story from "./pictures/story.js";

/** By step id without its routine prefix, so "m-teeth" and "b-teeth" share one model; a full id gives one step its own. */
const MODELS = { potty, teeth, hair: combHair, dressed: dress, breakfast, milk, sunscreen, shoes, toys, bath, pajamas, story,
  "b-milk": () => milk("#26262e", [-0.2]), // a black and white cow; the white rim keeps the eye visible on its patch
};

export { MODELS };
