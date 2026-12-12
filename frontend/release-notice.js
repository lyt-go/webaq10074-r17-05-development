import { renderBulletin } from './bulletin.js';
import { readableNotices } from './notices.js';
import { createDelivery, downloadDelivery } from './handover-store.js';
import { CORRECTION_PREFIX, correctionPublication, readCorrection, submitCorrection } from './notice-corrections.js';
import { ATTACHMENT_STORAGE, attachmentFor, openAttachment } from './reader-attachment.js';
import { createReaderArrival } from './reader-arrival.js';
import {
  applyMarks, bindProofCopy, clearMarks, describeSelection, markedText,
} from './proof-selection.js';
import {
  closeSample, createSample, readSample, reopenSample, reviewDecision, reviewableMarks,
} from './proof-store.js';

const params = new URLSearchParams(location.search);
const version = document.querySelector('#reader-version');
const requestedVersion = params.get('version') ?? '';
const noticeArticle = document.querySelector('#reader-notice');
const status = document.querySelector('#reader-state');
const download = document.querySelector('#download-handover');
const openCorrection = document.querySelector('#open-correction');
const correctionForm = document.querySelector('#correction-form');
const correctionComment = document.querySelector('#correction-comment');
const correctionTarget = document.querySelector('#correction-target');
const correctionResult = document.querySelector('#correction-result');
const correctionLookup = document.querySelector('#correction-lookup');
const correctionLookupId = document.querySelector('#correction-lookup-id');
const correctionLookupResult = document.querySelector('#correction-lookup-result');
const correctionPublished = document.querySelector('#correction-published');
const correctionDownload = document.querySelector('#download-corrected-notice');
const attachmentSection = document.querySelector('#reader-attachment');
const attachmentOpen = document.querySelector('#reader-attachment-open');
const attachmentResult = document.querySelector('#reader-attachment-result');
const attachmentDocument = document.querySelector('#reader-attachment-document');
const attachmentTitle = document.querySelector('#reader-attachment-title');
const attachmentText = document.querySelector('#reader-attachment-text');
const arrival = createReaderArrival();

let displayedNotice;
let correctionSource;
let displayedAttachmentKey = '';
let selectedAttachment;
let attachmentRequest;
let lookedUpId;

const proofMode = params.get('proof') === '1';
const proofPanel = document.querySelector('#proof-panel');
const proofEntryResult = document.querySelector('#proof-entry-result');
const proofContext = document.querySelector('#proof-context');
const proofSnapshot = document.querySelector('#proof-snapshot');
const proofMarks = document.querySelector('#proof-marks');
const proofResult = document.querySelector('#proof-result');
const proofReopenForm = document.querySelector('#proof-reopen-form');
const proofReopenId = document.querySelector('#proof-reopen-id');
let proofNotice;          // 冻结的发布快照依据
let proofSample;          // 已提交并持久化的样张
let pendingMarks = [];    // 尚未提交的圈选，仅留在当前窗口

function currentSample() {
  if (!proofSample) return undefined;
  const persisted = readSample(proofSample.id);
  if (persisted) proofSample = persisted;
  return proofSample;
}

function renderProof() {
  if (!proofMode || !proofNotice) return;
  const sample = currentSample();
  renderBulletin(proofSnapshot, proofNotice.markup);
  applyMarks(proofSnapshot, sample ? sample.marks : pendingMarks);
  const rows = sample ? reviewableMarks(sample) : pendingMarks.map(mark => ({ mark, key: '', decision: undefined }));
  proofMarks.replaceChildren(...rows.map(({ mark, decision }) => {
    const item = document.createElement('li');
    const emphasis = { strong: '加粗', em: '斜体', plain: '常规' }[mark.emphasis];
    const state = decision?.decision === 'approved' ? '已核准'
      : decision?.decision === 'rejected' ? '已驳回' : '待复核';
    item.textContent = `「${mark.text}」（${emphasis}）· ${state}`;
    return item;
  }));
  proofContext.textContent = `样张依据 ${proofNotice.version} 于 ${proofNotice.publishedAt} 发布的正式稿。`
    + (proofSample ? ` 样张编号 ${proofSample.id}。` : ' 尚未提交，圈选只留在当前窗口。');
}

function showCorrectionResult() {
  correctionPublished.hidden = true;
  correctionPublished.replaceChildren();
  correctionDownload.hidden = true;
  correctionLookupResult.textContent = '';
  if (!lookedUpId) return;
  const correction = readCorrection(lookedUpId);
  if (!correction) {
    correctionLookupResult.textContent = '本机没有这个勘误编号。';
    return;
  }
  if (!correction.resolved) {
    correctionLookupResult.textContent = `勘误 ${correction.id} 待处理。`;
    return;
  }
  const published = correctionPublication(correction);
  correctionLookupResult.textContent = `勘误 ${correction.id} 已办结于 ${correction.resolved.publishedAt}。`;
  if (!published) {
    correctionLookupResult.textContent += '本次办结稿已不在当前公开简报中。';
    return;
  }
  renderBulletin(correctionPublished, published.markup);
  correctionPublished.hidden = false;
  correctionDownload.hidden = false;
}

