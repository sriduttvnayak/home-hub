# Routine picture design principles

Rules for the 3D pictures on the routine chart. The audience is a young child who can't read: the picture is the label.

## The idea

**One paper cutout per card, doing the chore.** The chart shows no captions, so if a picture needs explaining, it isn't finished.

## Look

1. **One subject, at most one helper.** Tooth + brush, hair + comb, bowl + spoon. Anything else must earn its place.
2. **Read it by its outline.** It should be recognizable as a plain silhouette at card size (about 270 × 170 px). Exaggerate the telling part, such as the tooth's roots or the shoe's toe cap.
3. **Smooth and chunky.** Simple outlines with generous curves. Strips thinner than about 0.04 units turn to noise.
4. **Few, bold details.** Three big ones beat ten small ones. Leave out stitching, texture and lettering.
5. **Clean toy colors.** Use the shared palette `C` in `js/routine-basics.js`: one main color, white or cream, and one accent. Yellow is the usual accent (stars, bows). It must stand out on both the orange morning and the blue bedtime panel.
6. **Flat card in layers.** Every part is one matte color. Shade with a second, darker or lighter piece, not with gradients or texture. Lay pieces about 0.05 apart, so each casts a soft shadow on the one behind; parts that move in front stay within about 0.35, or their shadow turns into a gray patch.
7. **Faces are optional and always the same.** Use `face()`: big dark eyes, rosy cheeks, small smile. Never scared or scolding. Two may start out unhappy, because finishing the step cheers them up: the grumpy sunscreen sun and the sad, dirty tooth. Keep it gentle, never scary. Best on the thing being cared for; skip it on clothes, the potty and furniture.
8. **No stand and no background.** The stage adds a soft floor shadow, the light and the camera. A model never brings its own.
9. **Original designs only.** No film or brand characters, logos or recognizable costumes.

## Movement

1. **Act out the chore.** The brush scrubs, the spoon scoops, the page turns. Don't just spin or bounce the object.
2. **One short show, then stillness.** It lasts 2.8 seconds, plays when the page opens or a tap finishes the step, and never loops.
3. **Start and end in the same pose.** `tick(0)` and `tick(1)` must match exactly, and that resting pose must already tell the story.
4. **Give it weight.** Ease in and out. The stage adds the crouch before and the wobble after, so don't add your own.
5. **Stay on the card.** Keep jumps under about 0.9 units; the camera eases back a little to make room.
6. **Six shows per picture.** The first is the clearest and plays when the page opens; finishing a step plays any of the six, never the same twice in a row. Each one needs its own idea, not a faster version of another. The low-poly backups keep one.
7. **Calm, not frantic.** No flashing. The star burst belongs to finishing a step, not to the model.

## iPad budget

- Nothing is drawn while the chart is still.
- Paper: under 6k triangles and 20 separate parts per picture after fusing (`routine-bake.js`), and under 0.1 s to build on a Mac. In December 2026 the slowest took about 0.09 s, and drawing took about 3 ms per picture; not measured on the iPad.
- Low-poly backup: under 0.25 s to build, about 8 ms to draw.
- No image files, downloaded models, bloom, blur or other full-screen effects.

## The backup

If a paper picture fails, its low-poly version takes its place; if that fails too, the emoji stays. To switch the whole chart, set `STYLE` in `js/routine-models.js` to `"lowpoly"`. The low-poly versions are made automatically from the clay models in `js/pictures/`, so a picture needs a clay model there to have a backup.

## Adding a picture

1. Add the step in `hub/app/routine_service.py`. The part of its id after `m-` or `b-` picks the picture, so both routines can share one. To give one step its own version, add its full id to `MODELS`, like `b-milk`.
2. Write a maker in its own file, `js/paper/<step>.js`, that ends in `return shows(group, [six functions of p])`. `shows()` puts every piece back before each frame, so a show only adds its own moves and fades them out by the end. Add it to `MODELS` in `js/routine-paper-models.js`. Do the same for its backup: a clay model in `js/pictures/`, built with `clay([...forms], color, { k, cut, detail })`, listed in `js/routine-lowpoly.js`.
3. Cut it from outlines: `cut(smooth(points), color, z)`. `mirror` completes a right half; `oval`, `box`, `strip`, `arc` and `starry` make the common shapes. Reuse `star`, `bow`, `face` and `bubbles`.
4. Keep it centered, 1.4–2.6 units tall and under 3.3 wide at rest. The tests reject anything outside 1–3 tall or 4 wide.
5. Keep the step's emoji: it shows while the picture builds and on devices without 3D.
6. Look at it with `scripts/preview.py`: `/pictures?ids=m-<step>&at=0,0.2,0.4,0.7`; add `&show=all` for all six shows and `&style=lowpoly` for the backup.
7. Run `./scripts/test-mac.sh test_routine` with Node installed, or the picture checks are skipped.

## Before calling it done

- [ ] Someone who hasn't seen it can name the chore from the picture alone (the chart shows no captions).
- [ ] Looks right on both panel colors, with the iPad sideways and upright.
- [ ] Nothing is cut off at rest or mid-show (check around 20%, 40% and 70%).
- [ ] Edges are smooth when enlarged, and nothing pokes through or floats by accident.
- [ ] It looks like it came from the same set as its neighbors.
