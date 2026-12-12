// 读者样张：不可变的发布快照 + 圈选记录，提交后同步为编辑台待办；
// 复核决定按“文字 + 强调 + 段落位置”分别核准，不能挪用到同词其他段落。

const SAMPLE_PREFIX = 'release-verify-desk:proof-sample:';
const NOTE_PREFIX = 'release-verify-desk:proof-editor-note:';

function sampleKey(id) {
  return SAMPLE_PREFIX + id;
}

function stableMarks(marks) {
  return marks
    .map(mark => ({ ...mark }))
    .sort((a, b) => JSON.stringify(a.path).localeCompare(JSON.stringify(b.path)) || a.start - b.start);
}

function markSignature(marks) {
  return JSON.stringify(stableMarks(marks).map(mark => [mark.path, mark.start, mark.end, mark.endPath, mark.endOffset]));
}

function sameNoticeIdentity(first, second) {
  return Boolean(first && second) && first.version === second.version
    && first.buildId === second.buildId && first.publishedAt === second.publishedAt;
}

export function readSample(id) {
  const raw = localStorage.getItem(sampleKey(id));
  return raw ? JSON.parse(raw) : undefined;
}

export function samples() {
  return Object.keys(localStorage)
    .filter(key => key.startsWith(SAMPLE_PREFIX))
    .map(key => readSample(key.slice(SAMPLE_PREFIX.length)))
    .filter(Boolean)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

// 编辑待办：仅来自已提交的样张，未提交的圈选不进待办。
export function reviewTodos() {
  return samples().filter(sample => sample.status === 'submitted');
}

export function createSample(notice, marks) {
  if (!notice || !Array.isArray(marks) || marks.length === 0) {
    throw new Error('请先在正式简报中圈出样张段落。');
  }
  const signature = markSignature(marks);
  const duplicate = samples().find(sample => sameNoticeIdentity(sample.notice, notice)
    && sample.markSignature === signature);
  if (duplicate) return duplicate;
  const sample = {
    id: crypto.randomUUID(),
    status: 'submitted',
    submittedAt: new Date().toISOString(),
    notice: {
      version: notice.version,
      buildId: notice.buildId,
      publishedAt: notice.publishedAt,
      markup: notice.markup,
    },

    marks: stableMarks(marks),
    markSignature: signature,
    reviews: [],
    closed: false,
  };
  localStorage.setItem(sampleKey(sample.id), JSON.stringify(sample));
  return sample;
}

export function closeSample(id) {
  const sample = readSample(id);
  if (!sample) return undefined;
  const updated = { ...sample, closed: true };
  localStorage.setItem(sampleKey(id), JSON.stringify(updated));
  return updated;
}

export function reopenSample(id) {
  const sample = readSample(id);
  if (!sample) return undefined;
  const updated = { ...sample, closed: false };
  localStorage.setItem(sampleKey(id), JSON.stringify(updated));
  return updated;
}

// 同一样张同一核准键只保留最新决定；待办在仍有未核圈选时保留。
export function recordReview(id, markKey, decision, reason = '') {
  const sample = readSample(id);
  if (!sample || sample.status !== 'submitted') throw new Error('样张不存在或已不可复核。');
  if (decision !== 'approved' && decision !== 'rejected') throw new Error('请选择核准或驳回。');
  const reviews = sample.reviews.filter(review => review.key !== markKey);
  reviews.push({
    key: markKey,
    decision,
    reason: reason.trim().slice(0, 200),
    decidedAt: new Date().toISOString(),
  });
  const updated = { ...sample, reviews };
  localStorage.setItem(sampleKey(id), JSON.stringify(updated));
  return updated;
}

export function reviewDecision(sample, markKey) {
  return sample.reviews.filter(review => review.key === markKey).at(-1);
}

export function reviewableMarks(sample) {
  return sample.marks.map(mark => ({
    mark,
    key: markKey(mark),
    decision: reviewDecision(sample, markKey(mark)),
  }));
}

export function markKey(mark) {
  return JSON.stringify({ text: mark.text, emphasis: mark.emphasis, slot: mark.slot });
}

// 核准注册表：同一文字+强调+段落位置的最新决定为“已核准”才计入。
export function approvalRegistry() {
  const registry = new Map();
  for (const sample of samples()) {
    for (const mark of sample.marks) {
      const key = markKey(mark);
      const decision = reviewDecision(sample, key);
      if (decision) registry.set(key, decision.decision === 'approved' ? 'approved' : null);
      else if (!registry.has(key)) registry.set(key, undefined);
    }
  }
  // 编辑可就新增同词段落（如东门接驳）登记决定，这些键同样进入注册表。
  for (const sample of samples()) {
    for (const review of sample.reviews) {
      if (!registry.has(review.key)) {
        registry.set(review.key, review.decision === 'approved' ? 'approved' : null);
      }
    }
  }
  return registry;
}

export function saveEditorNote(id, text) {
  const note = text.trim().slice(0, 500);
  localStorage.setItem(NOTE_PREFIX + id, note);
  return note;
}

export function readEditorNote(id) {
  return localStorage.getItem(NOTE_PREFIX + id) ?? '';
}
