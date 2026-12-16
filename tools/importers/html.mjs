import { parse } from 'parse5';

export function htmlDocument(content) {
  return parse(content, { scriptingEnabled: false });
}

export function savedPageUrl(content) {
  const header = /<!--\s*Page saved with SingleFile\b([\s\S]*?)-->/i.exec(content.slice(0, 8192))?.[1];
  return /^[ \t]*url:[ \t]*(https?:\/\/\S+)/im.exec(header ?? '')?.[1];
}

function* descendants(root, skip) {
  const pending = [];
  const addChildren = node => {
    for (let i = (node?.childNodes?.length ?? 0) - 1; i >= 0; i--) pending.push(node.childNodes[i]);
  };
  addChildren(root);
  while (pending.length) {
    const node = pending.pop();
    if (skip?.(node)) continue;
    yield node;
    addChildren(node);
  }
}

export const attribute = (node, name) => node?.attrs?.find(entry => entry.name === name)?.value;
export const classes = node => attribute(node, 'class')?.split(/\s+/).filter(Boolean) ?? [];
export const hasClass = (node, name) => classes(node).includes(name);

export function* elements(root, match) {
  for (const node of descendants(root)) if (node.tagName && match(node)) yield node;
}

export const firstElement = (root, match) => elements(root, match).next().value;

export function ancestor(node, match) {
  for (let parent = node?.parentNode; parent; parent = parent.parentNode) {
    if (match(parent)) return parent;
  }
  return undefined;
}

function textParts(node, lineBreaks, skip) {
  const parts = [];
  for (const child of descendants(node, skip)) {
    if (child.nodeName === '#text') parts.push(child.value);
    else if (lineBreaks && child.tagName === 'br') parts.push('\n');
  }
  return parts;
}

export const labelText = (node, skip) => textParts(node, false, skip).map(part => part.trim()).filter(Boolean).join(' ');
export const reviewText = node => textParts(node, true).join('');
