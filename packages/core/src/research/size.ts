// Size rules (briefing 2.2 step 2). Pure helpers.
import { TARGET } from '../config/index';

/** Clutch-style band typed in by hand: "50 - 249" → { min: 50, max: 249 }. */
export function parseSizeBand(band: string): { min: number; max: number } | null {
  const nums = [...(band ?? '').replace(/,/g, '').matchAll(/\d+/g)].map((m) => Number(m[0]));
  if (!nums.length) return null;
  if (nums.length === 1) return /\+|over|more/i.test(band) ? { min: nums[0], max: nums[0] * 4 } : { min: nums[0], max: nums[0] };
  return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]) };
}

/** Size rule from the briefing: skip under 30 or over 120 staff. Returns the reason, or '' when the size is fine. */
export function sizeSkipReason(headcount: number | null, sizeBand: string, confidence: string): string {
  if (headcount === null) return '';
  if (confidence === 'low') {
    // A hand-entered band only rules an agency out when the whole band is outside the range.
    const band = parseSizeBand(sizeBand);
    if (band && band.max < TARGET.skipBelowStaff) return `Too small: size band ${sizeBand} (we need at least ${TARGET.skipBelowStaff} staff)`;
    if (band && band.min > TARGET.skipAboveStaff) return `Too large: size band ${sizeBand} (we stop at ${TARGET.skipAboveStaff} staff)`;
    return '';
  }
  if (headcount < TARGET.skipBelowStaff) return `Too small: about ${headcount} staff (we need at least ${TARGET.skipBelowStaff})`;
  if (headcount > TARGET.skipAboveStaff) return `Too large: about ${headcount} staff (we stop at ${TARGET.skipAboveStaff})`;
  return '';
}
