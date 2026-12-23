// Seconds from placement on the demo clock, independent of the menu ETA.
// The UI shows these offsets as a guide. Only an owner-scoped snapshot advances a step.
export const stages = [
  ['PLACED', 0],
  ['ACCEPTED', 15],
  ['PREPARING', 120],
  ['OUT_FOR_DELIVERY', 150],
  ['DELIVERED', 180],
] as const;
