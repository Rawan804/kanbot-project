import { ApiError } from '../lib/api-error';
import {
  STORY_POINTS,
  TODO_PRIORITIES,
  TODO_STATUSES,
  TODO_TYPES,
  type AuthResponse,
  type Sprint,
  type SprintStats,
  type StoryPoints,
  type Todo,
  type TodoPriority,
  type TodoStatus,
  type TodoType,
  type User,
} from '../types/api';
import { chatReply, generateDrafts, planSprint, sprintSummary } from './ai';
import { tokenStorage } from '../lib/token';
import { MOCK_LATENCY } from './config';
import { dayKey, nowIso } from './dates';
import { getDb, save } from './store';
import type { MockProject, MockSprint, MockUser } from './types';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type Json = Record<string, unknown>;

interface Ctx {
  params: string[];
  query: URLSearchParams;
  body: Json;
  user: MockUser;
}

interface Route {
  method: Method;
  pattern: RegExp;
  auth: boolean;
  run: (ctx: Ctx) => unknown;
}

// ───────────────────────────── Helpers ─────────────────────────────

const uid = (prefix: string) =>
  `${prefix}_${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 12)}`;

const fail = (status: number, code: string, message: string, details?: { path: string; message: string }[]) =>
  new ApiError(status, code, message, details);

class Validation {
  details: { path: string; message: string }[] = [];
  add(path: string, message: string): void {
    this.details.push({ path, message });
  }
  check(): void {
    if (this.details.length) throw fail(400, 'VALIDATION_ERROR', 'Validation failed', this.details);
  }
}

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(u: MockUser): User {
  return { id: u.id, name: u.name, email: u.email, createdAt: u.createdAt };
}

function statsOf(todos: Todo[]): SprintStats {
  const byStatus: Record<TodoStatus, number> = { todo: 0, in_progress: 0, in_review: 0, done: 0 };
  let totalPoints = 0;
  let donePoints = 0;
  for (const t of todos) {
    byStatus[t.status] += 1;
    totalPoints += t.storyPoints ?? 0;
    if (t.status === 'done') donePoints += t.storyPoints ?? 0;
  }
  return { totalTodos: todos.length, doneTodos: byStatus.done, totalPoints, donePoints, byStatus };
}

function toSprint(s: MockSprint): Sprint {
  const todos = getDb().todos.filter((t) => t.sprintId === s.id);
  return { ...s, stats: statsOf(todos) };
}

function toProject(p: MockProject) {
  const db = getDb();
  const todos = db.todos.filter((t) => t.projectId === p.id);
  const active = db.sprints.find((s) => s.projectId === p.id && s.status === 'active');
  return {
    id: p.id,
    name: p.name,
    key: p.key,
    description: p.description,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    stats: {
      backlogCount: todos.filter((t) => t.sprintId === null).length,
      totalTodos: todos.length,
      activeSprint: active ? { id: active.id, name: active.name } : null,
    },
  };
}

function ownProject(user: MockUser, id: string): MockProject {
  const p = getDb().projects.find((x) => x.id === id && x.userId === user.id);
  if (!p) throw fail(404, 'NOT_FOUND', 'Project not found');
  return p;
}

function ownSprint(user: MockUser, id: string): MockSprint {
  const s = getDb().sprints.find((x) => x.id === id);
  if (!s) throw fail(404, 'NOT_FOUND', 'Sprint not found');
  ownProject(user, s.projectId);
  return s;
}

function ownTodo(user: MockUser, id: string): Todo {
  const t = getDb().todos.find((x) => x.id === id);
  if (!t) throw fail(404, 'NOT_FOUND', 'Todo not found');
  ownProject(user, t.projectId);
  return t;
}

function touchProject(projectId: string): void {
  const p = getDb().projects.find((x) => x.id === projectId);
  if (p) p.updatedAt = nowIso();
}

// ── ordered lists: the backlog, or one status column of one sprint ──

function listOf(projectId: string, sprintId: string | null, status: TodoStatus): Todo[] {
  return getDb()
    .todos.filter(
      (t) =>
        t.projectId === projectId &&
        t.sprintId === sprintId &&
        (sprintId === null || t.status === status),
    )
    .sort((a, b) => a.order - b.order);
}

