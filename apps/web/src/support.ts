/** ARMINO4 cellphone number installers can call (Billy, 2026-12-26). Change the number here only; every page reads it from this file. */
export const SUPPORT_PHONE = '0992 303 1369';

/** tel: link in international form, so it also dials from abroad and on dual-SIM phones. */
export const telLink = (phone: string) => `tel:+63${phone.replace(/\D/g, '').replace(/^0/, '')}`;
