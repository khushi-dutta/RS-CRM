declare module 'geotiff' {
  export interface GeoTIFFImage {
    getWidth(): number;
    getHeight(): number;
    getBoundingBox(): number[];
    readRasters(options?: Record<string, any>): Promise<any>;
  }
  export interface GeoTIFF {
    getImage(index?: number): Promise<GeoTIFFImage>;
  }
  export function fromArrayBuffer(arrayBuffer: ArrayBuffer): Promise<GeoTIFF>;
}
