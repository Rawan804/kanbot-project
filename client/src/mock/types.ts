import type { Project, Sprint, SprintStats, Todo, User } from '../types/api';

export interface MockUser extends User {
  password: string;
}

export interface MockProject extends Project {
  userId: string;
  /** Last used number for todo keys ("KAN-12"). Never decreases. */
  todoCounter: number;
  /** Last used number for default sprint names ("Sprint 3"). */
  sprintCounter: number;
}

/** A sprint as stored: `stats` is computed on every read from the todos. */
export type MockSprint = Omit<Sprint, 'stats'>;

export interface MockDb {
  version: number;
  seededAt: string;
  users: MockUser[];
  projects: MockProject[];
  sprints: MockSprint[];
  todos: Todo[];
}

export type { SprintStats };
