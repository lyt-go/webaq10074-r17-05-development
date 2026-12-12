// 读者样张圈选：在正式简报 article 内记录可重建的逻辑选区，
// 用 <mark> 呈现高亮，并保证复制时只带走圈选文字。

const MARK_NAME = 'MARK';

export function nodePath(root, node) {
  const path = [];
  let current = node;
  while (current && current !== root) {
    const parent = current.parentNode;
    if (!parent) return null;
    path.push(Array.prototype.indexOf.call(parent.childNodes, current));
    current = parent;
  }
  return current === root ? path.reverse() : null;
}

export function resolvePath(root, path) {
  let current = root;
  for (const index of path) {
    if (!current || index >= current.childNodes.length) return null;
    current = current.childNodes[index];
  }
  return current || null;
}

export function blockPathOf(fullPath) {
  // 约定最外层段落为 P：圈选文本节点路径去掉末尾两级（内联元素、文本节点）。
  return fullPath.length >= 2 ? fullPath.slice(0, fullPath.length - 2) : fullPath.slice();
}

export function emphasisOf(root, node) {
  let current = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  while (current && current !== root) {
    if (current.nodeName === 'STRONG') return 'strong';
    if (current.nodeName === 'EM') return 'em';
    current = current.parentElement;
  }
  return 'plain';
}

export function describeSelection(root) {
  const doc = root.ownerDocument;
  const selection = doc.defaultView?.getSelection?.()
    ?? (typeof getSelection === 'function' ? getSelection() : null);
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  if (range.startContainer.nodeType !== Node.TEXT_NODE || range.endContainer.nodeType !== Node.TEXT_NODE) {
    return null;
  }
  const startPath = nodePath(root, range.startContainer);
  const endPath = nodePath(root, range.endContainer);
  if (!startPath || !endPath) return null;
  const text = range.toString();
  if (!text) return null;
  return {
    path: startPath,
    start: range.startOffset,
    end: range.endContainer === range.startContainer ? range.endOffset : null,
    endPath: range.endContainer === range.startContainer ? null : endPath,
    endOffset: range.endContainer === range.startContainer ? null : range.endOffset,
    text,
    emphasis: emphasisOf(root, range.startContainer),
    slot: blockPathOf(startPath),
  };
}

function rangeFromDescriptor(root, mark) {
  const doc = root.ownerDocument;
  const startNode = resolvePath(root, mark.path);
  if (!startNode || startNode.nodeType !== Node.TEXT_NODE) return null;
  const range = doc.createRange();
  if (mark.endPath) {
    const endNode = resolvePath(root, mark.endPath);
    if (!endNode || endNode.nodeType !== Node.TEXT_NODE) return null;
    range.setStart(startNode, mark.start);
    range.setEnd(endNode, mark.endOffset);
  } else {
    range.setStart(startNode, mark.start);
    range.setEnd(startNode, mark.end);
  }
  return range;
}

export function clearMarks(root) {
  const marks = Array.from(root.querySelectorAll(MARK_NAME.toLowerCase()));
  for (const mark of marks) mark.replaceWith(...mark.childNodes);
  root.normalize();
}

export function applyMarks(root, marks) {
  clearMarks(root);
  const ordered = marks
    .map(mark => ({ mark, range: rangeFromDescriptor(root, mark) }))
    .filter(entry => entry.range)
    .sort((a, b) => {
      const compared = JSON.stringify(b.mark.path).localeCompare(JSON.stringify(a.mark.path));
      if (compared !== 0) return compared;
      return b.mark.start - a.mark.start;
    });
  for (const { range } of ordered) {
    const doc = root.ownerDocument;
    const highlight = doc.createElement(MARK_NAME.toLowerCase());
    try {
      range.surroundContents(highlight);
    } catch {
      // 跨节点或异常选区跳过高亮，逻辑记录仍保留。
    }
  }
}

export function markedText(root) {
  return Array.from(root.querySelectorAll(MARK_NAME.toLowerCase()))
    .map(mark => mark.textContent)
    .join('');
}

// 圈选存在时，复制始终得到与圈选一致的纯文字（北门加粗、南门斜体复制结果相同）。
export function bindProofCopy(root) {
  root.addEventListener('copy', event => {
    const marks = root.querySelectorAll(MARK_NAME.toLowerCase());
    if (!marks.length) return;
    const text = markedText(root);
    if (event.clipboardData) {
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    }
  });
}
