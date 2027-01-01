/** Satellite imagery from public map tiles, the same ones the other CRM maps use, so no API key is needed. */

type TileUrl = (zoom: number, x: number, y: number) => string;

const google: TileUrl = (z, x, y) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`;
const esri: TileUrl = (z, x, y) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

const TILE = 256;
const ESRI_MAX_ZOOM = 19;

/** Position in map pixels (Web Mercator) at a zoom level. */
export function toMapPixels(lat: number, lng: number, zoom: number) {
  const size = TILE * 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  return {
    x: ((lng + 180) / 360) * size,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * size,
  };
}

function loadTile(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous'; // a canvas with images from elsewhere cannot be used as a 3D texture
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Map tile could not be loaded: ${url}`));
    image.src = url;
  });
}

async function drawArea(lat: number, lng: number, zoom: number, sizePx: number, tileUrl: TileUrl) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.round(sizePx);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');
  const centre = toMapPixels(lat, lng, zoom);
  const left = centre.x - sizePx / 2;
  const top = centre.y - sizePx / 2;
  const jobs: Promise<void>[] = [];
  for (let x = Math.floor(left / TILE); x * TILE < left + sizePx; x++) {
    for (let y = Math.floor(top / TILE); y * TILE < top + sizePx; y++) {
      jobs.push(loadTile(tileUrl(zoom, x, y)).then((image) => context.drawImage(image, x * TILE - left, y * TILE - top)));
    }
  }
  await Promise.all(jobs);
  return canvas;
}

/**
 * Square satellite picture centred on a place. It covers the ground that `sizePx` pixels cover at `zoom`,
 * drawn at twice that detail where the imagery allows.
 */
export async function loadSatelliteImage(lat: number, lng: number, zoom: number, sizePx: number): Promise<HTMLCanvasElement> {
  const esriZoom = Math.min(zoom, ESRI_MAX_ZOOM);
  try {
    return await drawArea(lat, lng, zoom + 1, sizePx * 2, google);
  } catch {
    return drawArea(lat, lng, esriZoom, sizePx * 2 ** (esriZoom - zoom), esri);
  }
}
