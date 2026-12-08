// fzf-style subsequence match: letters at word starts and in runs score high,
// scattered letters low, so "mtc" finds Modular Tensor Categories but not "symmetric".
export function fuzzy(text, query) {
  if (!query) return true;
  const s = text.toLowerCase();
  if (s.includes(query)) return true;
  const q = query.replace(/\s+/g, '');
  let i = 0, score = 0, prev = -2;
  for (const ch of q) {
    const j = s.indexOf(ch, i);
    if (j < 0) return false;
    const start = j === 0 || /[\s\-_(/]/.test(s[j - 1]);
    score += start ? 3 : (j === prev + 1 ? 2 : 0.6);
    prev = j; i = j + 1;
  }
  return score >= q.length * 1.5;
}
