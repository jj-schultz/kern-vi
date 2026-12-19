# Editor performance

Keep typing responsive even when a long article contains dozens of code samples.

## Establish a baseline

- [x] Generate a 10,000-word article.
- [x] Record a trace on Apple silicon.
- [ ] Compare the first frame with a warmed-up run.

## Move work off the input path

- [ ] Defer parsing until after input.
- [ ] Highlight code in a worker.
- [ ] Retain unchanged paragraph nodes.

## Verify the result

- [ ] Measure p50 and p99 across 100 keystrokes.
- [ ] Switch between twenty files and inspect resident memory.
- [ ] Recheck scroll position after an external edit.
