// 定期支出の予定と入力の型は、記録するまでは items に入れない。
let pendingEntry = null;

function dueDate(rule, monthValue) {
  const [year, monthNumber] = monthValue.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return monthValue + "-" + String(Math.min(rule.day, lastDay)).padStart(2, "0");
}

function bookedEntry(id, monthValue) {
  return db.items.find(item => item.repeatId === id && item.repeatMonth === monthValue);
}

function openSavedDialog(type) {
  const values = entryValues();
  if (!values || (type === "recurring" && values.k !== "out")) return;
  const recurring = type === "recurring";
  const date = $("#date").value || DSUI.today();
  const original = db.items.find(item => item.id === editing);
  // 記録済みの明細から作るときは、その翌月から。同じ支払いを再度候補に出さない。
  const earliest = original ? addDays(original.d.slice(0, 7) + "-01", 32).slice(0, 7) : "";
  $("#savedTitle").textContent = recurring ? "毎月の定期支出にする" : "入力の型に保存";
  $("#savedSummary").textContent = [yen(values.amt), values.cat || "振替", accName(values.acc)].join(" · ");
  $("#savedName").value = (values.memo || values.cat || "振替").slice(0, 60);
  $("#scheduleFields").hidden = !recurring;
  $("#firstMonth").min = earliest;
  $("#firstMonth").value = date.slice(0, 7) < earliest ? earliest : date.slice(0, 7);
  $("#payDay").value = Number(date.slice(-2));
  pendingEntry = { type, values };
  $("#savedDialog").showModal();
  $("#savedName").select();
}

async function saveEntryPreset() {
  if (saving || !pendingEntry || !$("#savedName").reportValidity()) return;
  const { type, values } = pendingEntry;
  const name = $("#savedName").value.trim();
  if (!name) { $("#savedName").focus(); return; }
  const entry = { id: crypto.randomUUID(), name, values };
  if (type === "recurring") {
    if (!$("#firstMonth").reportValidity() || !$("#payDay").reportValidity()) return;
    entry.start = $("#firstMonth").value;
    entry.day = Number($("#payDay").value);
  }
  if (!(await save({ [type]: [...db[type], entry] }))) return;
  $("#savedDialog").close();
  if (type === "recurring") {
    month.set(entry.start);
    if (!inScope(entry.values)) scope.set(entry.values.biz ? "biz" : "home");
    resetForm();
  } else {
    render();
  }
  DSUI.toast(type === "recurring" ? "定期支出を追加しました" : "入力の型を保存しました");
}

function useTemplate(id) {
  const preset = db.templates.find(entry => entry.id === id);
  if (!preset) return;
  const date = editing ? DSUI.today() : $("#date").value || DSUI.today();
  resetForm();
  const values = { ...preset.values };
  if (!db.accounts.some(a => a.id === values.acc) || (values.k === "move" && !db.accounts.some(a => a.id === values.to))) {
    values.acc = null;
    values.to = null;
    DSUI.toast("型に保存した口座が削除されています。口座を選び直してください");
  }
  fillEntry(values, date);
  $("#amt").focus();
}

async function bookRecurring(id) {
  const rule = db.recurring.find(entry => entry.id === id);
  const selected = month.value;
  if (!rule || selected < rule.start || bookedEntry(id, selected)) return;
  if (!db.accounts.some(account => account.id === rule.values.acc)) {
    DSUI.toast("この定期支出の口座が削除されています。新しい口座で定期支出を作り直してください");
    return;
  }
  const item = { ...rule.values, memo: rule.values.memo || rule.name, id: crypto.randomUUID(), d: dueDate(rule, selected),
    repeatId: id, repeatMonth: selected };
  if (!(await save({ items: [...db.items, item] }))) return;
  render();
  DSUI.toast(rule.name + "を記録しました");
}

function renderSavedEntries() {
  $("#templates").hidden = db.templates.length === 0;
  $("#templates").innerHTML = "<strong>入力の型</strong>" + db.templates.map(entry =>
    `<button type="button" class="ds-btn sm" data-template="${esc(entry.id)}">${esc(entry.name)}</button>`
  ).join("");
  const selected = month.value;
  const rules = db.recurring.filter(rule => rule.start <= selected && inScope(rule.values))
    .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, "ja"));
  $("#recurringCard").hidden = rules.length === 0;
  const pending = rules.filter(rule => !bookedEntry(rule.id, selected)).length;
  $("#repeatCount").textContent = pending ? `未記録 ${pending}件` : "すべて記録済み";
  $("#recurring").innerHTML = rules.map(rule => {
    const booked = bookedEntry(rule.id, selected);
    const due = dueDate(rule, selected);
    const action = booked ? '<span class="ds-tag">記録済み</span>'
      : `<button type="button" class="ds-btn sm" data-book="${esc(rule.id)}" aria-label="${esc(rule.name)}を記録する">記録する</button>`;
    return `<div class="repeat-row"><div class="repeat-title"><strong>${esc(rule.name)}</strong><small>${dayLabel(due)} · ${esc(accName(rule.values.acc))}</small></div><b class="ds-num">${yen(booked ? booked.amt : rule.values.amt)}</b>${action}</div>`;
  }).join("");

  $("#savedSettings").hidden = !db.templates.length && !db.recurring.length;
  $("#savedList").innerHTML = ["templates", "recurring"].map(type => db[type].map(entry =>
    `<div class="repeat-row"><div class="repeat-title"><strong>${esc(entry.name)}</strong><small>${type === "templates" ? "入力の型" : "毎月" + Number(entry.day) + "日"} · ${yen(entry.values.amt)}</small></div><button type="button" class="ds-btn sm" data-type="${type}" data-remove="${esc(entry.id)}">削除</button></div>`
  ).join("")).join("");
}

function wireSavedEntries() {
  $("#makeTemplate").onclick = () => openSavedDialog("templates");
  $("#makeRecurring").onclick = () => openSavedDialog("recurring");
  $("#confirmSaved").onclick = saveEntryPreset;
  $("#dismissSaved").onclick = () => $("#savedDialog").close();
  $("#savedDialog").addEventListener("close", () => {
    pendingEntry = null;
    $("#savedError").textContent = "";
  });
  $("#templates").onclick = event => {
    const button = event.target.closest("[data-template]");
    if (button) useTemplate(button.dataset.template);
  };
  $("#recurring").onclick = event => {
    const button = event.target.closest("[data-book]");
    if (button) bookRecurring(button.dataset.book);
  };
  $("#savedList").onclick = async event => {
    const button = event.target.closest("[data-remove]");
    if (!button) return;
    const { type, remove } = button.dataset;
    const entry = db[type].find(value => value.id === remove);
    if (!entry || !await DSUI.confirm(entry.name + "を削除しますか？", { body: "記録済みの明細は残ります。", ok: "削除", danger: true })) return;
    if (await save({ [type]: db[type].filter(value => value.id !== remove) })) render();
  };
}
