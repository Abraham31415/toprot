// The database can reject a request with "JWT issued at future" (PGRST303) when its clock is a moment behind the clock that signed
// the key. The request never ran, so it is safe to send again. This waits and retries such a rejection up to three times; every
// other answer, success or error, passes straight through.
const DELAYS_MS = [500, 1500, 3000];

export function clockSkewFetch(base: typeof fetch = fetch, delays: number[] = DELAYS_MS): typeof fetch {
  return async (input, init) => {
    let res = await base(input, init);
    for (const wait of delays) {
      if (res.status !== 401) return res;
      const text = await res.clone().text().catch(() => "");
      if (!/PGRST303|issued at future/i.test(text)) return res;
      await new Promise((resolve) => setTimeout(resolve, wait));
      res = await base(input, init);
    }
    return res;
  };
}
