import { renderBulletin } from './bulletin.js';
import { NOTICE_STORAGE_KEY, publishNotice, readableNotices, withdrawNotice } from './notices.js';
import { readReceipts } from './release-evidence.js';
import {
  CORRECTION_PREFIX, completeCorrection, corrections, readCorrection, reviewCorrectionAgainstCurrent, sameNotice,
} from './notice-corrections.js';
import { ATTACHMENTS, saveAttachment } from './reader-attachment.js';
import {
  readEditorNote, reviewTodos, reviewableMarks, recordReview, saveEditorNote,
} from './proof-store.js';
import { evaluateProofGate } from './proof-gate.js';

const draft = document.querySelector('#draft');
const article = document.querySelector('#published');
const version = document.querySelector('#receipt-version');
const publish = document.querySelector('#publish-notice');
const withdraw = document.querySelector('#withdraw-notice');
const result = document.querySelector('#notice-result');
const correctionChoice = document.querySelector('#pending-correction');
const correctionDetail = document.querySelector('#correction-detail');
const correctionHistory = document.querySelector('#correction-history');
const correctionRecheck = document.querySelector('#correction-recheck');
const correctionCurrent = document.querySelector('#correction-recheck-current');
const correctionSource = document.querySelector('#correction-recheck-source');
const correctionLatest = document.querySelector('#correction-recheck-latest');
const correctionAccept = document.querySelector('#correction-recheck-accept');
const correctionStatus = document.querySelector('#correction-recheck-result');
const attachmentForm = document.querySelector('#reader-attachment-form');
const attachmentPrimary = document.querySelector('#reader-attachment-primary');
const attachmentFallback = document.querySelector('#reader-attachment-fallback');
const attachmentStatus = document.querySelector('#reader-attachment-status');
const DRAFT_KEY = 'field-bulletin';
const DEFAULT_DRAFT = '<p>北岭步道开放</p>';
let recheckEdition;

draft.value = localStorage.getItem(DRAFT_KEY) ?? DEFAULT_DRAFT;
renderBulletin(article, draft.value);
document.querySelector('#save').addEventListener('click', () => {
  localStorage.setItem(DRAFT_KEY, draft.value);
  renderBulletin(article, draft.value);
  updateProofGate();
});

function loadVersions() {
  const current = version.value;
  const options = Object.keys(readReceipts()).map(key => new Option(key, key));
  version.replaceChildren(...options);
  if (options.some(option => option.value === current)) version.value = current;
  publish.disabled = options.length === 0;
  withdraw.disabled = options.length === 0;
  if (!options.length) result.textContent = '请先在发布包验收签发公开回执。';
}

function showCorrection() {
  const correction = readCorrection(correctionChoice.value);
  correctionDetail.textContent = correction
    ? `${correction.source.version} 于 ${correction.source.publishedAt} 发布：${correction.message}`
    : '';
  const current = readableNotices().find(notice => notice.version === version.value);
  const recheck = correction && !correction.resolved && current
    && correction.source.version === current.version && !sameNotice(correction.source, current);
  recheckEdition = recheck ? current : undefined;
  correctionRecheck.hidden = !recheck;
  correctionStatus.textContent = '';
  if (!recheck) return;
  const reviewed = sameNotice(correction.reviewedAgainst, current);
  correctionCurrent.textContent = `现刊发布时间 ${current.publishedAt}`;
  renderBulletin(correctionSource, correction.source.markup);
  renderBulletin(correctionLatest, current.markup);
  correctionAccept.disabled = reviewed;
  if (reviewed) correctionStatus.textContent = '已复核现刊，可随更正发布办结原勘误。';
}

function loadCorrections() {
  const selected = correctionChoice.value;
  const records = corrections();
  const options = records.filter(record => !record.resolved)
    .map(record => new Option(`${record.source.version} · ${record.id}`, record.id));
  correctionChoice.replaceChildren(new Option('不随本次发布处理', ''), ...options);
  if (options.some(option => option.value === selected)) correctionChoice.value = selected;
  correctionHistory.replaceChildren(...records.map(record => {
    const item = document.createElement('li');
    const status = record.resolved ? `已办结于 ${record.resolved.publishedAt}` : '待处理';
    item.textContent = `${record.id} · ${record.source.version} · ${status} · ${record.message}`;
    return item;
  }));
  showCorrection();
}

correctionChoice.addEventListener('change', showCorrection);
version.addEventListener('change', showCorrection);

correctionAccept.addEventListener('click', () => {
  try {
    reviewCorrectionAgainstCurrent(correctionChoice.value, recheckEdition);
    showCorrection();
  } catch (error) {
    showCorrection();
    correctionStatus.textContent = error.message;
  }
});

const proofTodo = document.querySelector('#proof-todo');
const proofMeta = document.querySelector('#proof-meta');
const proofSnapshot = document.querySelector('#proof-snapshot');
const proofMarkChoice = document.querySelector('#proof-mark-choice');
const proofDecision = document.querySelector('#proof-decision');
const proofNote = document.querySelector('#proof-note');
const proofReview = document.querySelector('#proof-review');
const proofReviewResult = document.querySelector('#proof-review-result');
const proofReviewList = document.querySelector('#proof-review-list');
const proofGate = document.querySelector('#proof-gate');

function currentProofTodo() {
  return reviewTodos().find(sample => sample.id === proofTodo.value);
}

function loadProofTodos() {
  const selected = proofTodo.value;
  const todos = reviewTodos();
  proofTodo.replaceChildren(new Option('选择待复核样张', ''),
    ...todos.map(sample => new Option(`${sample.notice.version} · ${sample.id}`, sample.id)));
  if (todos.some(sample => sample.id === selected)) proofTodo.value = selected;
  showProofTodo();
}

