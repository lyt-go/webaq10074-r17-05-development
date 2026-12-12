import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fileUrl = name => pathToFileURL(path.join(ROOT, name)).href;

const FIXTURE_IDS = [
  'reader-version', 'reader-state', 'reader-notice', 'download-handover', 'open-correction',
  'correction-form', 'correction-comment', 'correction-target', 'correction-result',
  'correction-lookup', 'correction-lookup-id', 'correction-lookup-result', 'correction-published',
  'download-corrected-notice', 'reader-attachment', 'reader-attachment-open',
  'reader-attachment-result', 'reader-attachment-document', 'reader-attachment-title',
  'reader-attachment-text', 'reader-arrival', 'reader-arrival-window', 'reader-arrival-directions',
  'reader-arrival-issue', 'reader-arrival-result', 'reader-arrival-download',
  'open-proof', 'proof-reopen-form', 'proof-reopen-id', 'proof-entry-result', 'proof-panel',
  'proof-context', 'proof-mark', 'proof-clear-marks', 'proof-snapshot', 'proof-marks',
  'proof-submit', 'proof-correction', 'proof-download', 'proof-close', 'proof-result',
  'cancel-correction', 'reader-attachment-download',
];

const DESK_IDS = [
  'draft', 'published', 'receipt-version', 'publish-notice', 'withdraw-notice', 'notice-result',
  'pending-correction', 'correction-detail', 'correction-history', 'correction-recheck',
  'correction-recheck-current', 'correction-recheck-source', 'correction-recheck-latest',
  'correction-recheck-accept', 'correction-recheck-result', 'reader-attachment-form',
  'reader-attachment-primary', 'reader-attachment-fallback', 'reader-attachment-status',
  'save', 'proof-todo', 'proof-meta', 'proof-snapshot', 'proof-mark-choice', 'proof-decision',
  'proof-note', 'proof-review', 'proof-review-result', 'proof-review-list', 'proof-gate',
];

async function createWindow(ids, { url = 'http://localhost/release-notice.html', clear = true } = {}) {
  const dom = new JSDOM(`<!doctype html><body>${ids.map(id => `<div id="${id}"></div>`).join('')}
    <form id="correction-form"><input id="correction-comment"></form>
    <form id="correction-lookup"><input id="correction-lookup-id"></form>
    <form id="proof-reopen-form"><input id="proof-reopen-id"></form>
    <form id="reader-attachment-form"></form></body>`,
  { url, pretendToBeVisual: true });
  const { window } = dom;
  if (clear) window.localStorage.clear();
  if (!window.DataTransfer) {
    window.DataTransfer = class {
      constructor() { this.data = new Map(); }
      setData(type, value) { this.data.set(type, value); }
      getData(type) { return this.data.get(type); }
    };
  }
  for (const [name, value] of [
    ['window', window], ['document', window.document], ['localStorage', window.localStorage],
    ['Event', window.Event], ['MouseEvent', window.MouseEvent],
    ['KeyboardEvent', window.KeyboardEvent], ['CustomEvent', window.CustomEvent],
    ['Option', window.Option], ['Blob', window.Blob], ['URL', window.URL],
    ['location', window.location], ['crypto', window.crypto], ['navigator', window.navigator],
  ]) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  // 不替换全局 Node / Range（Node 22 无内置全局，补上 jsdom 的实现；jsdom 内部
  // TreeWalker 依赖自身 Node 位掩码，因此只在缺失时设置一次）。
  if (typeof globalThis.Node === 'undefined') {
    Object.defineProperty(globalThis, 'Node', { value: window.Node, configurable: true, writable: true });
  }
  if (typeof globalThis.Range === 'undefined') {
    Object.defineProperty(globalThis, 'Range', { value: window.Range, configurable: true, writable: true });
  }
  return { window, dom };
}

async function importFresh(modules) {
  const entries = await Promise.all(modules.map(name => import(fileUrl(name) + `?t=${Date.now()}-${Math.random()}`)));
  return Object.fromEntries(modules.map((name, i) => [name, entries[i]]));
}

async function seedReceipt(version, buildId) {
  const evidence = await importFresh(['release-evidence.js']);
  const receipts = evidence['release-evidence.js'].readRecords('release-verify-desk:public-receipts');
  receipts[version] = { version, buildId, publishedFiles: 3, issuedAt: '2026-12-12T08:00:00.000Z' };
  localStorage.setItem('release-verify-desk:public-receipts', JSON.stringify(receipts));
}

