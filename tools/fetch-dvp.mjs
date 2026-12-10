// Pull the raw Don Valley Parkway data from OpenStreetMap.
import { overpass } from './overpass.mjs';

const BBOX = '43.64,-79.40,43.775,-79.30';

const roads = await overpass('roads', `[out:json][timeout:120];
  way["highway"~"^(motorway|motorway_link)$"](${BBOX});
  out body geom;`);
const junctions = await overpass('junctions', `[out:json][timeout:60];
  node["highway"="motorway_junction"](${BBOX});
  out body;`);
console.log('roads', roads.elements.length, 'junctions', junctions.elements.length);