function showProofTodo() {
  const sample = currentProofTodo();
  if (!sample) {
    proofMeta.textContent = '';
    proofSnapshot.replaceChildren();
    proofMarkChoice.replaceChildren();
    proofReviewList.replaceChildren();
    proofReview.disabled = true;
    updateProofGate();
    return;
  }
  proofReview.disabled = false;
  proofMeta.textContent = `样张 ${sample.id}，依据 ${sample.notice.version} 于 ${sample.notice.publishedAt} 的正式发布。`;
  renderBulletin(proofSnapshot, sample.notice.markup);
  const rows = reviewableMarks(sample);
  proofMarkChoice.replaceChildren(...rows.map(({ mark, key }) =>
    new Option(`「${mark.text}」· ${{ strong: '加粗', em: '斜体', plain: '常规' }[mark.emphasis]}`, key)));
  proofReviewList.replaceChildren(...rows.map(({ mark, decision }) => {
    const item = document.createElement('li');
    const state = decision?.decision === 'approved' ? '已核准' : decision?.decision === 'rejected' ? '已驳回' : '待复核';
    item.textContent = `「${mark.text}」（${{ strong: '加粗', em: '斜体', plain: '常规' }[mark.emphasis]}）· ${state}`
      + (decision?.reason ? ` · 编审说明：${decision.reason}` : '');
    return item;
  }));
  proofNote.value = readEditorNote(sample.id);
  updateProofGate();
}

function updateProofGate() {
  const gate = evaluateProofGate(article.innerHTML, document);
  if (gate.allowed) {
    proofGate.textContent = '样张闸门通过：圈选段落均已按现稿核准，可以正式发稿。';
  } else {
    proofGate.textContent = '样张闸门未过：' + gate.blockers.map(block => `「${block.text}」${block.reason}`).join('；');
  }
  return gate;
}

proofTodo.addEventListener('change', showProofTodo);
proofReview.addEventListener('click', () => {
  const sample = currentProofTodo();
  if (!sample) return;
  try {
    recordReview(sample.id, proofMarkChoice.value, proofDecision.value, proofNote.value);
    saveEditorNote(sample.id, proofNote.value);
    loadProofTodos();
    proofReviewResult.textContent = '本处复核决定已登记，决定只按该文字、强调和段落位置生效。';
  } catch (error) {
    proofReviewResult.textContent = error.message;
  }
});

publish.addEventListener('click', () => {
  const saved = localStorage.getItem(DRAFT_KEY);
  if (saved == null || draft.value !== saved) {
    result.textContent = '请先保存当前简报。';
    return;
  }
  if (!article.textContent.trim()) {
    result.textContent = '没有可发布的简报内容。';
    return;
  }
  const gate = updateProofGate();
  if (!gate.allowed) {
    result.textContent = `样张闸门未过，暂不能正式发稿：${gate.blockers.map(block => `「${block.text}」${block.reason}`).join('；')}`;
    return;
  }
  const selectedCorrection = correctionChoice.value;
  const correction = selectedCorrection ? readCorrection(selectedCorrection) : undefined;
  if (selectedCorrection) {
    const current = readableNotices().find(notice => notice.version === version.value);
    if (!correction || correction.resolved ||
        (!sameNotice(current, correction.source) && !sameNotice(current, correction.reviewedAgainst))) {
      result.textContent = '这条勘误与当前正式稿不一致，请核对后重新选择。';
      return;
    }
    if (current.markup === article.innerHTML) {
      result.textContent = '正文未更正，勘误仍待处理。';
      return;
    }
  }

  const notice = publishNotice(version.value, article.innerHTML);
  if (!notice) {
    result.textContent = '当前版本的公开回执已失效。';
    return;
  }
  if (correction) {
    completeCorrection(correction, notice);
    loadCorrections();
  } else {
    showCorrection();
  }
  result.textContent = `${notice.version} 读者简报已发布。${correction ? ' 勘误已办结。' : ''}`;
});

withdraw.addEventListener('click', () => {
  result.textContent = withdrawNotice(version.value) ? `${version.value} 读者简报已撤回。` : '该版本尚无读者简报。';
  showCorrection();
});

for (const [key, item] of Object.entries(ATTACHMENTS)) {
  attachmentPrimary.add(new Option(item.title, key));
  attachmentFallback.add(new Option(item.title, key));
}
attachmentFallback.value = 'accessible';
attachmentForm.addEventListener('submit', event => {
  event.preventDefault();
  const notice = readableNotices().find(entry => entry.version === version.value);
  if (!notice) {
    attachmentStatus.textContent = '请先正式发布所选版本。';
    return;
  }
  try {
    saveAttachment(notice, attachmentPrimary.value, attachmentFallback.value);
    attachmentStatus.textContent = `已为 ${notice.version} 的本次正式简报登记现场说明。`;
  } catch (error) {
    attachmentStatus.textContent = error.message;
  }
});

window.addEventListener('storage', event => {
  if (!event.key) return;
  if (event.key.startsWith(CORRECTION_PREFIX)) {
    loadCorrections();
  } else if (event.key.startsWith('release-verify-desk:proof-sample:')) {
    loadProofTodos();
  } else if (event.key === NOTICE_STORAGE_KEY) {
    showCorrection();
    updateProofGate();
  } else if (event.key !== DRAFT_KEY) {
    loadVersions();
    showCorrection();
    updateProofGate();
  }
});

loadVersions();
loadCorrections();
loadProofTodos();
