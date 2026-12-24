# Table dropdown animation polish — task graph

Worktree: `.autonomous/worktree` (branch `autonomous/cycle-2`, base `bd03e8a`)
Skills applied: `systematic-debugging`, `ui-ux-pro-max`

| ID | Owner | Files | Depends | Status | Goal |
|----|-------|-------|---------|--------|------|
| T1 | developer-a | `renderer/index.html` | — | DONE | Fix table open/close motion: close hold `.pnh`, remove sheet fade/duplicate open layers, align geometry to fold timings, exact inverse counter-scale, animation-completion cleanup, reduced-motion + reopen safety, scroll only `.di-scroll`, reduce forced glow layout reads |
| T2 | developer-b | `test/run-tests.js`, `/tmp/opencode/verify-anim-fix.js` | — | DONE | Add regression checks for open/close behavior (held close visuals, no scroll of `#pnc`, glide64 animation mapping preserved, custom duration cleanup, reduced-motion/reopen) and independent offscreen verification probe |
| T3 | orchestrator | probes, verification | T1,T2 | IN PROGRESS | Rerun probes + unit tests + harness twice; reconcile failures |
| T4 | code-reviewer | review only | T1 | IN PROGRESS | Adversarial review of diff |

Contract:
- `#isl` gets `.pnh` during close; CSS extends `.pn` visual rules to `.pnh` (no width rule on `.pnh`); removed when close visual animation completes or immediately under reduced motion / hidden wm path.
- Close fold + width morph use computed fold duration (`--pn-close-dur`) and `--e-morph`; open panel fold + width morph use computed fold duration (`--pn-open-dur`) and `--e-morph`.
- `renderPanel` no eager `syncGlow`; single checks at morph start/finish/RO; no `#pnc` scrollIntoView.
- All WAAPI completion handles resolved stub promises and cancellation/retarget tokens; fallback timers clear.
- Preserve tests: `openAnim` names `diIn`/`diInScale`/`diInFade`/`none`, `sectionAnim` `diIn`/`none`, reduced-motion `.di-ovtile` normal `diIn`, animation durations `--m-base`/openDur precedence, closeDur computed transition duration, scrollbar hidden/wheel, auto-hide.


## Verification notes (T3)
- Unit tests: 143/143 pass.
- Dev-a harness: 273/273 pass twice after implementation.
- Independent probe `/tmp/opencode/verify-anim-fix.js`: all visual/contract checks pass (scrollTop=0, opacity=1, inverse-scale error ~0, monotonic width/height, close hold no jump, focus/cleanup), but the probe's wall-clock settle thresholds fail in software offscreen due first-frame latency; investigate close timing (start delay vs tail) before accepting.
