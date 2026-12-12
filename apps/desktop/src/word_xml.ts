// WordprocessingML reuses names (especially w:tab) in settings and in text.
// Read direct children of visible runs only. A drawing or a tracked deletion
// must never supply a second copy of a number in the surrounding paragraph.
const wrappers = new Set([
  'ins', 'moveTo', 'sdt', 'sdtContent', 'customXml', 'smartTag', 'fldSimple', 'hyperlink', 'dir', 'bdo',
]);

function* descendants(root: Element, ns: string, name: 'r' | 'p') {
  const iterator = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const el = node as Element;
      if (el.namespaceURI !== ns) return NodeFilter.FILTER_REJECT;
      if (el.localName === name) return NodeFilter.FILTER_ACCEPT;
      if (wrappers.has(el.localName) || name === 'p' && ['tbl', 'tr', 'tc'].includes(el.localName)) {
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_REJECT;
    },
  });
  for (let node = iterator.nextNode(); node; node = iterator.nextNode()) yield node as Element;
}

export function wordParagraphs(root: Element, ns: string) {
  return descendants(root, ns, 'p');
}

const child = (node: Element | undefined, ns: string, name: string) =>
  node && Array.from(node.children).find((c) => c.namespaceURI === ns && c.localName === name);

export function visibleWordParagraph(node: Element, ns: string) {
  const properties = child(node, ns, 'pPr');
  const styleId = child(properties, ns, 'pStyle')?.getAttributeNS(ns, 'val') ?? '';
  let text = '', supported = false, bold = true, italic = true;
  for (const run of descendants(node, ns, 'r')) {
    const props = child(run, ns, 'rPr');
    const enabled = (key: string) => {
      const value = child(props, ns, key);
      return !!value && !/^(?:0|false|off)$/i.test(value.getAttributeNS(ns, 'val') ?? '');
    };
    if (enabled('vanish')) continue;
    let visible = false;
    for (const part of run.children) {
      if (part.namespaceURI !== ns) continue;
      switch (part.localName) {
        case 't': text += part.textContent ?? ''; break;
        case 'tab': case 'ptab': text += '\t'; break;
        case 'br': case 'cr': text += '\n'; break;
        case 'noBreakHyphen': text += '\u2011'; break;
        case 'softHyphen': text += '\u00ad'; break;
        default: continue;
      }
      visible = true;
    }
    if (visible) {
      supported = true;
      bold &&= enabled('b');
      italic &&= enabled('i');
    }
  }
  return { text, styleId, supported, numbered: !!child(properties, ns, 'numPr'), bold: supported && bold, italic: supported && italic };
}
