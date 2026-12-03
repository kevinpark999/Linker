(() => {
  const tokens = /\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$|(https:\/\/[^\s<>()[\]]+)|\b([a-z]|\d+)\^(?:\((\d+)\/(\d+)\)|(-?\d+))(?!\w)|\b(sqrt)\(([a-z]|\d+)\)/g;
  const mathOptions = displayMode => ({output: 'mathml', displayMode, trust: false, throwOnError: true, maxExpand: 100, maxSize: 20});
  function* mathParts(text) {
    let cursor = 0;
    for (const match of text.matchAll(tokens)) {
      if (match.index > cursor) yield {text: text.slice(cursor, match.index)};
      const [, block, inline, dollarBlock, dollarInline, url, base, numerator, denominator, exponent, root, radicand] = match;
      if (url) yield {url, text: url};
      else {
        const power = base && (exponent ? base + '^{' + exponent + '}' : base + '^{\\frac{' + numerator + '}{' + denominator + '}}');
        const formula = block || inline || dollarBlock || dollarInline || power || '\\sqrt{' + radicand + '}';
        yield {text: match[0], formula: formula.trim(), displayMode: Boolean(block || dollarBlock)};
      }
      cursor = match.index + match[0].length;
    }
    if (cursor < text.length) yield {text: text.slice(cursor)};
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {mathParts, mathOptions};
    return;
  }
  window.linkerMathText = function(node, text, {links = false} = {}) {
    for (const part of mathParts(text)) {
      const {url, formula, displayMode} = part;
      if (url) {
        if (links) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = url;
          node.append(link);
        } else node.append(document.createTextNode(url));
      } else if (formula !== undefined) {
        const wrapper = document.createElement('span');
        wrapper.className = displayMode ? 'math-block' : 'math-inline';
        try {
          window.katex.render(formula, wrapper, mathOptions(displayMode));
          node.append(wrapper);
        } catch {
          node.append(document.createTextNode(part.text));
        }
      } else node.append(document.createTextNode(part.text));
    }
  };
})();