function renumber(list: Todo[]): void {
  list.forEach((t, i) => {
    t.order = i;
  });
}

/** Move a todo to (sprint, status) at `position`, fixing the order of both lists. */
function placeTodo(todo: Todo, sprintId: string | null, status: TodoStatus, position: number): void {
  renumber(listOf(todo.projectId, todo.sprintId, todo.status).filter((t) => t.id !== todo.id));

  todo.sprintId = sprintId;
  todo.status = status;
  const target = listOf(todo.projectId, sprintId, status).filter((t) => t.id !== todo.id);
  const at = Math.max(0, Math.min(Math.floor(position), target.length));
  target.splice(at, 0, todo);
  renumber(target);

  if (status === 'done') todo.completedAt ??= nowIso();
  else todo.completedAt = null;
  todo.updatedAt = nowIso();
}

// ───────────────────────────── Validation of todo bodies ─────────────────────────────

interface TodoFields {
  title?: string;
  description?: string;
  type?: TodoType;
  status?: TodoStatus;
  priority?: TodoPriority;
  storyPoints?: StoryPoints | null;
  labels?: string[];
  dueDate?: string | null;
  sprintId?: string | null;
}

function parseTodoFields(body: unknown, projectId: string, partial: boolean, prefix = ''): TodoFields {
  const v = new Validation();
  const out: TodoFields = {};
  const b = isObj(body) ? body : {};
  const at = (k: string) => `${prefix}${k}`;

  if ('title' in b || !partial) {
    const title = typeof b.title === 'string' ? b.title.trim() : '';
    if (title.length < 1 || title.length > 200) v.add(at('title'), 'Title must be 1\u2013200 characters');
    else out.title = title;
  }
  if (b.description !== undefined) {
    if (typeof b.description !== 'string' || b.description.length > 5000) v.add(at('description'), 'Description must be 5000 characters or fewer');
    else out.description = b.description;
  }
  const oneOf = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
    if (b[key] === undefined) return undefined;
    if (!allowed.includes(b[key] as T)) {
      v.add(at(key), `Must be one of: ${allowed.join(', ')}`);
      return undefined;
    }
    return b[key] as T;
  };
  out.type = oneOf('type', TODO_TYPES);
  out.status = oneOf('status', TODO_STATUSES);
  out.priority = oneOf('priority', TODO_PRIORITIES);

  if (b.storyPoints !== undefined) {
    if (b.storyPoints === null) out.storyPoints = null;
    else if (!STORY_POINTS.includes(b.storyPoints as StoryPoints)) v.add(at('storyPoints'), `Must be one of: ${STORY_POINTS.join(', ')}`);
    else out.storyPoints = b.storyPoints as StoryPoints;
  }
  if (b.labels !== undefined) {
    const ok =
      Array.isArray(b.labels) &&
      b.labels.length <= 10 &&
      b.labels.every((l) => typeof l === 'string' && l.trim().length > 0 && l.length <= 30);
    if (!ok) v.add(at('labels'), 'Up to 10 labels, each 1\u201330 characters');
    else out.labels = (b.labels as string[]).map((l) => l.trim());
  }
  if (b.dueDate !== undefined) {
    if (b.dueDate === null || b.dueDate === '') out.dueDate = null;
    else if (typeof b.dueDate !== 'string' || !DATE_RE.test(b.dueDate)) v.add(at('dueDate'), 'Use the format YYYY-MM-DD');
    else out.dueDate = b.dueDate;
  }
  if (b.sprintId !== undefined) {
    if (b.sprintId === null) out.sprintId = null;
    else if (typeof b.sprintId !== 'string' || !getDb().sprints.some((s) => s.id === b.sprintId && s.projectId === projectId)) {
      v.add(at('sprintId'), 'Sprint not found in this project');
    } else out.sprintId = b.sprintId;
  }
  v.check();
  return out;
}

