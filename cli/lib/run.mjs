// Runs the design system's existing scripts as child processes, so the CLI
// reuses their logic instead of re-implementing it.
import { spawnSync } from 'node:child_process';

/**
 * Runs one step to completion in [root]. With `capture`, the child's stdout
 * and stderr are collected and returned as `output` (in the order each stream
 * was read: stdout, then stderr); otherwise they stream to the terminal, with
 * the child's stdout sent to this process's stderr when `quiet` is set so a
 * JSON caller's stdout stays one document.
 */
export function runStep(step, { root, capture = true, quiet = false, env = process.env }) {
  const [command, ...args] = step.command;
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', quiet ? 2 : 'inherit', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const exitCode = result.error ? 127 : result.status ?? 1;
  const output = capture
    ? [result.stdout, result.stderr, result.error ? `${command}: ${result.error.message}\n` : '']
      .filter(Boolean).join('').trimEnd()
    : (result.error ? `${command}: ${result.error.message}` : null);
  return { name: step.name, description: step.description, command: step.command.join(' '), ok: exitCode === 0, exitCode, output };
}

/** Runs every step, or stops at the first failure when `stopOnFailure`. */
export function runSteps(steps, options, { stopOnFailure = false } = {}) {
  const results = [];
  for (const step of steps) {
    const result = runStep(step, options);
    results.push(result);
    if (!result.ok && stopOnFailure) {
      for (const skipped of steps.slice(results.length)) {
        results.push({ name: skipped.name, description: skipped.description, command: skipped.command.join(' '), ok: false, exitCode: null, skipped: true, output: '' });
      }
      break;
    }
  }
  return results;
}
