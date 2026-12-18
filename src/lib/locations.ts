export const locations = [
  { id: "konohana", name: "このはな" },
  { id: "honmachi", name: "本町" },
  { id: "johoku", name: "城北" },
  { id: "matsumae", name: "松前" },
] as const;

export type LocationId = (typeof locations)[number]["id"];

export function isLocationId(value: string | null | undefined): value is LocationId {
  return locations.some((item) => item.id === value);
}

export function locationName(id: LocationId): string {
  return locations.find((item) => item.id === id)?.name ?? id;
}

export function locationFromRequest(request: Request): LocationId | null {
  const id = new URL(request.url).searchParams.get("location");
  if (id == null || id === "") return "matsumae";
  return isLocationId(id) ? id : null;
}
