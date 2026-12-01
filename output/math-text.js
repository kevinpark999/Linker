(() => {
  const tokens = /\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$|(https:\/\/[^\s<>()[\]]+)|\b([a-z]|\d+)\^(?:\((\d+)\/(\d+)\)|(-?\d+))(?!\w)|\b(sqrt)\(([a-z]|\d+)\)/g;
  window.linkerMathText = function(node, text, {links = false} = {}) {
    let cursor = 0;
    for (const match of text.matchAll(tokens)) {
      node.append(document.createTextNode(text.slice(cursor, match.index)));
      const [, block, inline, dollarBlock, dollarInline, url, base, numerator, denominator, exponent, root, radicand] = match;
      if (url) {
        if (links) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = url;
          node.append(link);
        } else node.append(document.createTextNode(url));
      } else {
        const displayMode = Boolean(block || dollarBlock);
        const legacyPower = base && (exponent ? base + '^{' + exponent + '}' :
          base + '^{\\frac{' + numerator + '}{' + denominator + '}}');
        const formula = block || inline || dollarBlock || dollarInline || legacyPower || (root && '\\sqrt{' + radicand + '}');
        const wrapper = document.createElement('span');
        wrapper.className = displayMode ? 'math-block' : 'math-inline';
        try {
          window.katex.render(formula.trim(), wrapper, {output: 'mathml', displayMode, trust: false, maxExpand: 100, maxSize: 20});
          node.append(wrapper);
        } catch {
          node.append(document.createTextNode(match[0]));
        }
      }
      cursor = match.index + match[0].length;
    }
    node.append(document.createTextNode(text.slice(cursor)));
  };
})();
