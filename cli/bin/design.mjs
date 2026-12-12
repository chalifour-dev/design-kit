#!/usr/bin/env node
// The `design` command. See docs/design-system/cli.md.
import { main } from '../lib/cli.mjs';

const { exitCode, stdout, stderr } = main(process.argv.slice(2));
if (stdout) process.stdout.write(stdout);
if (stderr) process.stderr.write(stderr);
process.exitCode = exitCode;