correctionLookup.addEventListener('submit', event => {
  event.preventDefault();
  lookedUpId = correctionLookupId.value.trim().toLowerCase();
  showCorrectionResult();
});

correctionLookupId.addEventListener('input', () => {
  lookedUpId = undefined;
  showCorrectionResult();
});

correctionDownload.addEventListener('click', () => {
  const published = lookedUpId && correctionPublication(readCorrection(lookedUpId));
  if (published) downloadDelivery(createDelivery(published, correctionPublished.innerHTML));
  else showCorrectionResult();
});

function refreshAttachment(notice) {
  const record = attachmentFor(notice);
  const key = record ? JSON.stringify([notice.version, notice.publishedAt, notice.buildId, record]) : '';
  if (key === displayedAttachmentKey) return;
  attachmentRequest?.abort();
  attachmentRequest = undefined;
  selectedAttachment = undefined;
  displayedAttachmentKey = key;
  attachmentSection.hidden = !record;
  attachmentOpen.disabled = false;
  attachmentDocument.hidden = true;
  attachmentResult.textContent = '';
  attachmentTitle.textContent = '';
  attachmentText.textContent = '';
}

function showNotice() {
  const notice = readableNotices().find(entry => entry.version === version.value);
  displayedNotice = notice;
  arrival.refresh(notice);
  refreshAttachment(notice);
  download.disabled = !notice;
  openCorrection.disabled = !notice;
  if (!notice) {
    status.textContent = '当前没有可读简报。';
    noticeArticle.replaceChildren();
    return;
  }
  status.textContent = `${notice.version} 已发布。`;
  renderBulletin(noticeArticle, notice.markup);
  if (proofMode && !proofNotice) {
    proofNotice = notice;
    proofPanel.hidden = false;
    document.querySelector('#open-proof').parentElement.hidden = true;
    renderProof();
  }
}

function refresh() {
  const selected = version.value || requestedVersion;
  const notices = readableNotices();
  version.replaceChildren(...notices.map(notice => new Option(notice.version, notice.version)));
  if (notices.some(notice => notice.version === selected)) version.value = selected;
  showNotice();
}

openCorrection.addEventListener('click', () => {
  if (!displayedNotice) return;
  correctionSource = displayedNotice;
  correctionTarget.textContent = `针对 ${correctionSource.version} 于 ${correctionSource.publishedAt} 发布的简报。`;
  correctionResult.textContent = '';
  correctionForm.hidden = false;
  correctionComment.focus();
});

document.querySelector('#cancel-correction').addEventListener('click', () => {
  correctionForm.hidden = true;
  correctionForm.reset();
  correctionSource = undefined;
  correctionResult.textContent = '';
});

correctionForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!correctionSource) return;
  try {
    const correction = submitCorrection(correctionSource, correctionComment.value);
    correctionResult.textContent = `已提交勘误，编号 ${correction.id}。`;
    correctionLookupId.value = correction.id;
    lookedUpId = correction.id;
    showCorrectionResult();
    correctionForm.hidden = true;
    correctionForm.reset();
    correctionSource = undefined;
  } catch (error) {
    correctionResult.textContent = error.message;
  }
});

attachmentOpen.addEventListener('click', async () => {
  const record = attachmentFor(displayedNotice);
  if (!record || attachmentRequest) return;
  const request = new AbortController();
  attachmentRequest = request;
  selectedAttachment = undefined;
  attachmentOpen.disabled = true;
  attachmentDocument.hidden = true;
  attachmentResult.textContent = '正在打开现场说明。';
  try {
    let item;
    let fromFallback = false;
    try {
      item = await openAttachment(record.primary, request.signal);
    } catch (error) {
      if (request.signal.aborted) return;
      item = await openAttachment(record.fallback, request.signal);
      fromFallback = true;
    }
    if (attachmentRequest !== request) return;
    selectedAttachment = item;
    attachmentTitle.textContent = item.title;
    attachmentText.textContent = item.text;
    attachmentDocument.hidden = false;
    attachmentResult.textContent = fromFallback ? '已打开备用说明。' : '已打开主要说明。';
  } catch (error) {
    if (attachmentRequest === request) attachmentResult.textContent = error.message;
  } finally {
    if (attachmentRequest === request) {
      attachmentRequest = undefined;
      attachmentOpen.disabled = false;
    }
  }
});

