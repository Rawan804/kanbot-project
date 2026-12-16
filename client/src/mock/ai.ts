import type {
  DraftTodo,
  Sprint,
  SprintSummary,
  StoryPoints,
  Todo,
  TodoPriority,
} from '../types/api';
import { dayKey } from './dates';

const PRIORITY_RANK: Record<TodoPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

const isOpen = (t: Todo) => t.status !== 'done';
const pts = (t: Todo) => t.storyPoints ?? 0;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const line = (t: Todo) => `- **${t.key}** ${t.title}`;

// ───────────────────────────── Chat ─────────────────────────────

export interface ChatContext {
  projectName: string;
  todos: Todo[];
  sprints: Sprint[];
}

export function chatReply(question: string, ctx: ChatContext): string {
  const q = question.toLowerCase();
  const open = ctx.todos.filter(isOpen);
  const active = ctx.sprints.find((s) => s.status === 'active');
  const backlog = ctx.todos.filter((t) => t.sprintId === null);
  const today = dayKey(0);
  const weekEnd = dayKey(7);

  if (/\b(hi|hello|hey|help)\b/.test(q) && q.length < 40) {
    return [
      `Hi! I\u2019m the Kanbot assistant for **${ctx.projectName}**.`,
      '',
      'Try asking me:',
      '- *What is overdue?*',
      '- *How is the sprint going?*',
      '- *What should I focus on first?*',
      '- *Which bugs are still open?*',
      '- *Help me plan the next sprint*',
    ].join('\n');
  }

  if (/overdue|due|deadline|late|this week/.test(q)) {
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
    const soon = open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= weekEnd);
    const parts = [`### Deadlines in ${ctx.projectName}`];
    parts.push(
      overdue.length
        ? `**${plural(overdue.length, 'todo')} overdue:**\n${overdue.map((t) => `${line(t)} (due ${t.dueDate})`).join('\n')}`
        : 'Nothing is overdue. Nice.',
    );
    parts.push(
      soon.length
        ? `**Due in the next 7 days:**\n${soon.map((t) => `${line(t)} (due ${t.dueDate})`).join('\n')}`
        : 'Nothing else is due in the next 7 days.',
    );
    return parts.join('\n\n');
  }

  if (/bug|defect|broken|crash/.test(q)) {
    const bugs = open
      .filter((t) => t.type === 'bug')
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
    if (!bugs.length) return 'There are no open bugs right now. \ud83c\udf89';
    return [
      `### ${plural(bugs.length, 'open bug')}`,
      ...bugs.map((t) => `${line(t)} \u2014 ${t.priority}${t.sprintId ? '' : ' (backlog)'}`),
      '',
      `I\u2019d start with **${bugs[0].key}** because it has the highest priority.`,
    ].join('\n');
  }

  if (/sprint|progress|status|how are we|velocity/.test(q) && !/plan|next sprint|capacity/.test(q)) {
    if (!active) {
      return 'There is **no active sprint** in this project. Start a planned sprint from the Sprints page, or ask me to help plan the next one.';
    }
    const { stats } = active;
    const pct = stats.totalPoints ? Math.round((stats.donePoints / stats.totalPoints) * 100) : 0;
    return [
      `### ${active.name}: ${active.goal || 'no goal set'}`,
      '',
      `- **${stats.doneTodos}/${stats.totalTodos}** todos done`,
      `- **${stats.donePoints}/${stats.totalPoints}** story points (${pct}%)`,
      `- In progress: ${stats.byStatus.in_progress}, in review: ${stats.byStatus.in_review}, to do: ${stats.byStatus.todo}`,
      active.endDate ? `- Ends on **${active.endDate}**` : '',
      '',
      pct >= 60
        ? 'You are in good shape. Keep the review column moving so work does not pile up at the end.'
        : 'There is still a lot to finish. Consider moving the lowest-priority todos out of the sprint.',
    ]
      .filter((l) => l !== '')
      .join('\n');
  }

  if (/plan|next sprint|capacity|pull/.test(q)) {
    const candidates = backlog
      .filter((t) => t.storyPoints !== null)
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
    const picked: Todo[] = [];
    let total = 0;
    for (const t of candidates) {
      if (total + pts(t) <= 25) {
        picked.push(t);
        total += pts(t);
      }
    }
    if (!picked.length) return 'The backlog has no estimated todos yet. Add story points first and I can plan a sprint for you.';
    return [
      `For a sprint of about **25 points** I would pull:`,
      ...picked.map((t) => `${line(t)} (${pts(t)} pts, ${t.priority})`),
      '',
      `That is **${total} points**. Use **Plan sprint with AI** for a version based on your own capacity.`,
    ].join('\n');
  }

  if (/focus|first|prioriti|urgent|important|next|should i/.test(q)) {
    const top = [...open]
      .sort(
        (a, b) =>
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'),
      )
      .slice(0, 3);
    if (!top.length) return 'Everything is done. Time to plan the next sprint!';
    return [
      '### What I would do first',
      ...top.map((t, i) => `${i + 1}. **${t.key}** ${t.title} \u2014 ${t.priority}${t.dueDate ? `, due ${t.dueDate}` : ''}`),
      '',
      'These are ranked by priority, then by due date.',
    ].join('\n');
  }

  if (/backlog|estimate|unestimated/.test(q)) {
    const unestimated = backlog.filter((t) => t.storyPoints === null);
    return [
      `### Backlog health`,
      `- ${plural(backlog.length, 'todo')} in the backlog (**${backlog.reduce((s, t) => s + pts(t), 0)} points**)`,
      `- ${plural(backlog.filter((t) => t.priority === 'urgent' || t.priority === 'high').length, 'high-priority todo')}`,
      unestimated.length
        ? `- ${plural(unestimated.length, 'todo')} still need an estimate: ${unestimated.map((t) => t.key).join(', ')}`
        : '- Every todo is estimated',
    ].join('\n');
  }

  // Default: a short project overview.
  const done = ctx.todos.length - open.length;
  return [
    `### ${ctx.projectName} at a glance`,
    `- ${plural(ctx.todos.length, 'todo')} in total, **${done} done**, ${open.length} open`,
    `- ${plural(backlog.length, 'todo')} in the backlog`,
    active ? `- Active sprint: **${active.name}** (${active.stats.doneTodos}/${active.stats.totalTodos} done)` : '- No active sprint',
    '',
    'Ask me about deadlines, bugs, sprint progress or what to focus on next.',
  ].join('\n');
}

