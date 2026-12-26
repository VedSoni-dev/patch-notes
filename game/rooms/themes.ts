// Colours and light for each kind of dungeon. Rooms cycle through these.
export interface Theme {
  name: string;
  stone: number;
  stoneDark: number;
  path: number;
  cobble: number;
  chisel: number;
  wild: number;
  wildTile: "grass" | "dirt" | "snow";
  log: number;
  logEnd: number;
  timber: number;
  moss: number;
  blade: number;
  leaf: number;
  cloth: number;
  trim: number;
  water: number;
  abyss: "dark" | "lava";
  crystals: number | null;
  mood: { sky: number; deep: number; sun: number; fill: number; ground: number };
  shaft: number;
  /** What the walls are built from, picked at random. Leave out for mossy masonry. */
  wall?: number[];
  /** Taller or shorter walls. 1 is normal. */
  wallTall?: number;
  /** No banners or beams on the walls. */
  plain?: boolean;
  /** Colour of lanterns and the light they throw. */
  lamp?: number;
  /** Fire, from its heart to its tips. */
  flame?: [number, number, number];
}

export const THEMES: Theme[] = [
  {
    name: "Overgrown Keep",
    stone: 0x8d8894, stoneDark: 0x6f6a7a, path: 0x968e8d, cobble: 0x85828c, chisel: 0x9c95a0, wild: 0x6f7d45, wildTile: "grass",
    log: 0x5b4a45, logEnd: 0x9c5c38, timber: 0x855c3a, moss: 0x6d8440, blade: 0xa3b456, leaf: 0x55803e, cloth: 0xa52c38, trim: 0xe8c25a, water: 0x3a7fa8,
    abyss: "dark", crystals: null, mood: { sky: 0x101a28, deep: 0x101c2c, sun: 0xffdcb4, fill: 0x8c9cd2, ground: 0x5a4640 }, shaft: 0xffd9a0,
  },
  {
    name: "Drowned Crypt",
    stone: 0x6f8a90, stoneDark: 0x526a74, path: 0x88a09f, cobble: 0x68828a, chisel: 0x86a0a4, wild: 0x5a6a52, wildTile: "dirt",
    log: 0x3d4a52, logEnd: 0x7d8a72, timber: 0x6d7a72, moss: 0x4f9a78, blade: 0x5cae96, leaf: 0x3a8f7a, cloth: 0x2d5f8a, trim: 0xbfe6e0, water: 0x2f9a9a,
    abyss: "dark", crystals: 0x58d8ff, mood: { sky: 0x08202a, deep: 0x0a2c38, sun: 0xcfe8ff, fill: 0x6fb0c8, ground: 0x2c4a52 }, shaft: 0xa8e4ff,
  },
  {
    name: "Ember Works",
    stone: 0x77656a, stoneDark: 0x57484f, path: 0x8f7a74, cobble: 0x6e5d62, chisel: 0x92787a, wild: 0x6b4a3a, wildTile: "dirt",
    log: 0x3e3236, logEnd: 0x84503a, timber: 0x6e4a3a, moss: 0x8a7a34, blade: 0xc08a3a, leaf: 0x9a6a2a, cloth: 0x7a2a1c, trim: 0xffb24a, water: 0x5a6a7a,
    abyss: "lava", crystals: null, mood: { sky: 0x240a08, deep: 0xc2410c, sun: 0xffd6b4, fill: 0x9088a8, ground: 0x8a3c1c }, shaft: 0xff9a58,
  },
];
