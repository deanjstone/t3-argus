# Agent instructions

## Build and test on CI, not the laptop

A full local build overloaded the laptop twice on 2 Jan 2027 and held up other work ([deanjstone/t3-argus#7](https://github.com/deanjstone/t3-argus/issues/7), [deanjstone/t3-argus#10](https://github.com/deanjstone/t3-argus/issues/10)).

- Do not run a full build, full typecheck or full test run on the laptop. Push the branch and read the GitHub CI result.
- Small single-file tests are fine, for example `bash scripts/tests/memory-guard.test.sh`.
- If CI cannot answer a question, say so in the ticket before running anything heavy.
- `scripts/build.sh` refuses to start when `MemAvailable` is below 2000 MB. Do not pass `--allow-low-memory` unless the owner approves that run.