// ───────────────────────────── Generate todos ─────────────────────────────

type DraftSeed = Omit<DraftTodo, 'description'> & { description?: string };

function subjectOf(prompt: string): string {
  const cleaned = prompt.trim().replace(/[.!?\s]+$/, '').replace(/\s+/g, ' ');
  const cut = cleaned.length > 60 ? `${cleaned.slice(0, 57).trimEnd()}\u2026` : cleaned;
  return /^[A-Z]{2,}/.test(cut) ? cut : cut.charAt(0).toLowerCase() + cut.slice(1);
}

export function generateDrafts(prompt: string, count: number): DraftTodo[] {
  const p = prompt.toLowerCase();
  const s = subjectOf(prompt);
  let seeds: DraftSeed[];

  if (/login|log in|sign ?in|auth|password|register/.test(p)) {
    seeds = [
      { title: 'Design the sign-in and sign-up screens', type: 'story', priority: 'high', storyPoints: 3 },
      { title: 'Build the login and register API endpoints', type: 'task', priority: 'high', storyPoints: 5 },
      { title: 'Hash passwords and issue short-lived tokens', type: 'task', priority: 'urgent', storyPoints: 3 },
      { title: 'Validate forms and show field-level errors', type: 'task', priority: 'medium', storyPoints: 2 },
      { title: 'Add rate limiting to authentication routes', type: 'task', priority: 'high', storyPoints: 2 },
      { title: 'Password reset by email', type: 'story', priority: 'medium', storyPoints: 5 },
      { title: 'Write tests for the happy and failure paths', type: 'task', priority: 'medium', storyPoints: 3 },
    ];
  } else if (/profile|avatar|account|photo|upload/.test(p)) {
    seeds = [
      { title: 'Design the profile page layout', type: 'story', priority: 'medium', storyPoints: 3 },
      { title: 'Endpoint to read and update profile details', type: 'task', priority: 'high', storyPoints: 3 },
      { title: 'Avatar upload with size and type checks', type: 'story', priority: 'high', storyPoints: 5 },
      { title: 'Crop and resize avatars before saving', type: 'task', priority: 'medium', storyPoints: 3 },
      { title: 'Show initials when the user has no avatar', type: 'task', priority: 'low', storyPoints: 1 },
      { title: 'Cover the profile page with tests', type: 'task', priority: 'medium', storyPoints: 2 },
    ];
  } else if (/search|filter|find/.test(p)) {
    seeds = [
      { title: 'Search box with debounced input', type: 'story', priority: 'high', storyPoints: 3 },
      { title: 'Search endpoint covering title, key and labels', type: 'task', priority: 'high', storyPoints: 3 },
      { title: 'Combine search with priority and type filters', type: 'story', priority: 'medium', storyPoints: 5 },
      { title: 'Empty state when nothing matches', type: 'task', priority: 'low', storyPoints: 1 },
      { title: 'Keyboard shortcut to focus the search box', type: 'task', priority: 'low', storyPoints: 1 },
      { title: 'Highlight matching text in results', type: 'task', priority: 'low', storyPoints: 2 },
    ];
  } else if (/notif|remind|alert|email/.test(p)) {
    seeds = [
      { title: 'Let users choose which notifications they receive', type: 'story', priority: 'medium', storyPoints: 5 },
      { title: 'Notification service and queue', type: 'task', priority: 'high', storyPoints: 8 },
      { title: 'Email template for due-date reminders', type: 'task', priority: 'medium', storyPoints: 3 },
      { title: 'In-app notification bell with unread count', type: 'story', priority: 'medium', storyPoints: 5 },
      { title: 'Do not notify users about their own changes', type: 'bug', priority: 'low', storyPoints: 1 },
      { title: 'Unsubscribe link in every email', type: 'task', priority: 'high', storyPoints: 2 },
    ];
  } else {
    seeds = [
      { title: `Design the UI for ${s}`, type: 'story', priority: 'medium', storyPoints: 3 },
      { title: `Build the API endpoints for ${s}`, type: 'task', priority: 'high', storyPoints: 5 },
      { title: `Implement ${s} in the client`, type: 'story', priority: 'high', storyPoints: 5 },
      { title: `Validate input and handle errors for ${s}`, type: 'task', priority: 'medium', storyPoints: 3 },
      { title: `Loading, empty and error states for ${s}`, type: 'task', priority: 'medium', storyPoints: 2 },
      { title: `Write tests for ${s}`, type: 'task', priority: 'medium', storyPoints: 2 },
      { title: `Accessibility review of ${s}`, type: 'task', priority: 'low', storyPoints: 2 },
      { title: `Document ${s}`, type: 'task', priority: 'low', storyPoints: 1 },
    ];
  }

  return seeds.slice(0, Math.max(1, count)).map((d) => ({
    ...d,
    storyPoints: d.storyPoints as StoryPoints | null,
    description:
      d.description ??
      `Part of: ${prompt.trim()}\n\nAcceptance criteria:\n- Works on desktop and mobile\n- Errors are handled and shown to the user\n- Covered by at least one test`,
  }));
}

