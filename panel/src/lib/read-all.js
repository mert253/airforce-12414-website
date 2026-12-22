// The database answers at most 1000 rows per request and cuts the rest without saying so.
// `page(from, to)` builds one ordered request for that range; all of them come back as one result.
export const PAGE_ROWS = 1000;

export async function readAll(page, size = PAGE_ROWS) {
  const data = [];
  for (let from = 0; ; from += size) {
    const result = await page(from, from + size - 1);
    if (result.error) return { data: null, error: result.error };
    data.push(...(result.data || []));
    if ((result.data || []).length < size) return { data, error: null };
  }
}
