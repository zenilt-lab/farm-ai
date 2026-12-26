/**
 * Is a leaf photo good enough to name a disease? Measured on 227 real field photos:
 * these limits stop every clearly blurred one, and about 1 in 100 good ones.
 */
const SIZE = 320;
const PARTS = 4;
const SHARP = 60;
const DARK = 35;

export type PhotoProblem = 'photoDark' | 'photoBlurred';

export async function photoProblem(file: Blob): Promise<PhotoProblem | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null; // this phone cannot read it here; the server still can
  }
  const scale = SIZE / Math.max(bitmap.width, bitmap.height);
  const [w, h] = [Math.round(bitmap.width * scale), Math.round(bitmap.height * scale)];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) return null;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return judge(pen.getImageData(0, 0, w, h).data, w, h);
}

function judge(rgba: Uint8ClampedArray, w: number, h: number): PhotoProblem | null {
  const grey = new Float32Array(w * h);
  let light = 0;
  for (let i = 0; i < grey.length; i++) light += grey[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  if (light / grey.length < DARK) return 'photoDark';
  // The sharpest part counts: a leaf in front of a soft background is a good photo
  const [pw, ph] = [Math.floor((w - 2) / PARTS), Math.floor((h - 2) / PARTS)];
  if (pw < 2 || ph < 2) return null;
  for (let row = 0; row < PARTS; row++) {
    for (let col = 0; col < PARTS; col++) {
      let sum = 0;
      let squares = 0;
      for (let y = 1 + row * ph; y < 1 + (row + 1) * ph; y++) {
        for (let x = 1 + col * pw; x < 1 + (col + 1) * pw; x++) {
          const i = y * w + x;
          const edge = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
          sum += edge;
          squares += edge * edge;
        }
      }
      const n = pw * ph;
      if (squares / n - (sum / n) ** 2 >= SHARP) return null;
    }
  }
  return 'photoBlurred';
}
