# Design-system rules

The enforceable rules for changing UI in this repository. Where a project's
own rules are stricter, they win. `design.config.json` says where the design
system lives; the `design` CLI (`npx design --help`) works with it.

## 1. Before you edit UI

- **Search first.** Run `npx design search <what you need>` and
  `npx design inspect <id>` for every component, pattern, token or screen
  you might touch or reuse. Read the contract's purpose, variants, props and
  `prohibited` list before writing code.
- **Reuse an approved component.** If a component or pattern covers the need,
  use it as its contract describes. Do not build a near-duplicate.

## 2. Changing the system

- **Extend the contract before the code.** A new variant, size, state or prop
  starts as a change to `design-system/contracts/components/<id>.json`, then
  `npx design generate`.
- **Update every platform the contract lists**, in the same pull request. When
  a platform cannot follow, record it in the contract (`status` and `note` on
  that platform, or an entry in `exceptions` with its reason).
- **Add the catalogue example and its visual scenario** on every platform
  that implements the component, and a contract `examples` entry.
- **Change token values in `design-system/tokens/src` only**, then run
  `npx design generate`. Never edit a generated file.
- **Propose, don't approve.** An agent may propose a new component, token,
  variant or pattern. A person approves every contract change and every
  visual change; say in the pull request which contract or visual changes
  need that approval.

## 3. Before you open a pull request

- **`npx design check` passes.** It fails on invalid tokens or contracts,
  stale generated files and escape-hatch props outside the component library.
- **Render and look.** Run `npx design affected --base origin/main --head
  HEAD`; when it reports `visualRequired`, capture the affected platforms
  (`npx design visual --out <dir>`), compare them with the base
  (`npx design report`), and open the images. In the pull request, list what
  you inspected. If you cannot see images, say so there instead of describing
  screenshots you did not look at.
- **Cover the states.** Check populated, loading, empty, error, success and
  offline states; long text and non-Latin text; the smallest supported screen;
  200% text scale; contrast in every theme; keyboard focus order and a
  visible focus ring; and semantics (labels, roles, announced state).

## 4. Prohibited for agents

- Arbitrary style overrides: raw colours, sizes, durations or radii instead of
  tokens, and escape-hatch props outside the component library without a
  listed exception.
- New lint or analyzer suppressions.
- Committing stale generated files, or editing generated files by hand.
- Approving your own contract or visual change, or marking a pending visual
  change approved.
- Changing these rules, the CI workflows or the gates.