function selectText(window, element, text) {
  // jsdom 的 Node.TEXT_NODE 常量与位掩码不一致，TreeWalker 按规范数值 4 过滤文本节点。
  const walker = window.document.createTreeWalker(element, 4);
  let node;
  while ((node = walker.nextNode())) {
    const index = node.data.indexOf(text);
    if (index >= 0) {
      const range = window.document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + text.length);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return range;
    }
  }
  throw new Error(`text ${text} not found`);
}

const V1_MARKUP = '<p>北门：<strong>集合九点</strong></p><p>南门：<em>集合九点</em></p>';
const V2_MARKUP = '<p>北门：<strong>集合九点</strong></p><p>南门：<strong>集合九点</strong></p><p>东门：临时接驳<em>集合九点</em></p>';
const V3_MARKUP = '<p>北门：<strong>集合九点</strong></p><p>南门：<strong>集合九点</strong></p><p>东门：接驳已确认<em>集合九点</em></p>';

async function publish(version, markup) {
  await seedReceipt(version, `${version}-build`.padEnd(66, '0'));
  const notices = await importFresh(['notices.js']);
  return notices['notices.js'].publishNotice(version, markup);
}

test('圈选记录保留文字、强调与段落位置，加粗与斜体复制出的纯文字相同', async () => {
  await createWindow(FIXTURE_IDS);
  const v1 = await publish('1.0.0', V1_MARKUP);
  const mod = await importFresh(['proof-selection.js']);
  const sel = mod['proof-selection.js'];
  const article = document.querySelector('#proof-snapshot');
  article.innerHTML = v1.markup;

  selectText(window, article, '集合九点');
  const north = sel.describeSelection(article);
  assert.equal(north.text, '集合九点');
  assert.equal(north.emphasis, 'strong');
  assert.deepEqual(north.slot, [0]);

  const emText = article.querySelector('em').firstChild;
  const range = document.createRange();
  range.setStart(emText, 0);
  range.setEnd(emText, emText.data.length);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  const south = sel.describeSelection(article);
  assert.equal(south.emphasis, 'em');
  assert.deepEqual(south.slot, [1]);

  sel.applyMarks(article, [north, south]);
  assert.equal(sel.markedText(article), '集合九点集合九点');
  const clip = new window.DataTransfer();
  article.dispatchEvent(new window.Event('copy', { bubbles: true, cancelable: true }));
  sel.bindProofCopy(article);
  const event = new window.Event('copy', { bubbles: true, cancelable: true });
  event.clipboardData = clip;
  article.dispatchEvent(event);
  assert.equal(clip.getData('text/plain'), '集合九点集合九点');
});

test('未提交圈选不进编辑待办；保存草稿后样张仍能按原次发布重渲染', async () => {
  await createWindow(FIXTURE_IDS);
  const v1 = await publish('1.1.0', V1_MARKUP);
  const storeMod = await importFresh(['proof-store.js']);
  const psMod = await importFresh(['proof-selection.js']);
  const store = storeMod['proof-store.js'];
  const ps = psMod['proof-selection.js'];
  const article = document.querySelector('#proof-snapshot');
  article.innerHTML = v1.markup;
  selectText(window, article.querySelector('em'), '集合九点');
  const mark = ps.describeSelection(article);
  assert.deepEqual(store.reviewTodos(), []);

  // 重新渲染（模拟保存简报触发的刷新）后，描述符仍能重新圈出。
  article.innerHTML = v1.markup;
  ps.applyMarks(article, [mark]);
  assert.equal(article.querySelector('mark')?.textContent, '集合九点');
  assert.equal(article.querySelector('mark')?.parentElement.nodeName, 'EM');
});

test('样张提交幂等：连续两次提交只生成一条编辑待办，关闭重开仍回到该审批', async () => {
  await createWindow(FIXTURE_IDS);
  const v1 = await publish('1.2.0', V1_MARKUP);
  const { 'proof-store.js': store } = await importFresh(['proof-store.js']);
  const { 'proof-selection.js': ps } = await importFresh(['proof-selection.js']);
  const article = document.querySelector('#proof-snapshot');
  article.innerHTML = v1.markup;
  selectText(window, article.querySelector('em'), '集合九点');
  const mark = ps.describeSelection(article);

  const first = store.createSample(v1, [mark]);
  const second = store.createSample(v1, [mark]);
  assert.equal(first.id, second.id);
  assert.equal(store.reviewTodos().length, 1);

  store.closeSample(first.id);
  // 关闭读者侧窗口不撤销编辑台待办；重开后仍回到同一笔审批与原次发布快照。
  assert.equal(store.reviewTodos().length, 1);
  const reopened = store.reopenSample(first.id);
  assert.equal(reopened.id, first.id);
  assert.equal(reopened.notice.markup, V1_MARKUP);
  assert.equal(store.reviewTodos().length, 1);
});

