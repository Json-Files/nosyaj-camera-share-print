export type CaptureState = "idle" | "capturing" | "previewing";

export type CapturedImage = {
  dataUrl: string;
  fileName: string;
  mimeType: string;
};

export type Screen = "home" | "capture" | "preview" | "pages";

export type NativeResult =
  | { ok: true }
  | { ok: false; message: string };

export type PaperSizeKey =
  | "A4"
  | "Letter"
  | "Legal"
  | "A5"
  | "A3"
  | "Tabloid"
  | "Custom";

export type FitMode = "fit" | "fill" | "actual";

export type PaperSettings = {
  paperSize: PaperSizeKey;
  customWidthMm: number;
  customHeightMm: number;
  fit: FitMode;
};

export type PaperOption = {
  key: PaperSizeKey;
  label: string;
  widthMm: number;
  heightMm: number;
};

export const PAPER_SIZES: PaperOption[] = [
  { key: "A4", label: "A4 (210 x 297 mm)", widthMm: 210, heightMm: 297 },
  { key: "Letter", label: "Letter (215.9 x 279.4 mm)", widthMm: 215.9, heightMm: 279.4 },
  { key: "Legal", label: "Legal (215.9 x 355.6 mm)", widthMm: 215.9, heightMm: 355.6 },
  { key: "A5", label: "A5 (148 x 210 mm)", widthMm: 148, heightMm: 210 },
  { key: "A3", label: "A3 (297 x 420 mm)", widthMm: 297, heightMm: 420 },
  { key: "Tabloid", label: "Tabloid (279.4 x 431.8 mm)", widthMm: 279.4, heightMm: 431.8 },
  { key: "Custom", label: "Custom size (mm)", widthMm: 0, heightMm: 0 },
];

export const FIT_MODES: { key: FitMode; label: string }[] = [
  { key: "fit", label: "Fit to page: show the whole photo" },
  { key: "fill", label: "Fill page: cut the edges" },
  { key: "actual", label: "Actual size (96 DPI): may cut the edges" },
];

export const MIN_PAPER_MM = 25;
export const MAX_PAPER_MM = 2000;
const PAPER_KEY = "nosyaj.paper";

export function defaultPaper(): PaperSettings {
  return { paperSize: "A4", customWidthMm: 210, customHeightMm: 297, fit: "fit" };
}

// Returns the page size in millimeters for the current paper setting.
export function resolvePaper(
  paper: PaperSettings
):
  | { ok: true; widthMm: number; heightMm: number }
  | { ok: false; message: string } {
  if (paper.paperSize === "Custom") {
    const width = paper.customWidthMm;
    const height = paper.customHeightMm;
    const inRange = (value: number) =>
      Number.isFinite(value) && value >= MIN_PAPER_MM && value <= MAX_PAPER_MM;
    if (!inRange(width) || !inRange(height)) {
      return {
        ok: false,
        message: `Use a custom size from ${MIN_PAPER_MM} to ${MAX_PAPER_MM} mm.`,
      };
    }
    return { ok: true, widthMm: width, heightMm: height };
  }
  const option = PAPER_SIZES.find((item) => item.key === paper.paperSize);
  if (!option) {
    return { ok: false, message: "Pick a paper size." };
  }
  return { ok: true, widthMm: option.widthMm, heightMm: option.heightMm };
}

export function loadPaper(): PaperSettings {
  try {
    const stored = localStorage.getItem(PAPER_KEY);
    if (!stored) return defaultPaper();
    const parsed = JSON.parse(stored) as Partial<PaperSettings>;
    const base = defaultPaper();
    const paperSize = PAPER_SIZES.some((item) => item.key === parsed.paperSize)
      ? (parsed.paperSize as PaperSizeKey)
      : base.paperSize;
    const fit = FIT_MODES.some((item) => item.key === parsed.fit)
      ? (parsed.fit as FitMode)
      : base.fit;
    return {
      paperSize,
      fit,
      customWidthMm:
        typeof parsed.customWidthMm === "number"
          ? parsed.customWidthMm
          : base.customWidthMm,
      customHeightMm:
        typeof parsed.customHeightMm === "number"
          ? parsed.customHeightMm
          : base.customHeightMm,
    };
  } catch {
    return defaultPaper();
  }
}

export function savePaper(paper: PaperSettings): void {
  try {
    localStorage.setItem(PAPER_KEY, JSON.stringify(paper));
  } catch {
    // Storage is full or blocked. The setting still works for this session.
  }
}

// Native Android bridge. Missing in a plain browser.
type NativeBridge = {
  capture(): Promise<CapturedImage | null>;
  share(image: CapturedImage): Promise<NativeResult>;
  printBatch(images: CapturedImage[], paper: PaperSettings): NativeResult;
  deleteFiles(images: CapturedImage[]): void;
};

// Raw methods injected by NativeBridge in the Android build.
type RawNativeBridge = {
  capture(): void;
  share(fileName: string): string;
  printBatch(optionsJson: string): string;
  deleteFiles(namesJson: string): string;
};

let pendingCapture: ((image: CapturedImage | null) => void) | null = null;

type CaptureCallbackHost = {
  __nosyajCaptureResult?: (image: CapturedImage | null) => void;
};

// NativeBridge calls this after the camera returns or is cancelled.
(window as unknown as CaptureCallbackHost).__nosyajCaptureResult = (image) => {
  const resolve = pendingCapture;
  pendingCapture = null;
  resolve?.(image);
};

export function getNativeBridge(): NativeBridge | null {
  const raw = (window as unknown as { NosyajNative?: RawNativeBridge }).NosyajNative;
  if (!raw) return null;
  return {
    capture: () =>
      new Promise<CapturedImage | null>((resolve) => {
        pendingCapture = resolve;
        raw.capture();
      }),
    share: async (image) => {
      const message = raw.share(image.fileName);
      return message ? { ok: false, message } : { ok: true };
    },
    printBatch: (images, paper) => {
      const size = resolvePaper(paper);
      if (!size.ok) return { ok: false, message: size.message };
      try {
        const options = JSON.stringify({
          files: images.map((image) => image.fileName),
          widthMm: size.widthMm,
          heightMm: size.heightMm,
          fit: paper.fit,
        });
        const message = raw.printBatch(options);
        return message ? { ok: false, message } : { ok: true };
      } catch {
        return { ok: false, message: "Print needs the Android build." };
      }
    },
    deleteFiles: (images) => {
      try {
        raw.deleteFiles(JSON.stringify(images.map((image) => image.fileName)));
      } catch {
        // The file stays in the cache folder.
      }
    },
  };
}
