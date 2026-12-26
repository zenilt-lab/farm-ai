import type { LatLng } from '../geo';

const TILE = 256;
const CLOSEST = 18; // closer than this most farms have no photo
const WIDEST_PX = 800; // sharp enough on a phone, and not more than about 16 small pictures to load

const across = (lng: number) => (lng + 180) / 360;
const down = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

const load = (url: string) =>
  new Promise<HTMLImageElement>((done, fail) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => fail(new Error('No photo'));
    img.src = url;
  });

/** The satellite photo between two corners, as one square picture. Fails without internet. */
export async function groundPhoto([north, west]: LatLng, [south, east]: LatLng): Promise<HTMLCanvasElement> {
  const [x0, x1, y0, y1] = [across(west), across(east), down(north), down(south)];
  const zoom = Math.min(CLOSEST, Math.floor(Math.log2(WIDEST_PX / TILE / (x1 - x0))));
  const n = 2 ** zoom;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  const [kx, ky] = [canvas.width / ((x1 - x0) * n), canvas.height / ((y1 - y0) * n)];
  const jobs: Promise<void>[] = [];
  for (let x = Math.floor(x0 * n); x <= Math.floor(x1 * n); x++) {
    for (let y = Math.floor(y0 * n); y <= Math.floor(y1 * n); y++) {
      jobs.push(
        load(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`).then((img) =>
          g.drawImage(img, (x - x0 * n) * kx, (y - y0 * n) * ky, kx + 1, ky + 1)
        )
      );
    }
  }
  await Promise.all(jobs);
  return canvas;
}
