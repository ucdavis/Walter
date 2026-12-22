/**
 * Use this label for missing pay inputs and for the internal "Unsplit" status.
 * Without UCP-310 data to split pay across earn codes, Walter cannot attribute
 * that pay to the project and excludes it from totals and projections.
 */
export const FUNDING_INFO_UNAVAILABLE = 'Funding entry info not available';

export function fundingInfoUnavailableNote(
  subject: string,
  people: number
): string {
  const who = people === 1 ? 'person' : 'people';
  return `${subject} exclude ${people} ${who} whose funding entry info is not available.`;
}
