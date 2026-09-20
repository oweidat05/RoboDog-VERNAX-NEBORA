# RoboDog 8DOF RCXAZ — Refined V2

This is the corrected package made from the FreeCAD screenshot feedback and the silver/black reference concept.

## The two master assemblies
- `RoboDog_8DOF_RCXAZ_REFINED_V2_CLOSED.step` — normal assembled robot with the sliding cover closed.
- `RoboDog_8DOF_RCXAZ_REFINED_V2_OPEN.step` — same robot with the cover translated 300 mm toward the REAR. It remains on the same rail height; it does **not** lift.

Open either STEP directly in FreeCAD. No macro placement math is used. The placements are already stored inside the structured STEP.

## Orientation is now fixed
- FRONT = **-X** = camera end = left end in the reference side view.
- REAR = **+X** = ESP32-S3 antenna/rear exhaust end = right end in the reference side view.
- LEFT = -Y, RIGHT = +Y, UP = +Z.

## What changed from the version in your screenshot
- All four legs were rebuilt from one mirrored 8-DOF kinematic layout. The front and rear pairs now use the same crouched geometry rather than mixed placements.
- Upper legs are broader and lower legs are slimmer, closer to the reference image.
- The body master is now a **continuous closed faceted shell** around the front/rear/side corners, so the large circled gaps are removed.
- Camera and camera antenna are on the front (-X); main ESP32-S3 antenna is on the rear (+X).
- Five diagonal ventilation openings remain on each long side.
- The black central top cover is a true rearward sliding drawer panel.

## Fabrication files
`DXF_CNC_2mm/` contains 24 flat profiles. `STEP_PARTS/` contains the matching 3D part files. `CNC_cut_list.csv` gives quantities.

The master assembly intentionally uses a continuous reference shell so FreeCAD shows the body closed with no visual gaps. The DXFs are the panelized 2 mm fabrication set corresponding to that exterior. A fabrication shop should still perform a physical fit check before committing to a full batch.

## RCXAZ servo check required
The supplied picture establishes the approximate 55 × 20 × 39 mm envelope but not a trustworthy mounting-ear center pattern or exact spline specification for the actual 14.5 kg.cm version. The servo cradles therefore use slots. Measure/test one real servo before cutting all 8 mounts.
