# Routine picture design principles

Rules for the 3D pictures on the routine chart. The audience is a young child who can't read: the picture is the label.

## The idea

**One soft clay toy per card, doing the chore.** The chart shows no captions, so if a picture needs explaining, it isn't finished.

## Look

1. **One subject, at most one helper.** Tooth + brush, hair + comb, bowl + spoon. Anything else must earn its place.
2. **Read it by its outline.** It should be recognizable as a plain silhouette at card size (about 270 × 170 px). Exaggerate the telling part, such as the tooth's roots or the shoe's toe cap.
3. **Smooth and chunky.** Shapes melt into each other like clay. No hard edges, visible seams, wires or thin straps. Trim thinner than about 0.04 units turns to noise.
4. **Few, bold details.** Three big ones beat ten small ones. Leave out stitching, texture and lettering.
5. **Clean toy colors.** Use the shared palette `C` in `js/routine-kit.js`: one main color, white or cream, and one accent. Yellow is the usual accent (stars, bows). It must stand out on both the orange morning and the blue bedtime panel.
6. **Soft clay, not plastic.** The default finish is nearly matte. Use `matte` for fur, towels, paper and foam, and `glossy` for eyes. Only water, glass and bubbles are shinier. `sculpt()` adds shallow hand-pressed dents by itself; don't add fingerprints or other fine marks, which turn to noise at card size.
7. **Faces are optional and always the same.** Use `face()`: glossy eyes, rosy cheeks, small smile. Never sad, scared or scolding. The one exception is the sunscreen sun: it's what the chore protects from, so it may be cartoon-grumpy, never scary, and it smiles once the step is done. The tooth starts with a cavity and dirt, but still smiles. Best on the thing being cared for; skip it on clothes, the potty and furniture.
8. **No stand and no background.** The stage adds a soft floor shadow, the light and the camera. A model never brings its own.
9. **Original designs only.** No film or brand characters, logos or recognizable costumes.

## Movement

1. **Act out the chore.** The brush scrubs, the spoon scoops, the page turns. Don't just spin or bounce the object.
2. **One short show, then stillness.** It lasts 2.8 seconds, plays when the page opens or the card is tapped, and never loops.
3. **Start and end in the same pose.** `tick(0)` and `tick(1)` must match exactly, and that resting pose must already tell the story.
4. **Give it weight.** Ease in and out. The stage adds the crouch before and the wobble after, so don't add your own.
5. **Stay on the card.** Keep jumps under about 0.9 units; the camera eases back a little to make room.
6. **Calm, not frantic.** No flashing. The star burst belongs to finishing a step, not to the model.

## iPad budget

- Nothing is drawn while the chart is still.
- About 75k triangles and 12 separate parts per model after fusing (`routine-bake.js`). The shoes (96k) and breakfast (17 parts) are over; don't use them as the yardstick.
- Under about 0.3 s to build on a Mac. Raise `detail` only where an edge looks ragged, usually on thin, wide shapes.
- All 12 pictures together stay under 33 ms a frame. They took about 16 ms on a Mac in December 2026; not measured on the iPad.
- No image files, downloaded models, bloom, blur or other full-screen effects.

## Adding a picture

1. Add the step in `hub/app/routine_service.py`. The part of its id after `m-` or `b-` picks the model, so both routines can share one. To give one step its own version, add its full id to `MODELS`, like `b-milk`.
2. Write a maker in its own file, `js/pictures/<step>.js`, that returns `{ group, tick(p) }`, and add it to `MODELS` in `js/routine-models.js`.
3. Build it from `clay([...forms], color, { k, cut, detail })`. `k` is how far shapes melt together; `cut` carves out. Reuse `star`, `bow`, `face` and `bubbles`.
4. Keep it centered, 1.4–2.6 units tall and under 3.3 wide at rest. The tests reject anything outside 1–3 tall or 4 wide.
5. Keep the step's emoji: it shows while the picture builds and on devices without 3D.
6. Look at it with `scripts/preview.py`: `/pictures?ids=m-<step>&at=0,0.2,0.4,0.7`.
7. Run `./scripts/test-mac.sh test_routine` with Node installed, or the picture checks are skipped.

## Before calling it done

- [ ] Someone who hasn't seen it can name the chore from the picture alone (the chart shows no captions).
- [ ] Looks right on both panel colors, with the iPad sideways and upright.
- [ ] Nothing is cut off at rest or mid-show (check around 20%, 40% and 70%).
- [ ] Edges are smooth when enlarged, and nothing pokes through or floats by accident.
- [ ] It looks like it came from the same toy box as its neighbors.
