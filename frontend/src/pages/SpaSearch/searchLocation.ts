// The URL remembers which search used location. Coordinates stay in this tab's memory.
const locations = new Map<string, {centerLat: number; centerLon: number}>();
export function rememberPosition(coords: GeolocationCoordinates) {
  const key = crypto.randomUUID();
  if (locations.size >= 30) locations.delete(locations.keys().next().value!);
  locations.set(key, {centerLat: Number(coords.latitude.toFixed(3)), centerLon: Number(coords.longitude.toFixed(3))});
  return key;
}
export const positionFor = (key: string) => locations.get(key);
