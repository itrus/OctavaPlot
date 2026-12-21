/** The runs of the signs, and the share of all the orders of those signs that have as few runs or fewer (counted, not from a formula): for the tests. */
export function runsByCounting(e: readonly number[]) {
  const s = e.filter((v) => v !== 0).map((v) => v > 0);
  const runs = 1 + s.slice(1).filter((v, i) => v !== s[i]).length;
  const a = s.filter(Boolean).length;
  const n = s.length;
  let fewer = 0;
  let all = 0;
  const walk = (prefix: boolean[], left: number) => {
    if (prefix.length === n) {
      all++;
      if (1 + prefix.slice(1).filter((v, i) => v !== prefix[i]).length <= runs) fewer++;
      return;
    }
    if (left > 0) walk([...prefix, true], left - 1);
    if (n - prefix.length > left) walk([...prefix, false], left);
  };
  walk([], a);
  return { runs, p: fewer / all, above: a, below: n - a };
}
