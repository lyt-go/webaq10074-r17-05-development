// 正式发稿样张闸门（纯规则，无 DOM 事件）：
// 已提交样张圈到的文字，必须按“文字 + 强调 + 段落位置”分别核准；
// 旧斜体南门的核准不能用于同词的东门接驳，也不能用于改成加粗的南门。

import { approvalRegistry, markKey, samples } from './proof-store.js';

export function parseSegments(markup, doc) {
  const template = doc.createElement('template');
  template.innerHTML = markup;
  const root = template.content;
  const segments = [];
  Array.from(root.children).forEach((block, blockIndex) => {
    if (block.nodeName !== 'P') return;
    for (const child of block.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.data) segments.push({ text: child.data, emphasis: 'plain', slot: [blockIndex] });
      } else if (child.nodeName === 'EM' || child.nodeName === 'STRONG') {
        if (child.textContent) {
          segments.push({
            text: child.textContent,
            emphasis: child.nodeName === 'EM' ? 'em' : 'strong',
            slot: [blockIndex],
          });
        }
      } else if (child.nodeName === 'BR') {
        continue;
      } else if (child.nodeType === Node.ELEMENT_NODE && child.textContent) {
        segments.push({ text: child.textContent, emphasis: 'plain', slot: [blockIndex] });
      }
    }
  });
  return segments;
}

export function segmentKey(segment) {
  return markKey(segment);
}

export function evaluateProofGate(markup, doc) {
  const required = new Map();
  for (const sample of samples()) {
    for (const mark of sample.marks) required.set(markKey(mark), mark);
  }
  const registry = approvalRegistry();
  const blockersByKey = new Map();
  const addBlocker = (key, text, reason) => {
    if (!blockersByKey.has(key)) blockersByKey.set(key, { key, text, reason });
  };
  const draftSegments = parseSegments(markup, doc);

  // 规则一：样张圈到的每一处都要有最新“已核准”决定。
  for (const [key, mark] of required) {
    const decision = registry.get(key);
    if (decision === undefined) {
      addBlocker(key, mark.text, '待复核：样张圈选尚未核准，不能正式发稿。');
    } else if (decision === null) {
      addBlocker(key, mark.text, '该样张圈选已被驳回，请另行核准后再发稿。');
    }
  }

  // 规则二：样张圈过的段落里，同词文字的强调或位置变化时，旧核准不能挪用，须就当前段落另行核准。
  // 新增段落（如后来才出现的东门接驳）通过规则一在编辑登记决定后约束；未圈段落（如原样保留的北门）照常刊发。
  const markedWords = new Set();
  const markedBlocks = new Set();
  for (const mark of required.values()) {
    markedWords.add(mark.text);
    markedBlocks.add(mark.slot[0]);
  }
  for (const segment of draftSegments) {
    if (!markedWords.has(segment.text) || !markedBlocks.has(segment.slot[0])) continue;
    const key = segmentKey(segment);
    const exact = registry.get(key);
    if (exact === 'approved') continue;
    addBlocker(key, segment.text, exact === null
      ? '该段落的样张决定为驳回，不能按现稿刊发。'
      : '核准段落变更：同词段落的强调或位置已变，旧样张核准不能挪用，须就当前段落另行核准。');
  }

  // 规则三：当前草稿里出现、且编辑已登记驳回决定的同词段落（如东门接驳），驳回同样阻断正式发稿。
  const segmentKeys = new Set(draftSegments.map(segmentKey));
  for (const [key, decision] of registry) {
    if (decision !== null || !segmentKeys.has(key) || blockersByKey.has(key)) continue;
    const parsed = JSON.parse(key);
    addBlocker(key, parsed.text, '该同词接驳的样张决定为驳回，不能按现稿刊发，须另行核准。');
  }

  return {
    allowed: blockersByKey.size === 0,
    blockers: Array.from(blockersByKey.values()),
    segments: draftSegments,
    required: Array.from(required.keys()),
  };
}