function createTodoRecord(p: MockProject, f: TodoFields): Todo {
  p.todoCounter += 1;
  const status = f.status ?? 'todo';
  const sprintId = f.sprintId ?? null;
  const todo: Todo = {
    id: uid('t'),
    projectId: p.id,
    sprintId,
    key: `${p.key}-${p.todoCounter}`,
    title: f.title ?? 'Untitled',
    description: f.description ?? '',
    type: f.type ?? 'task',
    status,
    priority: f.priority ?? 'medium',
    storyPoints: f.storyPoints ?? null,
    labels: f.labels ?? [],
    dueDate: f.dueDate ?? null,
    order: listOf(p.id, sprintId, status).length,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    completedAt: status === 'done' ? nowIso() : null,
  };
  getDb().todos.push(todo);
  touchProject(p.id);
  return todo;
}

// ───────────────────────────── Projects ─────────────────────────────

function makeKey(userId: string, name: string, wanted?: string): string {
  const db = getDb();
  const taken = (k: string) => db.projects.some((p) => p.userId === userId && p.key === k);
  if (wanted) {
    if (taken(wanted)) throw fail(409, 'CONFLICT', `The key ${wanted} is already used by another project`);
    return wanted;
  }
  const words = name.split(/[^A-Za-z]+/).filter(Boolean);
  const letters = words.join('').toUpperCase();
  let base = words.length >= 2 ? words.map((w) => w[0]).join('').toUpperCase().slice(0, 6) : letters.slice(0, 3);
  if (base.length < 2) base = (letters + 'PRJ').slice(0, 3);
  let key = base;
  for (let i = 0; taken(key) && i < 26; i += 1) key = `${base.slice(0, 5)}${String.fromCharCode(65 + i)}`;
  return key;
}

function parseProject(body: unknown, partial: boolean) {
  const v = new Validation();
  const b = isObj(body) ? body : {};
  const out: { name?: string; key?: string; description?: string } = {};
  if ('name' in b || !partial) {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (name.length < 1 || name.length > 80) v.add('name', 'Name must be 1\u201380 characters');
    else out.name = name;
  }
  if (b.key !== undefined && b.key !== '') {
    if (typeof b.key !== 'string' || !/^[A-Za-z]{2,6}$/.test(b.key.trim())) v.add('key', 'Key must be 2\u20136 letters');
    else out.key = b.key.trim().toUpperCase();
  }
  if (b.description !== undefined) {
    if (typeof b.description !== 'string' || b.description.length > 500) v.add('description', 'Description must be 500 characters or fewer');
    else out.description = b.description;
  }
  v.check();
  return out;
}

// ───────────────────────────── Sprints ─────────────────────────────

function parseSprint(body: unknown, projectId: string, allowTodoIds: boolean) {
  const v = new Validation();
  const b = isObj(body) ? body : {};
  const out: { name?: string; goal?: string; startDate?: string | null; endDate?: string | null; todoIds?: string[] } = {};

  if (b.name !== undefined) {
    if (typeof b.name !== 'string' || b.name.trim().length < 1 || b.name.length > 80) v.add('name', 'Name must be 1\u201380 characters');
    else out.name = b.name.trim();
  }
  if (b.goal !== undefined) {
    if (typeof b.goal !== 'string' || b.goal.length > 300) v.add('goal', 'Goal must be 300 characters or fewer');
    else out.goal = b.goal;
  }
  for (const k of ['startDate', 'endDate'] as const) {
    const val = b[k];
    if (val === undefined) continue;
    if (val === null || val === '') out[k] = null;
    else if (typeof val !== 'string' || !DATE_RE.test(val)) v.add(k, 'Use the format YYYY-MM-DD');
    else out[k] = val;
  }
  if (out.startDate && out.endDate && out.endDate < out.startDate) v.add('endDate', 'End date must be on or after the start date');

  if (allowTodoIds && b.todoIds !== undefined) {
    const db = getDb();
    const ids = Array.isArray(b.todoIds) ? b.todoIds : null;
    if (!ids || ids.some((id) => typeof id !== 'string')) v.add('todoIds', 'Must be a list of todo ids');
    else if (ids.some((id) => !db.todos.some((t) => t.id === id && t.projectId === projectId && t.sprintId === null))) {
      v.add('todoIds', 'Every todo must be in this project\u2019s backlog');
    } else out.todoIds = ids as string[];
  }
  v.check();
  return out;
}

// ───────────────────────────── Routes ─────────────────────────────

