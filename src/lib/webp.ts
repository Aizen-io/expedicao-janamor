/**
 * Client-side WebP image pipeline.
 * Resizes large phone/camera uploads and encodes them as WebP before uploading
 * to Supabase Storage, reducing typical 4MB photos to ~100-180KB (~95% savings).
 */
export interface WebpConvertOptions {
  maxDimension?: number;
  quality?: number;
}

export interface WebpResult {
  blob: Blob;
  file: File;
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
}

export async function convertImageToWebp(
  inputFile: File,
  options: WebpConvertOptions = {},
): Promise<WebpResult> {
  const { maxDimension = 1600, quality = 0.82 } = options;

  const bitmap = await createImageBitmap(inputFile);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error("WebP encoding failed."))),
        "image/webp",
        quality,
      );
    });

    const baseName = inputFile.name.replace(/\.[^.]+$/, "");
    const file = new File([blob], `${baseName}.webp`, { type: "image/webp" });

    return {
      blob,
      file,
      width,
      height,
      originalBytes: inputFile.size,
      compressedBytes: blob.size,
    };
  } finally {
    bitmap.close();
  }
}