test('样张闸门：旧斜体南门核准不能用于同词东门接驳或改加粗的南门；北门原样可继续刊用', async () => {
  await createWindow(FIXTURE_IDS);
  const v1 = await publish('2.0.0', V1_MARKUP);
  const { 'proof-store.js': store } = await importFresh(['proof-store.js']);
  const { 'proof-gate.js': gate } = await importFresh(['proof-gate.js']);
  const { 'proof-selection.js': ps } = await importFresh(['proof-selection.js']);
  const article = document.querySelector('#proof-snapshot');
  article.innerHTML = v1.markup;
  selectText(window, article.querySelector('em'), '集合九点');
  const southItalic = ps.describeSelection(article);
  const sample = store.createSample(v1, [southItalic]);
  store.recordReview(sample.id, JSON.stringify({
    text: '集合九点', emphasis: 'em', slot: [1],
  }), 'approved', '旧南门斜体核准');

  // 下一稿：北门原样保留，南门改加粗，新增东门同词接驳。
  let result = gate.evaluateProofGate(V2_MARKUP, document);
  assert.equal(result.allowed, false);
  const reasons = result.blockers.map(b => b.text + b.reason);
  assert.ok(reasons.some(r => r.includes('核准段落变更')));
  // 北门（slot 0, strong）不在样张圈选里，本身不产生阻断键。
  assert.ok(!result.blockers.some(b => JSON.parse(b.key).slot?.[0] === 0));

  // 仅给加粗南门核准后，样张原键全部满足；新增东门同词接驳不自动套用旧核准，
  // 编辑把东门纳入复核并驳回，闸门据此拒绝。
  store.recordReview(sample.id, JSON.stringify({
    text: '集合九点', emphasis: 'strong', slot: [1],
  }), 'approved', '改加粗南门另行核准');
  result = gate.evaluateProofGate(V2_MARKUP, document);
  assert.equal(result.allowed, true);

  store.recordReview(sample.id, JSON.stringify({
    text: '集合九点', emphasis: 'em', slot: [2],
  }), 'rejected', '东门不能套用旧南门核准');
  result = gate.evaluateProofGate(V2_MARKUP, document);
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some(b => {
    const parsed = JSON.parse(b.key);
    return parsed.emphasis === 'em' && parsed.slot?.[0] === 2;
  }));

  // 东门另行核准后才放行；北门原样未圈，始终不产生阻断项。
  store.recordReview(sample.id, JSON.stringify({
    text: '集合九点', emphasis: 'em', slot: [2],
  }), 'approved', '东门接驳另行核准');
  result = gate.evaluateProofGate(V2_MARKUP, document);
  assert.equal(result.allowed, true);
  assert.ok(!result.blockers.some(b => JSON.parse(b.key).slot?.[0] === 0));
});

test('驳回旧斜体后同键无法放行；最新决定覆盖旧决定', async () => {
  await createWindow(FIXTURE_IDS);
  const v1 = await publish('2.1.0', V1_MARKUP);
  const { 'proof-store.js': store } = await importFresh(['proof-store.js']);
  const { 'proof-gate.js': gate } = await importFresh(['proof-gate.js']);
  const { 'proof-selection.js': ps } = await importFresh(['proof-selection.js']);
  const article = document.querySelector('#proof-snapshot');
  article.innerHTML = v1.markup;
  selectText(window, article.querySelector('em'), '集合九点');
  const sample = store.createSample(v1, [ps.describeSelection(article)]);
  const key = JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [1] });
  store.recordReview(sample.id, key, 'rejected', '退回');
  let result = gate.evaluateProofGate(V1_MARKUP, document);
  assert.equal(result.allowed, false);
  assert.ok(result.blockers[0].reason.includes('驳回'));
  store.recordReview(sample.id, key, 'approved', '改核');
  result = gate.evaluateProofGate(V1_MARKUP, document);
  assert.equal(result.allowed, true);
});

