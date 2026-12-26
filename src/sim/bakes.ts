// Fetches a baked store. The one-file build swaps this for one with every bake already inside.
export async function readBake(name: string): Promise<ArrayBuffer> {
  const response = await fetch(`${import.meta.env.BASE_URL}bake/${name}`);
  if (!response.ok) throw new Error(`Could not load ${name}`);
  return response.arrayBuffer();
}