const routes: Route[] = [];
const route = (method: Method, path: string, auth: boolean, run: (c: Ctx) => unknown) => {
  const pattern = new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`);
  routes.push({ method, pattern, auth, run });
};

// Health + auth
route('GET', '/health', false, () => ({ status: 'ok', version: 'mock', time: nowIso() }));

route('POST', '/auth/register', false, ({ body }) => {
  const v = new Validation();
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (name.length < 1 || name.length > 80) v.add('name', 'Name must be 1\u201380 characters');
  if (!EMAIL_RE.test(email)) v.add('email', 'Enter a valid email address');
  if (password.length < 8 || password.length > 200) v.add('password', 'Password must be 8\u2013200 characters');
  v.check();

  const db = getDb();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    throw fail(409, 'CONFLICT', 'An account with this email already exists');
  }
  const user: MockUser = { id: uid('u'), name, email, password, createdAt: nowIso() };
  db.users.push(user);
  save();
  return { token: `mock.${user.id}.${Date.now()}`, user: publicUser(user) } satisfies AuthResponse;
});

route('POST', '/auth/login', false, ({ body }) => {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const user = getDb().users.find((u) => u.email.toLowerCase() === email);
  if (!user || user.password !== password) throw fail(401, 'UNAUTHORIZED', 'Invalid email or password');
  return { token: `mock.${user.id}.${Date.now()}`, user: publicUser(user) } satisfies AuthResponse;
});

route('GET', '/auth/me', true, ({ user }) => ({ user: publicUser(user) }));

// Projects
route('GET', '/projects', true, ({ user }) => ({
  projects: getDb()
    .projects.filter((p) => p.userId === user.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(toProject),
}));

route('POST', '/projects', true, ({ user, body }) => {
  const f = parseProject(body, false);
  const p: MockProject = {
    id: uid('p'),
    userId: user.id,
    name: f.name ?? 'Untitled',
    key: makeKey(user.id, f.name ?? '', f.key),
    description: f.description ?? '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    todoCounter: 0,
    sprintCounter: 0,
  };
  getDb().projects.push(p);
  save();
  return { project: toProject(p) };
});

route('GET', '/projects/:id', true, ({ user, params }) => ({ project: toProject(ownProject(user, params[0])) }));

route('PATCH', '/projects/:id', true, ({ user, params, body }) => {
  const p = ownProject(user, params[0]);
  const f = parseProject(body, true);
  if (f.key && f.key !== p.key) {
    p.key = makeKey(user.id, p.name, f.key);
  }
  if (f.name !== undefined) p.name = f.name;
  if (f.description !== undefined) p.description = f.description;
  p.updatedAt = nowIso();
  save();
  return { project: toProject(p) };
});

route('DELETE', '/projects/:id', true, ({ user, params }) => {
  const p = ownProject(user, params[0]);
  const db = getDb();
  db.projects = db.projects.filter((x) => x.id !== p.id);
  db.sprints = db.sprints.filter((s) => s.projectId !== p.id);
  db.todos = db.todos.filter((t) => t.projectId !== p.id);
  save();
  return undefined;
});

// Todos
route('GET', '/projects/:id/todos', true, ({ user, params, query }) => {
  const p = ownProject(user, params[0]);
  const sprintId = query.get('sprintId');
  const status = query.get('status');
  const priority = query.get('priority');
  const type = query.get('type');
  const search = query.get('search')?.trim().toLowerCase();
  const todos = getDb()
    .todos.filter((t) => t.projectId === p.id)
    .filter((t) => (sprintId === null ? true : sprintId === 'backlog' ? t.sprintId === null : t.sprintId === sprintId))
    .filter((t) => !status || t.status === status)
    .filter((t) => !priority || t.priority === priority)
    .filter((t) => !type || t.type === type)
    .filter(
      (t) =>
        !search ||
        [t.key, t.title, t.description, ...t.labels].some((s) => s.toLowerCase().includes(search)),
    )
    .sort((a, b) => a.order - b.order);
  return { todos };
});

route('POST', '/projects/:id/todos', true, ({ user, params, body }) => {
  const p = ownProject(user, params[0]);
  const todo = createTodoRecord(p, parseTodoFields(body, p.id, false));
  save();
  return { todo };
});

route('POST', '/projects/:id/todos/bulk', true, ({ user, params, body }) => {
  const p = ownProject(user, params[0]);
  const items = Array.isArray(body.todos) ? body.todos : null;
  if (!items || items.length < 1 || items.length > 50) {
    throw fail(400, 'VALIDATION_ERROR', 'Validation failed', [{ path: 'todos', message: 'Send between 1 and 50 todos' }]);
  }
  const parsed = items.map((item, i) => parseTodoFields(item, p.id, false, `todos.${i}.`));
  const todos = parsed.map((f) => createTodoRecord(p, f));
  save();
  return { todos };
});

route('GET', '/todos/:id', true, ({ user, params }) => ({ todo: ownTodo(user, params[0]) }));

route('PATCH', '/todos/:id', true, ({ user, params, body }) => {
  const todo = ownTodo(user, params[0]);
  const f = parseTodoFields(body, todo.projectId, true);
  const { sprintId, status, ...plain } = f;
  Object.assign(todo, Object.fromEntries(Object.entries(plain).filter(([, val]) => val !== undefined)));

  const nextSprint = sprintId === undefined ? todo.sprintId : sprintId;
  const nextStatus = status ?? todo.status;
  if (nextSprint !== todo.sprintId || nextStatus !== todo.status) {
    placeTodo(todo, nextSprint, nextStatus, Number.MAX_SAFE_INTEGER);
  }
  todo.updatedAt = nowIso();
  touchProject(todo.projectId);
  save();
  return { todo };
});

route('DELETE', '/todos/:id', true, ({ user, params }) => {
  const todo = ownTodo(user, params[0]);
  const db = getDb();
  db.todos = db.todos.filter((t) => t.id !== todo.id);
  renumber(listOf(todo.projectId, todo.sprintId, todo.status));
  touchProject(todo.projectId);
  save();
  return undefined;
});

route('POST', '/todos/:id/move', true, ({ user, params, body }) => {
  const todo = ownTodo(user, params[0]);
  const v = new Validation();
  if (typeof body.position !== 'number' || !Number.isFinite(body.position) || body.position < 0) {
    v.add('position', 'Position must be a number, 0 or greater');
  }
  let sprintId = todo.sprintId;
  if (body.sprintId !== undefined) {
    if (body.sprintId === null) sprintId = null;
    else if (typeof body.sprintId === 'string' && getDb().sprints.some((s) => s.id === body.sprintId && s.projectId === todo.projectId)) {
      sprintId = body.sprintId;
    } else v.add('sprintId', 'Sprint not found in this project');
  }
  let status = todo.status;
  if (body.status !== undefined) {
    if (TODO_STATUSES.includes(body.status as TodoStatus)) status = body.status as TodoStatus;
    else v.add('status', `Must be one of: ${TODO_STATUSES.join(', ')}`);
  }
  v.check();
  placeTodo(todo, sprintId, status, body.position as number);
  touchProject(todo.projectId);
  save();
  return { todo };
});

// Sprints
route('GET', '/projects/:id/sprints', true, ({ user, params }) => {
  const p = ownProject(user, params[0]);
  const all = getDb().sprints.filter((s) => s.projectId === p.id);
  const active = all.filter((s) => s.status === 'active');
  const planned = all.filter((s) => s.status === 'planned').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = all.filter((s) => s.status === 'completed').sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  return { sprints: [...active, ...planned, ...done].map(toSprint) };
});

route('POST', '/projects/:id/sprints', true, ({ user, params, body }) => {
  const p = ownProject(user, params[0]);
  const f = parseSprint(body, p.id, true);
  p.sprintCounter += 1;
  const sprint: MockSprint = {
    id: uid('s'),
    projectId: p.id,
    name: f.name ?? `Sprint ${p.sprintCounter}`,
    goal: f.goal ?? '',
    startDate: f.startDate ?? null,
    endDate: f.endDate ?? null,
    status: 'planned',
    startedAt: null,
    completedAt: null,
    completedStats: null,
    summary: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  getDb().sprints.push(sprint);
  for (const id of f.todoIds ?? []) {
    const todo = getDb().todos.find((t) => t.id === id);
    if (todo) placeTodo(todo, sprint.id, todo.status, Number.MAX_SAFE_INTEGER);
  }
  touchProject(p.id);
  save();
  return { sprint: toSprint(sprint) };
});

route('GET', '/sprints/:id', true, ({ user, params }) => ({ sprint: toSprint(ownSprint(user, params[0])) }));

route('PATCH', '/sprints/:id', true, ({ user, params, body }) => {
  const s = ownSprint(user, params[0]);
  const f = parseSprint(body, s.projectId, false);
  Object.assign(s, Object.fromEntries(Object.entries(f).filter(([, val]) => val !== undefined)));
  s.updatedAt = nowIso();
  save();
  return { sprint: toSprint(s) };
});

route('DELETE', '/sprints/:id', true, ({ user, params }) => {
  const s = ownSprint(user, params[0]);
  const db = getDb();
  for (const todo of db.todos.filter((t) => t.sprintId === s.id)) {
    placeTodo(todo, null, todo.status === 'done' ? 'done' : 'todo', Number.MAX_SAFE_INTEGER);
  }
  db.sprints = db.sprints.filter((x) => x.id !== s.id);
  save();
  return undefined;
});

route('GET', '/sprints/:id/todos', true, ({ user, params }) => {
  const s = ownSprint(user, params[0]);
  const todos = getDb().todos.filter((t) => t.sprintId === s.id).sort((a, b) => a.order - b.order);
  const columns: Record<TodoStatus, Todo[]> = { todo: [], in_progress: [], in_review: [], done: [] };
  for (const t of todos) columns[t.status].push(t);
  return { sprint: toSprint(s), columns };
});

route('POST', '/sprints/:id/start', true, ({ user, params, body }) => {
  const s = ownSprint(user, params[0]);
  if (s.status !== 'planned') throw fail(409, 'CONFLICT', 'Only planned sprints can be started');
  if (getDb().sprints.some((x) => x.projectId === s.projectId && x.status === 'active')) {
    throw fail(409, 'CONFLICT', 'This project already has an active sprint. Complete it first.');
  }
  const v = new Validation();
  for (const k of ['startDate', 'endDate'] as const) {
    if (body[k] !== undefined && (typeof body[k] !== 'string' || !DATE_RE.test(body[k] as string))) v.add(k, 'Use the format YYYY-MM-DD');
  }
  v.check();
  const startDate = (body.startDate as string | undefined) ?? dayKey(0);
  const end = new Date(`${startDate}T00:00:00`);
  end.setDate(end.getDate() + 14);
  const endDate =
    (body.endDate as string | undefined) ??
    `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
  if (endDate < startDate) throw fail(400, 'VALIDATION_ERROR', 'Validation failed', [{ path: 'endDate', message: 'End date must be on or after the start date' }]);
  Object.assign(s, { status: 'active', startDate, endDate, startedAt: nowIso(), updatedAt: nowIso() });
  save();
  return { sprint: toSprint(s) };
});