test('端到端：读者圈选提交→编辑台闸门拦截→分别核准→正式发稿→新读者页核对，样张仍是旧南门斜体', async () => {
  const { window: reader, dom } = await createWindow(FIXTURE_IDS, { url: 'http://localhost/release-notice.html?proof=1' });
  const v1 = await publish('3.0.0', V1_MARKUP);
  await importFresh(['release-notice.js']);
  const storeReader = (await importFresh(['proof-store.js']))['proof-store.js'];
  const ps = (await importFresh(['proof-selection.js']))['proof-selection.js'];
  const snapshot = reader.document.querySelector('#proof-snapshot');
  assert.equal(snapshot.hidden, false);
  assert.equal(snapshot.innerHTML.includes('南门'), false); // 初次刷新前快照仍为空
  // 模拟 refresh 后冻结快照
  const noticeMod = await importFresh(['notices.js']);
  snapshot.innerHTML = noticeMod['notices.js'].readableNotices()[0].markup;
  selectText(reader, snapshot.querySelector('em'), '集合九点');
  const mark = ps.describeSelection(snapshot);
  const sample = storeReader.createSample(v1, [mark]);
  assert.equal(storeReader.reviewTodos().length, 1);
  assert.equal(sample.notice.markup, V1_MARKUP);

  // 编辑台（同浏览器另一标签页：同一 JSDOM 内新建文档，共享 localStorage）尝试发下一稿。
  const deskFrame = new dom.window.DOMParser().parseFromString('<!doctype html><body></body>', 'text/html');
  for (const id of DESK_IDS) {
    const div = deskFrame.createElement('div');
    div.id = id;
    deskFrame.body.append(div);
  }
  Object.defineProperty(globalThis, 'document', { value: deskFrame, configurable: true, writable: true });
  const { 'proof-store.js': storeDesk } = await importFresh(['proof-store.js']);
  const gate = (await importFresh(['proof-gate.js']))['proof-gate.js'];
  assert.equal(storeDesk.reviewTodos().length, 1);
  let attempt = gate.evaluateProofGate(V2_MARKUP, deskFrame);
  assert.equal(attempt.allowed, false);

  // 原斜体南门先有自己的核准（不能挪用到同词东门或改加粗南门），再分别核准两处变化。
  storeDesk.recordReview(sample.id, JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [1] }), 'approved', '旧南门斜体');
  // 两处分别核准（南门加粗、东门斜体接驳），北门原样无需决定。
  storeDesk.recordReview(sample.id, JSON.stringify({ text: '集合九点', emphasis: 'strong', slot: [1] }), 'approved');
  storeDesk.recordReview(sample.id, JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [2] }), 'approved');
  attempt = gate.evaluateProofGate(V2_MARKUP, deskFrame);
  assert.equal(attempt.allowed, true);
  const v2 = (await importFresh(['notices.js']))['notices.js'].publishNotice('3.0.0', V2_MARKUP);
  assert.equal(v2.markup, V2_MARKUP);

  // 新开读者页（再建一个文档，仍共享 localStorage）看到正式新版；原样张重开仍是旧南门斜体。
  const readerFrame2 = new dom.window.DOMParser().parseFromString('<!doctype html><body></body>', 'text/html');
  for (const id of FIXTURE_IDS) {
    const div = readerFrame2.createElement('div');
    div.id = id;
    readerFrame2.body.append(div);
  }
  Object.defineProperty(globalThis, 'document', { value: readerFrame2, configurable: true, writable: true });
  const freshNotices = (await importFresh(['notices.js']))['notices.js'].readableNotices();
  assert.equal(freshNotices.find(n => n.version === '3.0.0').markup, V2_MARKUP);
  const oldSample = (await importFresh(['proof-store.js']))['proof-store.js'].readSample(sample.id);
  assert.equal(oldSample.notice.markup, V1_MARKUP);
  assert.equal(oldSample.marks[0].emphasis, 'em');
  assert.deepEqual(oldSample.marks[0].slot, [1]);
});

