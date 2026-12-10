export interface RoadData {
  credit: string;
  spacing: number;
  road: number[];
  oncoming: number[];
  startS: number;
  finishS: number;
  ramps: number[];
  oncomingRamps: number[];
  terrain: { every: number; offsets: number[]; rows: number[][] };
  bridges: { s: number; angle: number; width: number; name: string; kind: 'viaduct' | 'rail' | 'road' }[];
  buildings: number[][];
  river: [number, number, number][][];
  exits: { s: number; ref: string; name: string }[];
  landmarks: { cnTower: [number, number]; downtown: [number, number] };
}

export async function loadRoadData(): Promise<RoadData> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/dvp.json`);
  if (!res.ok) throw new Error(`Could not load road data (${res.status})`);
  return res.json();
}