route('POST', '/sprints/:id/complete', true, ({ user, params, body }) => {
  const s = ownSprint(user, params[0]);
  if (s.status !== 'active') throw fail(409, 'CONFLICT', 'Only the active sprint can be completed');
  const target = body.moveUnfinishedTo;
  const db = getDb();
  const targetSprint =
    typeof target === 'string' && target !== 'backlog'
      ? db.sprints.find((x) => x.id === target && x.projectId === s.projectId && x.status === 'planned')
      : undefined;
  if (typeof target !== 'string' || (target !== 'backlog' && !targetSprint)) {
    throw fail(400, 'VALIDATION_ERROR', 'Validation failed', [
      { path: 'moveUnfinishedTo', message: 'Choose the backlog or a planned sprint' },
    ]);
  }
  const sprintTodos = db.todos.filter((t) => t.sprintId === s.id);
  const unfinished = sprintTodos.filter((t) => t.status !== 'done');
  s.completedStats = { ...statsOf(sprintTodos), carriedOver: unfinished.length };
  for (const todo of unfinished) {
    placeTodo(todo, targetSprint ? targetSprint.id : null, 'todo', Number.MAX_SAFE_INTEGER);
  }
  Object.assign(s, { status: 'completed', completedAt: nowIso(), updatedAt: nowIso() });
  touchProject(s.projectId);
  save();
  return { sprint: toSprint(s) };
});