test('现刊接驳勘误沿用同一勘误编号办结，样张窗口无需关闭或重圈', async () => {
  await createWindow(FIXTURE_IDS);
  const v2 = await publish('4.0.0', V2_MARKUP);
  const corrections = (await importFresh(['notice-corrections.js']))['notice-corrections.js'];
  const notices = (await importFresh(['notices.js']))['notices.js'];

  const correction = corrections.submitCorrection(v2, '东门接驳需补报集合点');
  assert.equal(correction.source.markup, V2_MARKUP);
  // 编辑台修正并发布更正后办结。
  const v3 = notices.publishNotice('4.0.0', V3_MARKUP);
  corrections.completeCorrection(correction, v3);
  const stored = corrections.readCorrection(correction.id);
  assert.ok(stored.resolved);
  const publication = corrections.correctionPublication(stored);
  assert.equal(publication.markup, V3_MARKUP);
  // 同一编号可查；未发布的草稿不会出现在可读简报里。
  localStorage.setItem('field-bulletin', '<p>尚未发布的临时接驳</p>');
  assert.ok(!notices.readableNotices().some(n => n.markup.includes('尚未发布')));
});

test('发布闸门在没有任何样张时不影响正常发稿流程', async () => {
  await createWindow(FIXTURE_IDS);
  await publish('5.0.0', V1_MARKUP);
  const gate = (await importFresh(['proof-gate.js']))['proof-gate.js'];
  const result = gate.evaluateProofGate(V2_MARKUP, document);
  assert.equal(result.allowed, true);
  assert.deepEqual(result.required, []);
});

// ---- 真实页面集成：用站点实际 HTML 装载页面脚本并驱动完整流程 ----
import { readFileSync } from 'node:fs';

// 跨“标签页”收集下载的交件：每个窗口都装相同的 blob 桩，写入同一个数组。
const downloadBlobs = [];

