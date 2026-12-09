// A one- or two-sentence plain-text summary of a note, for link previews and search engines:
// the first real paragraph after the title, with Markdown, HTML and most TeX removed.
const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
  phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ',
  Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', infty: '∞', partial: '∂', times: '×',
  to: '→', in: '∈', otimes: '⊗', oplus: '⊕', cong: '≅', ldots: '…', cdots: '⋯',
};
const BB = { R: 'ℝ', C: 'ℂ', Z: 'ℤ', Q: 'ℚ', N: 'ℕ', H: 'ℍ' };

// short TeX becomes readable text; anything long or structural is dropped
function tex(s) {
  if (s.length > 40 || /\\(begin|frac|sum|int|xymatrix)/.test(s)) return '';
  return s
    .replace(/\\mathbb\s*\{?([A-Z])\}?/g, (_, l) => BB[l] || l)
    .replace(/\\(?:text|mathrm|mathcal|mathfrak|operatorname|mathbf|boldsymbol)\s*\{([^}]*)\}/g, '$1')
    .replace(/\\([A-Za-z]+)/g, (_, w) => GREEK[w] ?? '')
    .replace(/[{}]/g, '').replace(/\\[,;!: ]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function summarize(md = '', max = 160) {
  const paras = md
    .replace(/^---[\s\S]*?\n---\n/, '')              // front matter
    .replace(/\$\$[\s\S]*?\$\$/g, '')                  // display math
    .split(/\n\s*\n/);
  for (const raw of paras) {
    const p = raw.trim();
    if (!p || /^(#|\[toc\]|!\[|<|\||>|```|[-*+] |\d+\. )/i.test(p)) continue;   // headings, toc, figures, html, tables, quotes, code, lists
    const text = p
      .replace(/\$([^$]+)\$/g, (_, m) => tex(m))
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/(\*\*|__|\*|_|`)/g, '')
      .replace(/\s+/g, ' ').replace(/\s+([,.;:!?)])/g, '$1').trim();
    if (text.length < 40 || /^[a-z]/.test(text)) continue;   // too short, or continuing a sentence cut by an equation
    if (text.length <= max) return text;
    const cut = text.slice(0, max - 1);
    return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:\s]+$/, '') + '…';
  }
  return '';
}
