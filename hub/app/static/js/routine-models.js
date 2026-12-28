/* Which style the routine pictures are drawn in. Each style is a table of makers by step id without its routine prefix, so
   "m-teeth" and "b-teeth" share one picture; a full id such as "b-milk" gives one step its own.
   Each maker returns { group, shows, tick(p, done, justDone, show) }: p runs 0..1 through one short show, and 0 and 1 are the
   same resting pose. `done` is whether the step is finished, `justDone` whether this show is for finishing it; most ignore both.
   `show` picks one of `shows` different animations; the low-poly backups have one and leave `shows` out. */
const STYLE = "paper"; // or "lowpoly"
const STYLES = { paper: () => import("./routine-paper-models.js"), lowpoly: () => import("./routine-lowpoly.js") };

/** The makers of the chosen style. Low-poly steps in for all of them if paper cannot load, and through `backup` for a single one that fails. */
async function loadArt(style = STYLE) {
  const backup = async () => (await STYLES.lowpoly()).MODELS;
  try {
    return { MODELS: (await STYLES[style]()).MODELS, backup };
  } catch (err) {
    console.warn(`The ${style} pictures did not load, using low-poly`, err);
    return { MODELS: await backup(), backup };
  }
}

export { loadArt };
