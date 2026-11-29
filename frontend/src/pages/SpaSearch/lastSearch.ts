/** The last spa search a visitor ran, so "All spas" on a spa page goes back to it rather than to an empty list. */
const KEY = 'nirvana_last_spa_search';

export const rememberSearch = (query: string) => {
  try {
    sessionStorage.setItem(KEY, query);
  } catch {
    // Private mode or blocked storage: the link just goes to all spas.
  }
};

export const lastSearchPath = () => {
  try {
    const q = sessionStorage.getItem(KEY);
    return q ? `/spas?${q}` : '/spas';
  } catch {
    return '/spas';
  }
};

/** Set on links from the results list, so the spa page can offer "Back to results". */
export type FromResults = { fromResults?: boolean };
