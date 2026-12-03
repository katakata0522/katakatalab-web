/**
 * Compile our authored snippet templates, keeping DOM lookups inside the pasted
 * example. Only targets referenced by links, labels or ARIA need document IDs.
 */
export function instanceCode(id: string, code: string): string {
  const parts = code.split(/(<script>[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>)/g);
  const markup = parts.filter(part => !part.startsWith('<script>') && !part.startsWith('<style>')).join('');
  const ids = new Set(Array.from(markup.matchAll(/\sid="([\w-]+)"/g), match => match[1]));
  const refAttributes = ['for', 'aria-controls', 'aria-labelledby', 'aria-describedby', 'href'];
  const referencePattern = /\s(for|aria-controls|aria-labelledby|aria-describedby|href)="([^"]+)"/g;
  const targets = new Set<string>();
  for (const [, attr, value = ''] of markup.matchAll(referencePattern)) {
    for (const token of value.split(/\s+/)) {
      const target = attr === 'href' ? (token.startsWith('#') ? token.slice(1) : '') : token;
      if (ids.has(target)) targets.add(target);
    }
  }

  const selectorIds = (selector: string) => selector.replace(/#([\w-]+)/g, (original, key: string) =>
    ids.has(key) ? '[data-part=' + key + ']' : original);
  const root = "const example = document.currentScript.closest('[data-motion-example]');";
  let namingScript = '';
  if (targets.size) {
    // Keep the original fragment usable in the first copy. In subsequent
    // copies, point native label/SVG/ARIA relationships at the new local ID.
    namingScript = [
      '<script>', '(() => {', '  ' + root,
      "  const refs = example.querySelectorAll('[for],[aria-controls],[aria-labelledby],[aria-describedby],[href]');",
      '  for (const target of example.querySelectorAll("[id][data-part]")) {',
      '    const name = target.dataset.part;',
      '    if (document.getElementById(name) === target) continue;',
      '    let suffix = 2;',
      "    while (document.getElementById(name + '-' + suffix)) suffix++;",
      "    target.id = name + '-' + suffix;",
      '    for (const ref of refs) {',
      '      for (const attr of ' + JSON.stringify(refAttributes) + ') {',
      '        const old = ref.getAttribute(attr);',
      '        if (!old) continue;',
      "        const from = attr === 'href' ? '#' + name : name;",
      "        const to = attr === 'href' ? '#' + target.id : target.id;",
      "        const value = old.split(/\\s+/).map(word => word === from ? to : word).join(' ');",
      '        if (value !== old) ref.setAttribute(attr, value);',
      '      }', '    }', '  }', '})();', '</script>'
    ].join('\n');
  }

  const body = parts.map(part => {
    if (part.startsWith('<script>')) {
      let js = part.replace(/document\.getElementById\((['"])([\w-]+)\1\)/g,
        (call, _quote, key: string) => ids.has(key) ? "example.querySelector('[data-part=" + key + "]')" : call);
      js = js.replace(/document\.(querySelector(?:All)?)\(/g, 'example.$1(');
      js = js.replace(/(querySelector(?:All)?\()(['"])(.*?)\2\)/g,
        (_call, prefix: string, quote: string, selector: string) => prefix + quote + selectorIds(selector) + quote + ')');
      if (js.includes('example.')) js = js.replace('(() => {', '(() => {\n  ' + root);
      const result = namingScript ? namingScript + '\n' + js : js;
      namingScript = '';
      return result;
    }
    if (part.startsWith('<style>')) {
      // Page-level scroll rules are intentional, e.g. the footer's #top link.
      const css = selectorIds(part.slice(7, -8));
      return /(?:^|[{\s,])(?:html|body|:root)\s*\{/.test(css) ? '<style>' + css + '</style>'
        : '<style>\n@scope {\n' + css.trim() + '\n}\n</style>';
    }
    return part.replace(/\sid="([\w-]+)"/g, (_attr, key: string) =>
      (targets.has(key) ? ' id="' + key + '"' : '') + ' data-part="' + key + '"');
  }).join('');
  return '<div data-motion-example="' + id + '" style="display: contents">\n' + body +
    (namingScript ? '\n' + namingScript : '') + '\n</div>';
}
