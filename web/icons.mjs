// What a currency's picture is called, for the pages and for build/icons.mjs.
export const iconOf = (name) => `${name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-')}.png`;
