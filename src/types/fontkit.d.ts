// fontkit ships no types. Only the part the share card uses to measure text.
declare module "fontkit" {
  export interface Font {
    familyName: string;
    unitsPerEm: number;
    layout(text: string): { advanceWidth: number; glyphs: Array<{path:{toSVG():string}}>; positions:Array<{xOffset:number;yOffset:number;xAdvance:number}> };
    getName(key: string): string | null;
    "OS/2": { usWeightClass: number };
  }
  export function openSync(path: string): Font | { fonts: Font[] };
}

