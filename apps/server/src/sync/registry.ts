import { expenseCommands } from '../domain/expenses';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...expenseCommands,
};