document.querySelector('#reader-attachment-download').addEventListener('click', () => {
  if (!selectedAttachment) return;
  const { title, text } = selectedAttachment;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

bindProofCopy(proofSnapshot);

document.querySelector('#proof-mark').addEventListener('click', () => {
  if (!proofNotice) return;
  if (currentSample()) {
    proofResult.textContent = '样张已提交，不能再改圈选；关闭后重开仍按原次发布核对。';
    return;
  }
  const mark = describeSelection(proofSnapshot);
  if (!mark) {
    proofResult.textContent = '请先在样张快照内圈出一段文字。';
    return;
  }
  pendingMarks.push(mark);
  applyMarks(proofSnapshot, pendingMarks);
  renderProof();
  proofResult.textContent = `已圈入「${mark.text}」，尚未提交。`;
});

document.querySelector('#proof-clear-marks').addEventListener('click', () => {
  if (currentSample()) return;
  pendingMarks = [];
  clearMarks(proofSnapshot);
  renderProof();
});

document.querySelector('#proof-submit').addEventListener('click', () => {
  if (!proofNotice) return;
  const existing = currentSample();
  if (existing) {
    proofResult.textContent = `样张 ${existing.id} 已提交，编辑待办只保留这一条。`;
    return;
  }
  try {
    proofSample = createSample(proofNotice, pendingMarks);
    pendingMarks = [];
    renderProof();
    proofResult.textContent = `样张已提交，编号 ${proofSample.id}，复核待办已同步到编辑台。`;
  } catch (error) {
    proofResult.textContent = error.message;
  }
});

document.querySelector('#proof-correction').addEventListener('click', () => {
  if (!displayedNotice) return;
  correctionSource = displayedNotice;
  correctionTarget.textContent = `在样张窗口内对现刊 ${correctionSource.version} 于 ${correctionSource.publishedAt} 发布的接驳提出勘误。`;
  correctionResult.textContent = '';
  correctionForm.hidden = false;
  correctionComment.focus();
});

document.querySelector('#proof-download').addEventListener('click', () => {
  if (!proofNotice) return;
  const sample = currentSample();
  const marks = sample ? sample.marks : pendingMarks;
  if (!marks.length) {
    proofResult.textContent = '还没有圈选可带走的段落。';
    return;
  }
  // 带走的样张只呈现已获准的段落、文字与强调；未获准内容不进入交件。
  const carried = sample
    ? reviewableMarks(sample).filter(entry => entry.decision?.decision === 'approved').map(entry => entry.mark)
    : [];
  if (!carried.length) {
    proofResult.textContent = '还没有获准段落，暂无可带走的样张。';
    return;
  }
  const visible = carried.map(mark => mark.emphasis === 'strong' ? `<strong>${mark.text}</strong>`
    : mark.emphasis === 'em' ? `<em>${mark.text}</em>` : mark.text).join('');
  downloadDelivery(createDelivery(proofNotice, visible));
});

document.querySelector('#proof-close').addEventListener('click', () => {
  if (proofSample) closeSample(proofSample.id);
  proofPanel.hidden = true;
  proofResult.textContent = '样张已关闭，正式读者页不受影响；可凭编号重开。';
});

proofReopenForm.addEventListener('submit', event => {
  event.preventDefault();
  const sample = readSample(proofReopenId.value.trim().toLowerCase());
  if (!sample) {
    proofEntryResult.textContent = '本机没有这个样张编号。';
    return;
  }
  if (!proofMode) {
    location.href = `./release-notice.html?proof=1&sample=${encodeURIComponent(sample.id)}`;
    return;
  }
  proofSample = sample;
  proofNotice = sample.notice;
  reopenSample(sample.id);
  proofSample = readSample(sample.id);
  proofPanel.hidden = false;
  renderProof();
  proofEntryResult.textContent = `已按原次发布重开样张 ${sample.id}。`;
});

function openSampleFromQuery() {
  const sampleId = params.get('sample');
  if (!proofMode || !sampleId) return;
  const sample = readSample(sampleId);
  if (!sample) {
    proofEntryResult.textContent = '本机没有这个样张编号。';
    return;
  }
  proofSample = sample;
  proofNotice = sample.notice;
  proofPanel.hidden = false;
  document.querySelector('#open-proof').parentElement.hidden = true;
  renderProof();
}

window.addEventListener('storage', event => {
  if (event.key?.startsWith('release-verify-desk:proof-sample:')) {
    if (proofSample) {
      const updated = readSample(proofSample.id);
      if (updated) {
        proofSample = updated;
        renderProof();
      }
    }
    return;
  }
  if (event.key === ATTACHMENT_STORAGE) {
    refreshAttachment(displayedNotice);
    return;
  }
  if (event.key?.startsWith(CORRECTION_PREFIX)) {
    if (event.key === CORRECTION_PREFIX + lookedUpId) showCorrectionResult();
    return;
  }
  refresh();
  showCorrectionResult();
  if (proofMode && proofSample) {
    const updated = readSample(proofSample.id);
    if (updated) {
      proofSample = updated;
      renderProof();
    }
  }
});
version.addEventListener('change', showNotice);
download.addEventListener('click', () => {
  const current = readableNotices().find(entry => entry.version === version.value);
  if (current) downloadDelivery(createDelivery(current, noticeArticle.innerHTML));
});
refresh();
openSampleFromQuery();
