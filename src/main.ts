import "./style.css";
import {
  FIT_MODES,
  MAX_PAPER_MM,
  MIN_PAPER_MM,
  PAPER_SIZES,
  getNativeBridge,
  loadPaper,
  resolvePaper,
  savePaper,
  type CapturedImage,
  type CaptureState,
  type FitMode,
  type PaperSettings,
  type PaperSizeKey,
  type Screen,
} from "./capture";

const app = document.querySelector<HTMLElement>("#app")!;

let screen: Screen = "home";
let state: CaptureState = "idle";
let batch: CapturedImage[] = [];
let current: CapturedImage | null = null;
let message = "";
let messageIsError = false;
let paper: PaperSettings = loadPaper();
let fallbackInput: HTMLInputElement | null = null;

const ICON_CAMERA = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/></svg>`;
const ICON_CAMERA_BIG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="52" height="52" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/></svg>`;
const ICON_SHARE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98"/><path d="m15.41 6.51-6.82 3.98"/></svg>`;
const ICON_PRINT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>`;

function render() {
  if (screen === "home") app.innerHTML = homeScreen();
  else if (screen === "capture") app.innerHTML = captureScreen();
  else if (screen === "preview") app.innerHTML = previewScreen();
  else app.innerHTML = pagesScreen();

  app.querySelector("#open-camera")?.addEventListener("click", openCamera);
  app.querySelector("#capture-next")?.addEventListener("click", openCamera);
  app.querySelector("#view-pages")?.addEventListener("click", goToPages);
  app.querySelector("#capture-photo")?.addEventListener("click", capturePhoto);
  app.querySelector("#cancel-capture")?.addEventListener("click", cancelCapture);
  app.querySelector("#share")?.addEventListener("click", shareCurrent);
  app.querySelector("#print-current")?.addEventListener("click", printCurrent);
  app.querySelector("#remove-current")?.addEventListener("click", removeCurrent);
  app.querySelector("#print-all")?.addEventListener("click", printAll);
  app.querySelector("#clear-all")?.addEventListener("click", clearAll);

  const paperSelect = app.querySelector<HTMLSelectElement>("#paper-size");
  paperSelect?.addEventListener("change", () => {
    paper = { ...paper, paperSize: paperSelect.value as PaperSizeKey };
    savePaper(paper);
    message = "";
    render();
  });
  app.querySelector<HTMLInputElement>("#paper-width")?.addEventListener("input", (event) => {
    paper = { ...paper, customWidthMm: (event.target as HTMLInputElement).valueAsNumber };
    savePaper(paper);
    updatePaperState();
  });
  app.querySelector<HTMLInputElement>("#paper-height")?.addEventListener("input", (event) => {
    paper = { ...paper, customHeightMm: (event.target as HTMLInputElement).valueAsNumber };
    savePaper(paper);
    updatePaperState();
  });
  const fitSelect = app.querySelector<HTMLSelectElement>("#fit-mode");
  fitSelect?.addEventListener("change", () => {
    paper = { ...paper, fit: fitSelect.value as FitMode };
    savePaper(paper);
  });

  const input = app.querySelector<HTMLInputElement>("#camera-input");
  if (input) {
    fallbackInput = input;
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const captured: CapturedImage = {
          dataUrl: String(reader.result),
          fileName: file.name || "capture.jpg",
          mimeType: file.type || "image/jpeg",
        };
        addPage(captured);
      };
      reader.readAsDataURL(file);
    });
  }
}

function header(title: string, hint: string): string {
  return `
    <header class="mb-5 flex items-start gap-3">
      <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-content shadow-lg shadow-primary/25">
        ${ICON_CAMERA}
      </div>
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <h1 class="text-2xl font-bold tracking-tight">${title}</h1>
          <span class="badge badge-ghost badge-sm">Nosyaj</span>
        </div>
        <p class="text-sm text-base-content/60 mt-0.5">${hint}</p>
      </div>
    </header>
  `;
}

function statusLine(): string {
  const cls = messageIsError ? "text-error font-medium" : "text-base-content/60";
  return `<p class="status text-sm ${cls} min-h-5 mt-3 text-center" role="status">${escapeHtml(message)}</p>`;
}

function pagesBadge(): string {
  if (batch.length === 0) return "";
  return `<span class="badge badge-primary badge-sm">${batch.length} ${batch.length === 1 ? "page" : "pages"} in folder</span>`;
}

function homeScreen(): string {
  return `
    ${header("Camera Share / Print", "Capture document photos into one folder, then share or print.")}
    <section class="rounded-3xl border border-base-200 bg-base-100 p-5 shadow-lg shadow-base-300/20">
      <div class="flex flex-col items-center gap-2 rounded-2xl bg-gradient-to-br from-indigo-50 to-sky-100 py-8 text-primary">
        ${ICON_CAMERA_BIG}
        <p class="text-sm font-medium">Capture a document</p>
      </div>
      <p class="mt-4 text-center text-sm text-base-content/65">Each capture is saved in the same folder. Share one photo or print all pages at once.</p>
      <button id="open-camera" class="btn btn-primary btn-lg mt-4 w-full rounded-2xl shadow-md shadow-primary/25">Open camera</button>
      ${batch.length > 0 ? `<button id="view-pages" class="btn btn-outline mt-2 w-full rounded-2xl">Pages (${batch.length})</button>` : ""}
      <div class="mt-5 grid grid-cols-3 gap-2 text-center text-xs text-base-content/55">
        <div class="rounded-xl bg-base-200/70 px-2 py-2"><span class="block font-semibold text-base-content/80">1</span>Capture</div>
        <div class="rounded-xl bg-base-200/70 px-2 py-2"><span class="block font-semibold text-base-content/80">2</span>Organize</div>
        <div class="rounded-xl bg-base-200/70 px-2 py-2"><span class="block font-semibold text-base-content/80">3</span>Share or Print</div>
      </div>
      ${statusLine()}
    </section>
  `;
}

function captureScreen(): string {
  const native = getNativeBridge();
  return `
    ${header("Capture", "Point at the document and take one photo.")}
    <section class="rounded-3xl border border-base-200 bg-base-100 p-5 shadow-lg shadow-base-300/20">
      <div class="flex h-56 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-base-300 bg-base-200/40 text-base-content/50">
        ${ICON_CAMERA_BIG}
        <span class="text-sm">Camera view</span>
      </div>
      <input id="camera-input" type="file" accept="image/*" capture="environment" hidden />
      ${native ? "" : `<p class="mt-2 text-xs text-base-content/60">Browser preview: the button opens a sample image file.</p>`}
      <div class="mt-4 flex gap-2">
        <button id="capture-photo" class="btn btn-primary btn-lg flex-1 rounded-2xl shadow-md shadow-primary/25">Capture</button>
        <button id="cancel-capture" class="btn btn-ghost btn-lg rounded-2xl">Cancel</button>
      </div>
      ${statusLine()}
    </section>
  `;
}

function previewScreen(): string {
  const enabled = current !== null;
  const src = current ? escapeHtml(current.dataUrl) : "";
  const pageNumber = batch.findIndex((item) => item.fileName === current?.fileName) + 1;
  return `
    ${header("Preview", "The photo is saved in the folder. Capture more pages or print now.")}
    <section class="rounded-3xl border border-base-200 bg-base-100 p-5 shadow-lg shadow-base-300/20">
      ${
        enabled
          ? `<div class="relative">
               <img class="block max-h-72 w-full rounded-2xl border border-base-200 bg-base-200 object-contain" src="${src}" alt="Captured document preview" />
               <span class="badge badge-neutral badge-sm absolute top-2 left-2">Page ${pageNumber} of ${batch.length}</span>
             </div>`
          : `<p class="text-error">No photo captured.</p>`
      }
      ${enabled ? `<div class="mt-2 flex justify-end">${pagesBadge()}</div>` : ""}
      <button id="capture-next" class="btn btn-primary btn-lg mt-4 w-full rounded-2xl shadow-md shadow-primary/25">Capture next</button>
      <div class="mt-2 grid grid-cols-2 gap-2">
        <button id="share" class="btn rounded-2xl" ${enabled ? "" : "disabled"}>${ICON_SHARE} Share</button>
        <button id="print-current" class="btn rounded-2xl" ${enabled ? "" : "disabled"}>${ICON_PRINT} Print page</button>
      </div>
      <div class="mt-3 flex flex-wrap justify-center gap-2">
        ${batch.length > 1 ? `<button id="view-pages" class="btn btn-ghost btn-sm rounded-xl">View pages</button>` : ""}
        <button id="remove-current" class="btn btn-ghost btn-sm rounded-xl text-error" ${enabled ? "" : "disabled"}>Remove page</button>
      </div>
      ${statusLine()}
    </section>
  `;
}

function pagesScreen(): string {
  const thumbs = batch
    .map(
      (item, index) => `
      <figure class="relative overflow-hidden rounded-xl border border-base-200 bg-base-200">
        <img class="h-24 w-full object-cover" src="${escapeHtml(item.dataUrl)}" alt="Page ${index + 1}" />
        <figcaption class="badge badge-neutral badge-sm absolute top-1 left-1">${index + 1}</figcaption>
      </figure>`
    )
    .join("");

  const size = resolvePaper(paper);
  const sizeOk = size.ok;
  const paperOptions = PAPER_SIZES.map(
    (item) =>
      `<option value="${item.key}" ${item.key === paper.paperSize ? "selected" : ""}>${item.label}</option>`
  ).join("");
  const fitOptions = FIT_MODES.map(
    (item) =>
      `<option value="${item.key}" ${item.key === paper.fit ? "selected" : ""}>${item.label}</option>`
  ).join("");

  return `
    ${header("Pages", "All captured photos are in one folder.")}
    <section class="mb-4 rounded-3xl border border-base-200 bg-base-100 p-5 shadow-lg shadow-base-300/20">
      <div class="flex items-center justify-between">
        <h2 class="font-semibold">Folder</h2>
        ${pagesBadge()}
      </div>
      ${
        batch.length > 0
          ? `<div class="mt-3 grid grid-cols-3 gap-2">${thumbs}</div>`
          : `<p class="mt-3 text-sm text-base-content/60">No pages yet. Capture a document first.</p>`
      }
      <button id="open-camera" class="btn btn-primary mt-4 w-full rounded-2xl shadow-md shadow-primary/25">Capture more</button>
      ${batch.length > 0 ? `<button id="clear-all" class="btn btn-ghost mt-1 w-full rounded-2xl text-error">Clear folder</button>` : ""}
    </section>

    <section class="rounded-3xl border border-base-200 bg-base-100 p-5 shadow-lg shadow-base-300/20">
      <h2 class="font-semibold">Print settings</h2>
      <label for="paper-size" class="mt-3 block text-sm font-medium">Paper size</label>
      <select id="paper-size" class="select select-bordered mt-1.5 w-full rounded-2xl">${paperOptions}</select>

      ${
        paper.paperSize === "Custom"
          ? `<div class="mt-3 grid grid-cols-2 gap-3">
               <div>
                 <label for="paper-width" class="text-sm font-medium">Width (mm)</label>
                 <input id="paper-width" class="input input-bordered mt-1.5 w-full rounded-2xl" type="number"
                   inputmode="decimal" min="${MIN_PAPER_MM}" max="${MAX_PAPER_MM}"
                   value="${Number.isFinite(paper.customWidthMm) ? paper.customWidthMm : ""}" />
               </div>
               <div>
                 <label for="paper-height" class="text-sm font-medium">Height (mm)</label>
                 <input id="paper-height" class="input input-bordered mt-1.5 w-full rounded-2xl" type="number"
                   inputmode="decimal" min="${MIN_PAPER_MM}" max="${MAX_PAPER_MM}"
                   value="${Number.isFinite(paper.customHeightMm) ? paper.customHeightMm : ""}" />
               </div>
             </div>
             <p id="paper-error" class="text-error text-xs font-medium min-h-4 mt-2" role="alert">${sizeOk ? "" : escapeHtml((size as { ok: false; message: string }).message)}</p>`
          : ""
      }

      <label for="fit-mode" class="mt-3 block text-sm font-medium">Scale</label>
      <select id="fit-mode" class="select select-bordered mt-1.5 w-full rounded-2xl">${fitOptions}</select>
      <p class="mt-2 text-xs text-base-content/55">Landscape photos use a landscape page. Each photo is one page.</p>

      <button id="print-all" class="btn btn-primary btn-lg mt-4 w-full rounded-2xl shadow-md shadow-primary/25" ${batch.length > 0 && sizeOk ? "" : "disabled"}>
        ${ICON_PRINT} Print all (${batch.length} ${batch.length === 1 ? "page" : "pages"})
      </button>
      ${statusLine()}
    </section>
  `;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function setMessage(text: string, isError = false) {
  message = text;
  messageIsError = isError;
}

// Updates the Print all button and the custom size error without a full re-render,
// so typing in the size fields does not lose focus.
function updatePaperState() {
  const size = resolvePaper(paper);
  const button = app.querySelector<HTMLButtonElement>("#print-all");
  if (button) button.disabled = !(batch.length > 0 && size.ok);
  const error = app.querySelector<HTMLElement>("#paper-error");
  if (error) error.textContent = size.ok ? "" : size.message;
}

function addPage(image: CapturedImage) {
  batch.push(image);
  current = image;
  state = "previewing";
  screen = "preview";
  setMessage("");
  render();
}

function goToPages() {
  screen = "pages";
  setMessage("");
  render();
}

async function openCamera() {
  setMessage("");
  screen = "capture";
  state = "capturing";
  const native = getNativeBridge();
  if (native) {
    render();
    const result = await native.capture();
    if (result) {
      addPage(result);
    } else {
      cancelCapture();
    }
    return;
  }
  render();
}

function capturePhoto() {
  fallbackInput?.click();
}

function cancelCapture() {
  state = "idle";
  current = null;
  setMessage("No photo captured.");
  screen = batch.length > 0 ? "pages" : "home";
  render();
}

async function shareCurrent() {
  if (!current) {
    setMessage("Capture a photo first.", true);
    render();
    return;
  }
  const native = getNativeBridge();
  if (!native) {
    setMessage("Share needs the Android build.", true);
    render();
    return;
  }
  const result = await native.share(current);
  if (result.ok) setMessage("Opened the Android share interface.");
  else setMessage(result.message, true);
  render();
}

function printImages(images: CapturedImage[]) {
  if (images.length === 0) {
    setMessage("Capture a photo first.", true);
    render();
    return;
  }
  const native = getNativeBridge();
  if (!native) {
    setMessage("Print needs the Android build.", true);
    render();
    return;
  }
  const result = native.printBatch(images, paper);
  if (result.ok) {
    setMessage(
      `Opened the Android print interface (${images.length} ${images.length === 1 ? "page" : "pages"}).`
    );
  } else {
    setMessage(result.message, true);
  }
  render();
}

function printCurrent() {
  if (current) printImages([current]);
}

function printAll() {
  printImages(batch);
}

function removeCurrent() {
  if (!current) return;
  getNativeBridge()?.deleteFiles([current]);
  const removed = current.fileName;
  batch = batch.filter((item) => item.fileName !== removed);
  current = null;
  state = "idle";
  setMessage("Page removed.");
  screen = batch.length > 0 ? "pages" : "home";
  render();
}

function clearAll() {
  getNativeBridge()?.deleteFiles(batch);
  batch = [];
  current = null;
  state = "idle";
  screen = "home";
  setMessage("Folder cleared.");
  render();
}

render();
