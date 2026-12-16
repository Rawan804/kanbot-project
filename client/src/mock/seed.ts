import type {
  StoryPoints,
  Todo,
  TodoPriority,
  TodoStatus,
  TodoType,
} from '../types/api';
import { DEMO_ACCOUNTS } from './accounts';
import { dayKey, isoAt } from './dates';
import type { MockDb, MockProject, MockSprint } from './types';

export const SEED_VERSION = 1;

interface TodoSeed {
  title: string;
  type?: TodoType;
  status?: TodoStatus;
  priority?: TodoPriority;
  points?: StoryPoints | null;
  labels?: string[];
  /** Due date as days from today (negative = overdue). */
  due?: number | null;
  /** How many days ago it was completed (only for status "done"). */
  doneAgo?: number;
  description?: string;
}

export function createSeed(): MockDb {
  const db: MockDb = {
    version: SEED_VERSION,
    seededAt: new Date().toISOString(),
    users: DEMO_ACCOUNTS.map((a, i) => ({
      id: a.id,
      name: a.name,
      email: a.email,
      password: a.password,
      createdAt: isoAt(-60 - i * 10, 9),
    })),
    projects: [],
    sprints: [],
    todos: [],
  };

  const addProject = (
    id: string,
    name: string,
    key: string,
    description: string,
    createdAgo: number,
  ): MockProject => {
    const p: MockProject = {
      id,
      userId: 'u_demo',
      name,
      key,
      description,
      createdAt: isoAt(-createdAgo, 9),
      updatedAt: isoAt(-1, 15),
      todoCounter: 0,
      sprintCounter: 0,
    };
    db.projects.push(p);
    return p;
  };

  const addSprint = (
    p: MockProject,
    s: Partial<MockSprint> & Pick<MockSprint, 'id' | 'status' | 'goal'>,
  ): MockSprint => {
    p.sprintCounter += 1;
    const sprint: MockSprint = {
      projectId: p.id,
      name: `Sprint ${p.sprintCounter}`,
      startDate: null,
      endDate: null,
      startedAt: null,
      completedAt: null,
      completedStats: null,
      summary: null,
      createdAt: isoAt(-50, 9),
      updatedAt: isoAt(-1, 9),
      ...s,
    };
    db.sprints.push(sprint);
    return sprint;
  };

  const addTodos = (p: MockProject, sprintId: string | null, items: TodoSeed[]): void => {
    for (const it of items) {
      p.todoCounter += 1;
      const status = it.status ?? 'todo';
      const sameList = db.todos.filter(
        (t) =>
          t.projectId === p.id &&
          t.sprintId === sprintId &&
          (sprintId === null || t.status === status),
      );
      const todo: Todo = {
        id: `t_${p.key.toLowerCase()}_${p.todoCounter}`,
        projectId: p.id,
        sprintId,
        key: `${p.key}-${p.todoCounter}`,
        title: it.title,
        description: it.description ?? '',
        type: it.type ?? 'task',
        status,
        priority: it.priority ?? 'medium',
        storyPoints: it.points === undefined ? null : it.points,
        labels: it.labels ?? [],
        dueDate: it.due === undefined || it.due === null ? null : dayKey(it.due),
        order: sameList.length,
        createdAt: isoAt(-30 + p.todoCounter, 10),
        updatedAt: isoAt(-1, 11),
        completedAt: status === 'done' ? isoAt(-(it.doneAgo ?? 3), 16) : null,
      };
      db.todos.push(todo);
    }
  };

  // ───────────────────────── Project 1: Kanbot Mobile App ─────────────────────────
  const mob = addProject(
    'p_mob',
    'Kanbot Mobile App',
    'MOB',
    'Native iOS and Android companion app: boards, backlog and push notifications on the go.',
    75,
  );

  // Sprint 1 — completed
  const s1 = addSprint(mob, {
    id: 's_mob_1',
    status: 'completed',
    goal: 'Lay the foundations: project setup, theming and authentication',
    startDate: dayKey(-37),
    endDate: dayKey(-24),
    startedAt: isoAt(-37, 9),
    completedAt: isoAt(-24, 17),
    completedStats: {
      totalTodos: 9,
      doneTodos: 8,
      totalPoints: 29,
      donePoints: 27,
      byStatus: { todo: 1, in_progress: 0, in_review: 0, done: 8 },
      carriedOver: 1,
    },
    summary: {
      source: 'mock',
      generatedAt: isoAt(-24, 17),
      content: [
        '## Sprint 1 summary',
        '',
        'The team delivered **8 of 9 todos (27 of 29 points)** and set up everything the app needs to grow.',
        '',
        '### What shipped',
        '- React Native project with CI, theming and dark mode tokens',
        '- Login and register screens with the JWT kept in secure storage',
        '- Projects list screen, crash reporting, app icon and splash screen',
        '',
        '### Carried over',
        '- Push notification permission prompt moved to Sprint 2.',
        '',
        '### Takeaway',
        'Authentication bugs on Android cost half a day. Test on a real device before marking login work as done.',
      ].join('\n'),
    },
  });
  addTodos(mob, s1.id, [
    { title: 'Set up React Native project and CI pipeline', type: 'task', status: 'done', points: 3, labels: ['setup'], due: -36, doneAgo: 36 },
    { title: 'Define design tokens and dark theme', type: 'story', status: 'done', points: 5, labels: ['design'], due: -34, doneAgo: 34 },
    { title: 'Login and register screens', type: 'story', status: 'done', priority: 'high', points: 5, labels: ['auth'], due: -31, doneAgo: 31 },
    { title: 'Store JWT in secure storage', type: 'task', status: 'done', priority: 'high', points: 3, labels: ['auth', 'security'], due: -30, doneAgo: 30 },
    { title: 'Keyboard covers the submit button on Android', type: 'bug', status: 'done', priority: 'high', points: 2, labels: ['android', 'auth'], due: -28, doneAgo: 28 },
    { title: 'Projects list screen', type: 'story', status: 'done', points: 5, labels: ['ui'], due: -27, doneAgo: 27 },
    { title: 'Integrate crash reporting', type: 'task', status: 'done', priority: 'low', points: 2, labels: ['setup'], due: -26, doneAgo: 26 },
    { title: 'App icon and splash screen', type: 'task', status: 'done', priority: 'low', points: 2, labels: ['design'], due: -25, doneAgo: 25 },
  ]);

  // Sprint 2 — completed
  const s2 = addSprint(mob, {
    id: 's_mob_2',
    status: 'completed',
    goal: 'Show a working board: columns, cards and task details',
    startDate: dayKey(-23),
    endDate: dayKey(-10),
    startedAt: isoAt(-23, 9),
    completedAt: isoAt(-10, 17),
    completedStats: {
      totalTodos: 9,
      doneTodos: 8,
      totalPoints: 34,
      donePoints: 29,
      byStatus: { todo: 1, in_progress: 0, in_review: 0, done: 8 },
      carriedOver: 1,
    },
    summary: {
      source: 'mock',
      generatedAt: isoAt(-10, 17),
      content: [
        '## Sprint 2 summary',
        '',
        'A strong sprint: **8 of 9 todos (29 of 34 points)** are done and the board is usable end to end.',
        '',
        '### What shipped',
        '- Four-column board, task cards and the task details sheet',
        '- Create a task straight from the board, pull to refresh on every list',
        '- Fixed an urgent crash when opening a task without a description',
        '',
        '### Carried over',
        '- Swipe actions on backlog rows (5 points) moved to Sprint 3.',
      ].join('\n'),
    },
  });
  addTodos(mob, s2.id, [
    { title: 'Push notification permission prompt', type: 'task', status: 'done', points: 2, labels: ['notifications'], due: -22, doneAgo: 22 },
    { title: 'Board screen with four status columns', type: 'story', status: 'done', priority: 'high', points: 8, labels: ['board'], due: -19, doneAgo: 19 },
    { title: 'Task card component', type: 'story', status: 'done', points: 3, labels: ['board', 'ui'], due: -18, doneAgo: 18 },
    { title: 'Task details bottom sheet', type: 'story', status: 'done', points: 5, labels: ['ui'], due: -16, doneAgo: 16 },
    { title: 'Create a task from the board', type: 'story', status: 'done', priority: 'high', points: 5, labels: ['board'], due: -14, doneAgo: 14 },
    { title: 'Pull to refresh on every list', type: 'task', status: 'done', priority: 'low', points: 2, due: -13, doneAgo: 13 },
    { title: 'Crash when opening a task with no description', type: 'bug', status: 'done', priority: 'urgent', points: 2, labels: ['crash'], due: -12, doneAgo: 12 },
    { title: 'Priority and type badges on cards', type: 'task', status: 'done', priority: 'low', points: 2, labels: ['ui'], due: -11, doneAgo: 11 },
  ]);

  // Sprint 3 — ACTIVE (2 days ago was day 7 of 14)
  const s3 = addSprint(mob, {
    id: 's_mob_3',
    status: 'active',
    goal: 'Ship the interactive board: drag and drop, filters and live progress',
    startDate: dayKey(-9),
    endDate: dayKey(4),
    startedAt: isoAt(-9, 9),
    createdAt: isoAt(-12, 9),
  });
  addTodos(mob, s3.id, [
    // To do
    { title: 'Card jumps back after dropping in an empty column', type: 'bug', priority: 'high', points: 3, labels: ['board', 'drag-drop'], due: -2, description: 'Steps: drag any card into a column that has no cards. The card animates back to its original column instead of staying.' },
    { title: 'Haptic feedback while dragging', type: 'task', priority: 'low', points: 2, labels: ['drag-drop'], due: 3 },
    { title: 'Filter board by priority and label', type: 'story', points: 5, labels: ['board', 'filters'], due: 4 },
    { title: 'Cards unreadable in dark mode', type: 'bug', points: 2, labels: ['dark-mode', 'ui'], due: 6 },
    // In progress
    { title: 'Drag and drop cards between columns', type: 'story', status: 'in_progress', priority: 'urgent', points: 8, labels: ['board', 'drag-drop'], due: 1, description: 'Long-press a card to lift it, drop it in any column. The new status must be saved with the move endpoint.' },
    { title: 'Swipe actions on backlog rows', type: 'story', status: 'in_progress', points: 5, labels: ['backlog'], due: 1 },
    { title: 'Optimistic updates with rollback on error', type: 'task', status: 'in_progress', priority: 'high', points: 5, labels: ['board', 'performance'], due: 2 },
    // In review
    { title: 'Persist card order after drop', type: 'task', status: 'in_review', priority: 'high', points: 3, labels: ['board', 'drag-drop'], due: 0 },
    { title: 'Accessibility labels for drag handles', type: 'task', status: 'in_review', points: 2, labels: ['a11y'], due: 2 },
    // Done
    { title: 'Column point totals in the header', type: 'task', status: 'done', priority: 'low', points: 2, labels: ['board'], due: -3, doneAgo: 3 },
    { title: 'Sprint progress ring on the board header', type: 'story', status: 'done', points: 3, labels: ['board', 'ui'], due: -1, doneAgo: 1 },
    { title: 'Board skeleton loading state', type: 'task', status: 'done', priority: 'low', points: 1, labels: ['ui'], due: -5, doneAgo: 5 },
  ]);

  // Sprint 4 — planned
  const s4 = addSprint(mob, {
    id: 's_mob_4',
    status: 'planned',
    goal: 'Make the app usable without a connection',
    createdAt: isoAt(-5, 9),
  });
  addTodos(mob, s4.id, [
    { title: 'Cache projects and todos locally', type: 'story', priority: 'high', points: 8, labels: ['offline'] },
    { title: 'Queue changes made while offline', type: 'story', priority: 'high', points: 8, labels: ['offline'] },
    { title: 'Conflict resolution when syncing', type: 'story', points: 5, labels: ['offline'] },
    { title: 'Offline status indicator', type: 'task', priority: 'low', points: 2, labels: ['offline', 'ui'] },
    { title: 'Reduce cold start time', type: 'task', points: 3, labels: ['performance'] },
  ]);

  // Backlog
  addTodos(mob, null, [
    { title: 'Login fails on iOS 15', type: 'bug', priority: 'urgent', points: 3, labels: ['ios', 'auth'], description: 'Reported by two beta testers. The login request never resolves and the button spins forever.' },
    { title: 'Localise the app to Arabic with RTL support', type: 'story', priority: 'high', points: 13, labels: ['i18n'] },
    { title: 'Biometric unlock (Face ID / fingerprint)', type: 'story', points: 5, labels: ['security'] },
    { title: 'Notification when a task is assigned to me', type: 'story', points: 5, labels: ['notifications'] },
    { title: 'Share a task link', type: 'task', priority: 'low', points: 2, labels: ['sharing'], due: 2 },
    { title: 'Timezone is wrong on due dates near midnight', type: 'bug', points: 2, labels: ['dates'], due: 10 },
    { title: 'Attachments on tasks', type: 'story', points: 13, labels: ['files'] },
    { title: 'Home screen widget with today\u2019s tasks', type: 'story', priority: 'low', points: 8, labels: ['widget'] },
    { title: 'Voice input for creating tasks', type: 'story', priority: 'low', points: null, labels: ['ideas'] },
    { title: 'Update the privacy policy screen', type: 'task', priority: 'low', points: null, labels: ['legal'] },
  ]);

  // ───────────────────────── Project 2: Marketing Website (no active sprint) ─────────────────────────
  const web = addProject(
    'p_web',
    'Marketing Website',
    'WEB',
    'Public website, pricing page and docs for the launch.',
    40,
  );
  const w1 = addSprint(web, {
    id: 's_web_1',
    status: 'planned',
    goal: 'Get the landing page and pricing ready for launch day',
    createdAt: isoAt(-6, 9),
  });
  addTodos(web, w1.id, [
    { title: 'Hero section with product screenshot', type: 'story', priority: 'high', points: 5, labels: ['design'] },
    { title: 'Pricing page with plan comparison', type: 'story', priority: 'high', points: 8, labels: ['pricing'] },
    { title: 'Contact form with spam protection', type: 'task', points: 3, labels: ['forms'] },
    { title: 'Hero image overflows on small screens', type: 'bug', points: 1, labels: ['mobile'] },
    { title: 'Analytics and cookie banner', type: 'task', points: 3, labels: ['legal'] },
  ]);
  addTodos(web, null, [
    { title: 'Blog section with Markdown posts', type: 'story', points: 8, labels: ['content'] },
    { title: 'SEO meta tags and sitemap', type: 'task', priority: 'high', points: 3, labels: ['seo'] },
    { title: 'Customer logos carousel', type: 'task', priority: 'low', points: 2, labels: ['design'] },
    { title: 'Run a page speed audit', type: 'task', points: 2, labels: ['performance'] },
    { title: 'Newsletter signup', type: 'story', priority: 'low', points: 3, labels: ['marketing'] },
    { title: 'Broken link in the footer', type: 'bug', priority: 'low', points: 1, due: -1 },
  ]);

  // ───────────────────────── Project 3: Internal Tools (just started) ─────────────────────────
  const ops = addProject(
    'p_ops',
    'Internal Tools',
    'OPS',
    'Small automations and admin tooling for the team.',
    6,
  );
  addTodos(ops, null, [
    { title: 'Evaluate SSO providers', type: 'task', points: 3, labels: ['security'] },
    { title: 'Automate the weekly report email', type: 'story', points: 5, labels: ['automation'] },
    { title: 'Rotate API keys', type: 'task', priority: 'high', points: 2, labels: ['security'], due: 3 },
  ]);

  return db;
}
