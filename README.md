# Camera Share / Print

Repository: https://github.com/Json-Files/nosyaj-camera-share-print (main branch).

Android app scaffold for the PRO 3 / PRO 3L core workflow:

Open app > open camera > capture > preview > Share or Print > Android system interface.

## Core workflow

- User: students who need to send or print photos of non-sensitive documents.
- Input: one or more captured photos. All captures are saved in one folder (`cache/captures` in the app). Share and Print are enabled only when a photo exists.
- Invalid case: cancel the capture before a photo is taken. The app shows "No photo captured." and keeps the pages already in the folder. A custom paper size outside 25 to 2000 mm shows an error and Print all stays disabled.
- Output: the Android share sheet for one photo, or the print interface with a generated PDF. In bulk print, each photo is one page.
- Sample data: photos of the emulator camera test scene (synthetic, non-sensitive).

## Print options

- Paper size: A4, Letter, Legal, A5, A3, Tabloid, or Custom (width and height in mm).
- Scale:
  - Fit to page: show the whole photo, keep the aspect ratio, center it.
  - Fill page: fill the page and cut the edges.
  - Actual size (96 DPI): 1 image pixel = 1/96 inch. Overflow is cut by the page edge.
- Landscape photos use a landscape page. Each photo is one PDF page.
- The photo's EXIF rotation tag is applied before printing, so phone photos print upright and the landscape check uses the rotated image size.
- The paper setting is remembered in `localStorage`.

## Screens

- Home: Open camera, plus a Pages button when the folder has photos.
- Capture: take one photo or cancel.
- Preview: the new photo is saved in the folder. Capture next, Share, Print this page, View pages, or Remove page.
- Pages: thumbnails of the folder, Capture more, Clear folder, print settings, and Print all.

## Structure

- `src/capture.ts` - state types, paper sizes, fit modes, paper validation, the native bridge adapter.
- `src/main.ts` - Home, Capture, Preview and Pages screens.
- `src/style.css` - Tailwind CSS 4 + daisyUI 5.
- `vite.config.ts` - Vite with the Tailwind plugin.
- `src-tauri/` - Tauri 2 shell configuration.
- `src-tauri/gen/android/` - generated Android project with the native code:
  - `MainActivity.kt` - adds the `NosyajNative` bridge to the WebView.
  - `NativeBridge` class in `MainActivity.kt` - camera capture, share sheet, batch print and file cleanup.

The Android app uses the system camera app with `ACTION_IMAGE_CAPTURE`, stores photos in the app cache folder, and shares them through the existing `FileProvider`. Print uses `PrintManager` and draws each photo on its own PDF page with `PdfDocument`.

## Requirements

- Node.js
- Rust with Android targets
- Java 17
- Android SDK with NDK (tested with NDK 27.0.12077973)
- Android device or emulator with a camera and a share target

Set `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` before building.

## Run the frontend (browser)

```
npm install
npm run dev
```

Open http://127.0.0.1:1421. In a browser, Capture opens a sample image file. Share and Print need the Android build.

## Build the Android app

```
npm install
npm run tauri -- android build --debug --apk --target aarch64
```

The APK is in `src-tauri/gen/android/app/build/outputs/apk/`.

## Install and run

```
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

1. Open Camera Share / Print and tap Open camera.
2. Take a photo of a fictional sample document. Check that Preview shows it and it is saved in the folder.
3. Tap Capture next and take a second photo.
4. Tap View pages. Check the thumbnails and the page count.
5. Pick a paper size, a scale, and tap Print all. Check the print preview shows one page per photo.
6. Go back to Preview and tap Share.
7. Open the camera and tap Cancel. Check that the app shows "No photo captured."

## Tested on the emulator

Android 15 emulator (test35), December 30 and 31, 2026.

- Captured 3 photos into one folder; Pages showed 3 thumbnails.
- Custom 100 x 150 mm paper: the Android print preview opened with one page per photo. Earlier saved PDF checks: the app PDF was 283 x 425 pt; Fit drew 283 x 377 pt centered; Fill drew the full 283 x 425 pt page; Actual size drew 1044 x 1392 pt (0.75 pt per pixel).
- EXIF rotation (December 31 build): a test photo with EXIF Orientation 6 (raw 1856 x 1392) now prints upright on a portrait page; the saved PDF page image was 1392 x 1856. A landscape photo (raw 1000 x 1392, EXIF Orientation 8) got a landscape page; the saved PDF page image was 1392 x 1000. The emulator camera writes Orientation 1, so these two test photos were put in the app folder with a desktop tool for the check.
- Custom width 5 mm: error shows and Print all is disabled.
- Cancel capture shows "No photo captured.". Share opens the Android chooser. Clear folder deletes the batch files.
- Not yet tested: a real printer and a real device.

## Limits

- No OCR, cloud storage, accounts or iOS support.
- Captured photos stay in the app cache folder. Use Remove page or Clear folder to delete them. Files from an earlier session stay in the cache folder, but are not listed in the new session.