// ───────────────────────────── Plan sprint ─────────────────────────────

export interface PlanResult {
  goal: string;
  todoIds: string[];
  totalPoints: number;
  reasoning: string;
}

export function planSprint(backlog: Todo[], capacity: number, focus?: string): PlanResult {
  const words = (focus ?? '')
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const matches = (t: Todo) =>
    words.length > 0 &&
    words.some((w) => t.title.toLowerCase().includes(w) || t.labels.some((l) => l.toLowerCase().includes(w)));

  const estimated = backlog.filter((t) => t.storyPoints !== null);
  const skipped = backlog.length - estimated.length;
  const sorted = [...estimated].sort(
    (a, b) =>
      Number(matches(b)) - Number(matches(a)) ||
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      Number(b.type === 'bug') - Number(a.type === 'bug'),
  );

  const picked: Todo[] = [];
  let total = 0;
  for (const t of sorted) {
    if (total + pts(t) <= capacity) {
      picked.push(t);
      total += pts(t);
    }
  }

  const goal = focus?.trim()
    ? focus.trim().charAt(0).toUpperCase() + focus.trim().slice(1)
    : picked.length
      ? `Deliver ${picked[0].title.charAt(0).toLowerCase()}${picked[0].title.slice(1)} and clear the top priorities`
      : 'Prepare the backlog for the next sprint';

  const reasoning = picked.length
    ? [
        `I picked ${plural(picked.length, 'todo')} totalling ${total} of your ${capacity} points.`,
        focus?.trim() ? `Todos related to \u201c${focus.trim()}\u201d were ranked first.` : '',
        'The rest are ordered by priority, with bugs ahead of other work of the same priority.',
        skipped > 0 ? `${plural(skipped, 'unestimated todo')} ${skipped === 1 ? 'was' : 'were'} left out. Estimate them to include them next time.` : '',
      ]
        .filter(Boolean)
        .join(' ')
    : 'No estimated todos fit into that capacity. Try a larger capacity or estimate more backlog items.';

  return { goal, todoIds: picked.map((t) => t.id), totalPoints: total, reasoning };
}