// AI
route('GET', '/ai/status', true, () => ({ mode: 'mock', model: null }));

route('POST', '/projects/:id/ai/chat', true, ({ user, params, body }) => {
  const p = ownProject(user, params[0]);
  const messages = Array.isArray(body.messages) ? (body.messages as unknown[]) : [];
  const last = messages[messages.length - 1];
  const valid =
    messages.length >= 1 &&
    messages.length <= 30 &&
    isObj(last) &&
    last.role === 'user' &&
    typeof last.content === 'string' &&
    last.content.trim().length > 0;
  if (!valid) {
    throw fail(400, 'VALIDATION_ERROR', 'Validation failed', [
      { path: 'messages', message: 'Send 1\u201330 messages, ending with a user message' },
    ]);
  }
  const db = getDb();
  const reply = chatReply((last as Json).content as string, {
    projectName: p.name,
    todos: db.todos.filter((t) => t.projectId === p.id),
    sprints: db.sprints.filter((s) => s.projectId === p.id).map(toSprint),
  });
  return { message: { role: 'assistant', content: reply }, source: 'mock' };
});

route('POST', '/projects/:id/ai/generate-todos', true, ({ user, params, body }) => {
  ownProject(user, params[0]);
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const count = body.count === undefined ? 5 : body.count;
  const v = new Validation();
  if (prompt.length < 3 || prompt.length > 2000) v.add('prompt', 'Prompt must be 3\u20132000 characters');
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 10) v.add('count', 'Count must be between 1 and 10');
  v.check();
  return { todos: generateDrafts(prompt, count as number), source: 'mock' };
});

