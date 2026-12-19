# Cache migration

Move read traffic to a new cache without interrupting requests.

## Prepare

- [x] Capture hit rate and eviction counts.
- [ ] Agree on a rollback threshold.

## Roll out

- [ ] Warm the new cache with mirrored writes.
- [ ] Compare a sample of reads.
- [ ] Switch traffic in small steps.

## Follow up

- [ ] Confirm tail latency has settled.
- [ ] Remove the old cache.