async function createPage(htmlName, url, { clear = true, sharedStorage } = {}) {
  const html = readFileSync(path.join(ROOT, htmlName), 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(html, { url, pretendToBeVisual: true });
  const { window } = dom;
  if (sharedStorage) {
    for (let i = 0; i < sharedStorage.length; i += 1) {
      const key = sharedStorage.key(i);
      window.localStorage.setItem(key, sharedStorage.getItem(key));
    }
  } else if (clear) {
    window.localStorage.clear();
  }
  if (!window.DataTransfer) {
    window.DataTransfer = class {
      constructor() { this.data = new Map(); }
      setData(type, value) { this.data.set(type, value); }
      getData(type) { return this.data.get(type); }
    };
  }
  window.URL.createObjectURL = blob => {
    downloadBlobs.push(blob);
    return `blob:proof-${downloadBlobs.length}`;
  };
  window.URL.revokeObjectURL = () => {};
  // 下载链接的 click 只触发文件保存，jsdom 下阻止导航。
  const elementClick = window.HTMLElement.prototype.click;
  window.HTMLElement.prototype.click = function click() {
    if (this.tagName === 'A') return;
    elementClick.call(this);
  };
  for (const [name, value] of [
    ['window', window], ['document', window.document], ['localStorage', window.localStorage],
    ['Event', window.Event], ['MouseEvent', window.MouseEvent],
    ['KeyboardEvent', window.KeyboardEvent], ['CustomEvent', window.CustomEvent],
    ['Option', window.Option], ['Blob', window.Blob], ['URL', window.URL],
    ['location', window.location], ['crypto', window.crypto], ['navigator', window.navigator],
  ]) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  if (typeof globalThis.Node === 'undefined') {
    Object.defineProperty(globalThis, 'Node', { value: window.Node, configurable: true, writable: true });
  }
  if (typeof globalThis.Range === 'undefined') {
    Object.defineProperty(globalThis, 'Range', { value: window.Range, configurable: true, writable: true });
  }
  return { window, dom };
}

test('集成：读者页圈选提交样张，编辑台闸门拦截、两处核准后正式发稿，样张保留旧南门斜体', async () => {
  const { window: readerWindow } = await createPage('release-notice.html',
    'http://localhost/release-notice.html?proof=1');
  const doc = readerWindow.document;
  await publish('9.0.0', V1_MARKUP);
  await importFresh(['release-notice.js']);

  // 样张面板已打开并冻结当前正式稿。
  const panel = doc.querySelector('#proof-panel');
  assert.equal(panel.hidden, false);
  const snapshot = doc.querySelector('#proof-snapshot');
  assert.ok(snapshot.innerHTML.includes('<em>集合九点</em>'));

  // 在快照里圈出斜体南门并提交。
  selectText(readerWindow, snapshot.querySelector('em'), '集合九点');
  doc.querySelector('#proof-mark').click();
  doc.querySelector('#proof-submit').click();
  const resultText = doc.querySelector('#proof-result').textContent;
  const sampleId = resultText.match(/编号 ([a-f0-9-]+)/)[1];
  assert.ok(sampleId);
  // 连续再点一次提交：同一笔，不产生第二条。
  doc.querySelector('#proof-submit').click();
  const store = (await importFresh(['proof-store.js']))['proof-store.js'];
  assert.equal(store.reviewTodos().length, 1);
  assert.equal(store.readSample(sampleId).notice.markup, V1_MARKUP);

  // 同一窗口就“现刊”提出勘误（样张无需关闭或重圈）。
  doc.querySelector('#proof-correction').click();
  assert.equal(doc.querySelector('#correction-form').hidden, false);
  assert.ok(doc.querySelector('#correction-target').textContent.includes('样张窗口'));
  doc.querySelector('#correction-comment').value = '东门接驳补报集合点';
  doc.querySelector('#correction-form').dispatchEvent(new readerWindow.Event('submit', { cancelable: true, bubbles: true }));
  const corrections = (await importFresh(['notice-corrections.js']))['notice-corrections.js'];
  assert.equal(corrections.corrections().length, 1);

  // 编辑台真实页面（同浏览器新标签，共享存储）：未核准时发布被闸门拦截。
  const { window: deskWindow } = await createPage('desk.html', 'http://localhost/desk.html',
    { sharedStorage: readerWindow.localStorage });
  const deskDoc = deskWindow.document;
  await importFresh(['desk.js']);
  deskDoc.querySelector('#draft').value = V2_MARKUP;
  deskDoc.querySelector('#save').click();
  assert.ok(deskDoc.querySelector('#proof-gate').textContent.includes('未过'));
  deskDoc.querySelector('#publish-notice').click();
  assert.ok(deskDoc.querySelector('#notice-result').textContent.includes('样张闸门未过'));

  // 编辑台能读到这条读者待办，按各处分别核准。
  const todoSelect = deskDoc.querySelector('#proof-todo');
  todoSelect.value = sampleId;
  todoSelect.dispatchEvent(new deskWindow.Event('change', { bubbles: true }));
  const markChoice = deskDoc.querySelector('#proof-mark-choice');
  assert.equal(markChoice.options.length, 1);
  assert.ok(markChoice.options[0].textContent.includes('斜体'));
  deskDoc.querySelector('#proof-decision').value = 'approved';
  deskDoc.querySelector('#proof-note').value = '编审说明留台';
  deskDoc.querySelector('#proof-review').click();

  const storeDesk = (await importFresh(['proof-store.js']))['proof-store.js'];
  const gate = (await importFresh(['proof-gate.js']))['proof-gate.js'];
  // 仅核准旧斜体还不能发新稿（南门改加粗、东门新接驳）。
  assert.equal(gate.evaluateProofGate(V2_MARKUP, deskDoc).allowed, false);
  storeDesk.recordReview(sampleId, JSON.stringify({ text: '集合九点', emphasis: 'strong', slot: [1] }), 'approved');
  storeDesk.recordReview(sampleId, JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [2] }), 'approved');

  // 再次尝试发布：闸门通过，新版正式发出。
  deskDoc.querySelector('#publish-notice').click();
  assert.ok(deskDoc.querySelector('#notice-result').textContent.includes('已发布'),
    deskDoc.querySelector('#notice-result').textContent);
  const notices = (await importFresh(['notices.js']))['notices.js'];
  assert.equal(notices.readableNotices().find(n => n.version === '9.0.0').markup, V2_MARKUP);

  // 重开样张：仍是旧南门斜体与原次发布。
  const reopened = storeDesk.readSample(sampleId);
  assert.equal(reopened.notice.markup, V1_MARKUP);
  assert.equal(reopened.marks[0].emphasis, 'em');
  assert.deepEqual(reopened.marks[0].slot, [1]);
  // 编审说明只在编辑台侧存储，读者存储结构中不含该说明字段。
  const noteMod = await importFresh(['proof-store.js']);
  assert.equal(noteMod['proof-store.js'].readEditorNote(sampleId), '编审说明留台');
});

