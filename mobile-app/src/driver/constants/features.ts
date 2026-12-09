/**
 * Central feature availability flags.
 *
 * FASTAG_RECHARGE_ENABLED stays false until the official FASTag recharge integration is approved. While false,
 * the Home card shows "Coming soon / Locked", the Recharge button is disabled, and the Recharge screen cannot be
 * opened (it closes itself), so no recharge or payment flow is reachable.
 */
export const FASTAG_RECHARGE_ENABLED = false;
