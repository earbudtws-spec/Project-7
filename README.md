# FormForge

An offline 3D design app for Android 10 and newer. Build models from simple shapes, cut holes, group them and export for 3D printing. Original code and artwork; the idea of shape-and-hole modelling is inspired by beginner CAD tools such as Tinkercad. Not affiliated with Autodesk.

## Get the APK
Open **Releases** on the right of this page and download `FormForge.apk` on your phone. Android will ask you to allow installs from your browser.

On Android 10, keep **Android System WebView** (or Chrome) updated from the Play Store. The 2019 factory version cannot run the editor.

## What it does
- 17 shapes, including 3D text, gears, screw bolts and nuts
- Holes, group, intersect, bundle; grouped parts keep their own colours
- Move, rotate and resize by touch or by typing exact numbers
- Align, mirror, drop, duplicate-and-repeat, line and circle patterns
- Import STL/OBJ; export STL, 3MF (colours), OBJ or a picture
- Several designs with auto-save, project files, undo/redo, dark mode

## Touch controls
- One finger on empty space: orbit. Two fingers: pan and zoom.
- Tap a shape to select it, then drag it to slide it across the floor.
- **Multi** selects several shapes.

## Roadmap
Sketch and extrude, revolve, place on any face, measure tool, AR preview, physics playground, block coding.

## Develop
`npm ci`, `npm test`, `npm run build`. The engine and editor are in `web/`, the Android shell in `android/`. GitHub Actions builds the APK, launches it on an Android 10 emulator and runs the editor on an Android 13 emulator.

## Signing
Builds use a debug key cached by GitHub Actions. If that cache expires, a new APK will not install over the old one. Save your project files first, and set up a permanent key before sharing widely.

The bundled font is DejaVu Sans Bold (see `fonts/`).