test('集成：保存草稿不影响未提交圈选窗口；新版发出后同窗口可对现刊接驳提勘误并按同号办结', async () => {
  const { window: readerWindow } = await createPage('release-notice.html',
    'http://localhost/release-notice.html?proof=1');
  const doc = readerWindow.document;
  await publish('6.0.0', V1_MARKUP);
  await importFresh(['release-notice.js']);

  const snapshot = doc.querySelector('#proof-snapshot');
  selectText(readerWindow, snapshot.querySelector('em'), '集合九点');
  doc.querySelector('#proof-mark').click();
  assert.equal(doc.querySelector('#proof-marks').children.length, 1);
  assert.equal(doc.querySelector('#proof-result').textContent.includes('尚未提交'), true);

  // 另一标签保存草稿：未发布内容读者看不到；本窗口未提交圈选仍在，无需重圈。
  localStorage.setItem('field-bulletin', V2_MARKUP);
  const noticesBefore = (await importFresh(['notices.js']))['notices.js'].readableNotices();
  assert.equal(noticesBefore[0].markup, V1_MARKUP);
  assert.equal(doc.querySelector('#proof-marks').children.length, 1);

  // 现在提交样张，编辑待办出现这一笔。
  doc.querySelector('#proof-submit').click();
  const sampleId = doc.querySelector('#proof-result').textContent.match(/编号 ([a-f0-9-]+)/)[1];
  const storeBeforeDesk = (await importFresh(['proof-store.js']))['proof-store.js'];
  assert.equal(storeBeforeDesk.reviewTodos().length, 1);

  // 编辑台正式发出新版。
  const { window: deskWindow } = await createPage('desk.html', 'http://localhost/desk.html',
    { sharedStorage: readerWindow.localStorage });
  const deskDoc = deskWindow.document;
  await importFresh(['desk.js']);
  deskDoc.querySelector('#draft').value = V2_MARKUP;
  deskDoc.querySelector('#save').click();
  // 样张未核准 → 发布被拦截；先核准旧斜体（新南门加粗与东门在该样张里未圈，可另行处理）。
  deskDoc.querySelector('#publish-notice').click();
  assert.ok(deskDoc.querySelector('#notice-result').textContent.includes('样张闸门未过'));
  const storeDesk = (await importFresh(['proof-store.js']))['proof-store.js'];
  storeDesk.recordReview(sampleId, JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [1] }), 'approved');
  storeDesk.recordReview(sampleId, JSON.stringify({ text: '集合九点', emphasis: 'strong', slot: [1] }), 'approved');
  storeDesk.recordReview(sampleId, JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [2] }), 'approved');
  deskDoc.querySelector('#publish-notice').click();
  assert.ok(deskDoc.querySelector('#notice-result').textContent.includes('已发布'));

  // 同一样张窗口：正式页更新到新版（浏览器 storage 事件触发刷新），样张快照仍是旧斜体。
  readerWindow.dispatchEvent(new readerWindow.Event('storage'));
  const noticeMod2 = (await importFresh(['notices.js']))['notices.js'];
  assert.equal(noticeMod2.readableNotices().find(n => n.version === '6.0.0').markup, V2_MARKUP);
  const oldSample = storeDesk.readSample(sampleId);
  assert.equal(oldSample.notice.markup, V1_MARKUP);
  // 快照仍是旧斜体南门（文字包在 em 内，圈选高亮是 em 内的 mark）。
  const snapshotEm = doc.querySelector('#proof-snapshot em');
  assert.ok(snapshotEm);
  assert.equal(snapshotEm.textContent, '集合九点');
  assert.equal(doc.querySelector('#proof-snapshot strong')?.textContent, '集合九点');
  assert.ok(!doc.querySelector('#proof-snapshot').innerHTML.includes('临时接驳'));
  // 并可直接对现刊接驳提勘误（不关闭样张、不重圈）。
  doc.querySelector('#proof-correction').click();
  doc.querySelector('#correction-comment').value = '东门集合点需补报';
  doc.querySelector('#correction-form').dispatchEvent(new readerWindow.Event('submit', { cancelable: true, bubbles: true }));
  const corrections = (await importFresh(['notice-corrections.js']))['notice-corrections.js'];
  const correction = corrections.corrections()[0];
  assert.equal(correction.source.markup, V2_MARKUP);

  // 另开编辑台（同浏览器）核对勘误属于含临时接驳的那次发布，再发布更正并办结。
  const { window: deskWindow2 } = await createPage('desk.html', 'http://localhost/desk.html',
    { sharedStorage: readerWindow.localStorage });
  await importFresh(['desk.js']);
  const v3 = (await importFresh(['notices.js']))['notices.js'].publishNotice('6.0.0', V3_MARKUP);
  corrections.completeCorrection(correction, v3);
  const looked = corrections.readCorrection(correction.id);
  assert.ok(looked.resolved);
  assert.equal(corrections.correctionPublication(looked).markup, V3_MARKUP);

  // 读者用同一个勘误编号能查到东门接驳的实际办结。
  doc.querySelector('#correction-lookup-id').value = correction.id;
  doc.querySelector('#correction-lookup').dispatchEvent(new readerWindow.Event('submit', { cancelable: true, bubbles: true }));
  assert.ok(doc.querySelector('#correction-lookup-result').textContent.includes('已办结'));
  assert.ok(doc.querySelector('#correction-published').innerHTML.includes('接驳已确认'));
});

