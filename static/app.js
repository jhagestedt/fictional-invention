const $ = (selector) => document.querySelector(selector);
const list = $('#task-list');
const dialog = $('#task-dialog');
const form = $('#task-form');
let filter = 'all';
let editingId = null;
let searchTimer;
let toastTimer;

const icons = {
  edit: '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m12.8 4.2 3 3M4 16l3.5-.7 8.9-8.9a1.7 1.7 0 0 0-2.4-2.4l-8.9 8.9L4 16Z"/></svg>',
  delete: '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 6h11m-9.5 0 .7 10h5.6l.7-10M8 6V4h4v2m-3 3v4m2-4v4"/></svg>'
};

function escapeHTML(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

async function request(url, options = {}) {
  const response = await fetch(url, {headers: {'Content-Type': 'application/json'}, ...options});
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Something went wrong. Please try again.');
  }
  return response.status === 204 ? null : response.json();
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2500);
}

function formatDate(dateString) {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'}).format(date);
}

function updateDate() {
  const today = new Date();
  $('#top-date').textContent = new Intl.DateTimeFormat(undefined, {weekday: 'short', month: 'short', day: 'numeric'}).format(today);
  $('#date-card-value').textContent = new Intl.DateTimeFormat(undefined, {weekday: 'long', month: 'short', day: 'numeric'}).format(today);
}

async function refresh() {
  const query = new URLSearchParams({status: filter});
  const search = $('#search-input').value.trim();
  if (search) query.set('q', search);
  try {
    const [{tasks}, stats] = await Promise.all([request(`/api/tasks?${query}`), request('/api/stats')]);
    render(tasks);
    $('#all-count').textContent = stats.total;
    $('#active-count').textContent = stats.active;
    $('#completed-count').textContent = stats.completed;
    $('#task-total').textContent = tasks.length;
    const progress = stats.total ? Math.round(stats.completed / stats.total * 100) : 0;
    $('#progress-bar').style.width = `${progress}%`;
    $('#progress-label').textContent = `${progress}%`;
  } catch (error) {
    list.innerHTML = `<div class="empty-state"><div class="empty-illustration">!</div><h3>Couldn't load your tasks</h3><p>${escapeHTML(error.message)}</p><button class="empty-action" onclick="refresh()">Try again</button></div>`;
  }
}

function render(tasks) {
  const names = {all: 'Your tasks', active: 'To do', completed: 'Completed tasks'};
  $('#list-heading').textContent = names[filter];
  $('#crumb-label').textContent = filter === 'all' ? 'All tasks' : names[filter];
  const noneCopy = filter === 'completed'
    ? ['Nothing completed just yet', 'Finish a task and it’ll find a home here.']
    : filter === 'active'
      ? ['You’re all caught up', 'A clear list. A little breathing room.']
      : ['A fresh start', 'Add your first task and make today yours.'];
  if (!tasks.length) {
    const searched = $('#search-input').value.trim();
    list.innerHTML = `<div class="empty-state"><div class="empty-illustration">${searched ? '⌕' : '✳'}</div><h3>${searched ? 'No matches found' : noneCopy[0]}</h3><p>${searched ? 'Try another search, or clear your search.' : noneCopy[1]}</p>${filter !== 'completed' && !searched ? '<button class="empty-action" data-add>＋ &nbsp;Create your first task</button>' : ''}</div>`;
    return;
  }
  list.innerHTML = tasks.map((task, index) => `
    <article class="task-row ${task.completed ? 'is-complete' : ''}" style="animation-delay:${Math.min(index * 25, 180)}ms">
      <input class="task-check" type="checkbox" aria-label="Mark ${escapeHTML(task.title)} ${task.completed ? 'incomplete' : 'complete'}" data-complete="${task.id}" ${task.completed ? 'checked' : ''}>
      <div class="task-copy"><span class="task-name" data-edit="${task.id}" title="Edit task">${escapeHTML(task.title)}</span>${task.description ? `<div class="task-description">${escapeHTML(task.description)}</div>` : ''}</div>
      <span class="task-meta">${task.completed ? 'Done' : 'Added'} ${formatDate(task.updated_at)}</span>
      <div class="task-actions"><button class="task-action" data-edit="${task.id}" aria-label="Edit ${escapeHTML(task.title)}" title="Edit task">${icons.edit}</button><button class="task-action" data-delete="${task.id}" aria-label="Delete ${escapeHTML(task.title)}" title="Delete task">${icons.delete}</button></div>
    </article>`).join('');
}

function setFilter(next) {
  filter = next;
  document.querySelectorAll('[data-filter]').forEach((button) => button.classList.toggle('selected', button.dataset.filter === next));
  document.querySelectorAll('.nav-item[data-filter]').forEach((button) => button.classList.toggle('active', button.dataset.filter === next));
  refresh();
}

function openDialog(task = null) {
  editingId = task?.id ?? null;
  $('#dialog-eyebrow').textContent = task ? 'A SMALL TWEAK' : 'A NEW BEGINNING';
  $('#dialog-title').textContent = task ? 'Edit your task' : 'Create a task';
  $('#save-button').innerHTML = task ? 'Save changes <span>↗</span>' : 'Add task <span>↗</span>';
  $('#task-title').value = task?.title ?? '';
  $('#task-description').value = task?.description ?? '';
  dialog.showModal();
  requestAnimationFrame(() => $('#task-title').focus());
}

document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => setFilter(button.dataset.filter)));
$('#add-button').addEventListener('click', () => openDialog());
$('#close-dialog').addEventListener('click', () => dialog.close());
$('#cancel-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = {title: $('#task-title').value.trim(), description: $('#task-description').value.trim()};
  if (!payload.title) return $('#task-title').focus();
  const button = $('#save-button');
  button.disabled = true;
  try {
    await request(editingId ? `/api/tasks/${editingId}` : '/api/tasks', {method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(payload)});
    dialog.close();
    showToast(editingId ? 'Task updated. Looking good.' : 'Task added. You’ve got this.');
    await refresh();
  } catch (error) { showToast(error.message); }
  finally { button.disabled = false; }
});
list.addEventListener('click', async (event) => {
  const add = event.target.closest('[data-add]');
  if (add) return openDialog();
  const edit = event.target.closest('[data-edit]');
  if (edit) {
    try {
      const {tasks} = await request('/api/tasks');
      const task = tasks.find((item) => item.id === Number(edit.dataset.edit));
      if (task) openDialog(task);
    } catch (error) { showToast(error.message); }
    return;
  }
  const remove = event.target.closest('[data-delete]');
  if (remove) {
    try {
      await request(`/api/tasks/${remove.dataset.delete}`, {method: 'DELETE'});
      showToast('Task removed.');
      refresh();
    } catch (error) { showToast(error.message); }
  }
});
list.addEventListener('change', async (event) => {
  const checkbox = event.target.closest('[data-complete]');
  if (!checkbox) return;
  try {
    await request(`/api/tasks/${checkbox.dataset.complete}`, {method: 'PATCH', body: JSON.stringify({completed: checkbox.checked})});
    showToast(checkbox.checked ? 'Nicely done. One more thing in the clear.' : 'Task moved back to your list.');
    refresh();
  } catch (error) { showToast(error.message); refresh(); }
});
$('#search-input').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(refresh, 180); });
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#search-input').focus(); }
  if (event.key === 'Escape' && dialog.open) dialog.close();
});
$('#help-button').addEventListener('click', () => showToast('Daylight keeps your tasks on this device. Your data is saved locally.'));
updateDate();
refresh();