// ───────────────────────────── Sprint summary ─────────────────────────────

export function sprintSummary(sprint: Sprint, todos: Todo[]): SprintSummary {
  const today = dayKey(0);
  const done = todos.filter((t) => t.status === 'done');
  const inFlight = todos.filter((t) => t.status === 'in_progress' || t.status === 'in_review');
  const notStarted = todos.filter((t) => t.status === 'todo');
  const late = todos.filter(isOpen).filter((t) => t.dueDate && t.dueDate < today);
  const { stats } = sprint;
  const pct = stats.totalPoints ? Math.round((stats.donePoints / stats.totalPoints) * 100) : 0;
  const finished = sprint.status === 'completed';

  const content = [
    `## ${sprint.name} ${finished ? 'summary' : 'progress report'}`,
    '',
    sprint.goal ? `**Goal:** ${sprint.goal}` : '',
    '',
    `${finished ? 'The team finished' : 'So far the team has finished'} **${stats.doneTodos} of ${stats.totalTodos} todos** (${stats.donePoints} of ${stats.totalPoints} points, ${pct}%).`,
    '',
    done.length ? `### Done\n${done.map(line).join('\n')}` : '',
    !finished && inFlight.length ? `### In flight\n${inFlight.map((t) => `${line(t)} (${t.status.replace('_', ' ')})`).join('\n')}` : '',
    !finished && notStarted.length ? `### Not started\n${notStarted.map(line).join('\n')}` : '',
    late.length ? `### At risk\n${late.map((t) => `${line(t)} \u2014 was due ${t.dueDate}`).join('\n')}` : '',
    sprint.completedStats && sprint.completedStats.carriedOver > 0
      ? `### Carried over\n${plural(sprint.completedStats.carriedOver, 'todo')} moved out of the sprint.`
      : '',
    '### Takeaway',
    pct >= 80
      ? 'Excellent delivery. Keep the same sprint size next time.'
      : pct >= 50
        ? 'Solid progress. Watch the review column so finished work does not wait for feedback.'
        : 'Less than half of the work is done. Consider a smaller scope for the next sprint.',
  ]
    .filter((l) => l !== '')
    .join('\n\n');

  return { content, source: 'mock', generatedAt: new Date().toISOString() };
}
