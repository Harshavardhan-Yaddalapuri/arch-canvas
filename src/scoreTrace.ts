export function scoreTrace(
  predicted: string[],
  expected: string[],
): { ok: boolean; kind: "exact" | "withinOne" | "miss" } {
  if (same(predicted, expected)) return { ok: true, kind: "exact" };
  if (withinOne(predicted, expected)) return { ok: true, kind: "withinOne" };
  return { ok: false, kind: "miss" };
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function withinOne(predicted: string[], expected: string[]): boolean {
  if (Math.abs(predicted.length - expected.length) > 1) return false;
  if (predicted.length === expected.length) {
    let diffs = 0;
    for (let i = 0; i < predicted.length; i += 1) {
      if (predicted[i] !== expected[i]) diffs += 1;
    }
    return diffs === 1;
  }
  const longer = predicted.length > expected.length ? predicted : expected;
  const shorter = predicted.length > expected.length ? expected : predicted;
  let i = 0;
  let j = 0;
  let skips = 0;
  while (i < longer.length && j < shorter.length) {
    if (longer[i] === shorter[j]) {
      i += 1;
      j += 1;
    } else {
      skips += 1;
      i += 1;
      if (skips > 1) return false;
    }
  }
  skips += longer.length - i;
  return skips <= 1 && j === shorter.length;
}
