// Vercel provides the address when it builds the site.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const SITE_URL = host ? `https://${host}` : 'http://localhost:3000';

/** Start of every public API address, for the examples in the documentation. */
export const API_URL = `${SITE_URL}/api/v1`;
