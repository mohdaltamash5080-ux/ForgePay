// Vercel provides the address when it builds the site.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;

/** Start of every public API address, for the examples in the documentation. */
export const API_URL = `${host ? `https://${host}` : 'http://localhost:3000'}/api/v1`;