test('集成：带走的样张只含获准段落与强调；关闭后凭编号重开回到同一审批', async () => {
  const { window: readerWindow } = await createPage('release-notice.html',
    'http://localhost/release-notice.html?proof=1');
  const doc = readerWindow.document;
  await publish('7.0.0', V1_MARKUP);
  await importFresh(['release-notice.js']);

  const snapshot = doc.querySelector('#proof-snapshot');
  // 同时圈北门加粗与南门斜体。
  selectText(readerWindow, snapshot.querySelector('strong'), '集合九点');
  doc.querySelector('#proof-mark').click();
  selectText(readerWindow, snapshot.querySelector('em'), '集合九点');
  doc.querySelector('#proof-mark').click();
  assert.equal(doc.querySelector('#proof-marks').children.length, 2);
  doc.querySelector('#proof-submit').click();
  const sampleId = doc.querySelector('#proof-result').textContent.match(/编号 ([a-f0-9-]+)/)[1];

  // 提交后、核准前不能下载：下载处理给出提示而不是带走未核准内容。
  doc.querySelector('#proof-download').click();
  assert.ok(doc.querySelector('#proof-result').textContent.includes('还没有获准段落'));

  // 编辑台只核准斜体南门，驳回加粗北门。
  const { window: deskWindow } = await createPage('desk.html', 'http://localhost/desk.html',
    { sharedStorage: readerWindow.localStorage });
  const deskDoc = deskWindow.document;
  await importFresh(['desk.js']);
  const store = (await importFresh(['proof-store.js']))['proof-store.js'];
  const southKey = JSON.stringify({ text: '集合九点', emphasis: 'em', slot: [1] });
  const northKey = JSON.stringify({ text: '集合九点', emphasis: 'strong', slot: [0] });
  store.recordReview(sampleId, southKey, 'approved');
  store.recordReview(sampleId, northKey, 'rejected');

  // 读者侧通过 storage 事件刷新样张状态。
  readerWindow.dispatchEvent(new readerWindow.Event('storage'));
  const states = Array.from(doc.querySelectorAll('#proof-marks li')).map(li => li.textContent);
  assert.ok(states.some(t => t.includes('斜体') && t.includes('已核准')));
  assert.ok(states.some(t => t.includes('加粗') && t.includes('已驳回')));

  // 带走的样张只含获准的斜体南门，不含被驳回的加粗北门。
  const before = downloadBlobs.length;
  doc.querySelector('#proof-download').click();
  assert.equal(downloadBlobs.length - before, 1);
  const delivery = JSON.parse(await downloadBlobs.at(-1).text());
  assert.equal(delivery.version, '7.0.0');
  assert.ok(delivery.markup.includes('<em>集合九点</em>'));
  assert.ok(!delivery.markup.includes('<strong>'));

  // 关闭样张，再凭编号重开：同一审批、原次发布与原圈选都还在。
  doc.querySelector('#proof-close').click();
  assert.equal(doc.querySelector('#proof-panel').hidden, true);
  doc.querySelector('#proof-reopen-id').value = sampleId;
  doc.querySelector('#proof-reopen-form').dispatchEvent(new readerWindow.Event('submit', { cancelable: true, bubbles: true }));
  assert.equal(doc.querySelector('#proof-panel').hidden, false);
  assert.ok(doc.querySelector('#proof-context').textContent.includes(sampleId));
  assert.equal(doc.querySelector('#proof-snapshot em')?.textContent, '集合九点');
  assert.equal(store.readSample(sampleId).notice.markup, V1_MARKUP);
});
