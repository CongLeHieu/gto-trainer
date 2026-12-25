/** Tag of the decisions played in the daily plan's drill of a leak group (DrillSpotSummary.drill / PfdSpotSummary.drill; T-8). */
export const planTag = (group: string): string => `plan:${group}`;
export const isPlanTag = (drill: string | undefined): boolean => !!drill?.startsWith('plan:');
