/**
 * Everything domain-specific about the UI copy lives here. To adapt the
 * starter to another project (tasks, notes, bookings...), rename these and
 * the item model in src/api/types.ts.
 */
export const brand = {
  appName: "Nodal",
  tagline: "Serverless starter",
  itemSingular: "item",
  itemPlural: "items",
} as const;

export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