route('POST', '/projects/:id/ai/plan-sprint', true, ({ user, params, body }) => {
  const p = ownProject(user, params[0]);
  const v = new Validation();
  if (typeof body.capacity !== 'number' || !Number.isFinite(body.capacity) || body.capacity < 1 || body.capacity > 200) {
    v.add('capacity', 'Capacity must be between 1 and 200');
  }
  if (body.focus !== undefined && (typeof body.focus !== 'string' || body.focus.length > 300)) {
    v.add('focus', 'Focus must be 300 characters or fewer');
  }
  v.check();
  const backlog = getDb().todos.filter((t) => t.projectId === p.id && t.sprintId === null);
  return { ...planSprint(backlog, body.capacity as number, body.focus as string | undefined), source: 'mock' };
});

route('POST', '/sprints/:id/ai/summary', true, ({ user, params }) => {
  const s = ownSprint(user, params[0]);
  if (s.status === 'planned') throw fail(409, 'CONFLICT', 'Start the sprint before generating a summary');
  const sprint = toSprint(s);
  const summary = sprintSummary(sprint, getDb().todos.filter((t) => t.sprintId === s.id));
  s.summary = summary;
  s.updatedAt = nowIso();
  save();
  return { sprint: toSprint(s), summary };
});

// ───────────────────────────── Entry point ─────────────────────────────

function authenticate(): MockUser {
  const token = tokenStorage.get();
  const userId = token?.startsWith('mock.') ? token.split('.')[1] : undefined;
  const user = userId ? getDb().users.find((u) => u.id === userId) : undefined;
  if (!user) throw fail(401, 'UNAUTHORIZED', 'Your session has expired. Please log in again.');
  return user;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function mockRequest<T>(method: Method, fullPath: string, body?: unknown): Promise<T> {
  const [path, qs = ''] = fullPath.split('?');
  const isAi = path.includes('/ai/') && method === 'POST';
  await sleep(isAi ? MOCK_LATENCY.ai : MOCK_LATENCY.min + Math.random() * (MOCK_LATENCY.max - MOCK_LATENCY.min));

  for (const r of routes) {
    if (r.method !== method) continue;
    const match = r.pattern.exec(path);
    if (!match) continue;
    const user = r.auth ? authenticate() : ({} as MockUser);
    const result = r.run({
      params: match.slice(1).map(decodeURIComponent),
      query: new URLSearchParams(qs),
      body: isObj(body) ? body : {},
      user,
    });
    // Return a copy so React Query never holds a reference to the live database.
    return (result === undefined ? undefined : JSON.parse(JSON.stringify(result))) as T;
  }
  throw fail(404, 'NOT_FOUND', `No mock route for ${method} ${path}`);
}
