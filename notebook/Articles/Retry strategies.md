![A sequence of ridges at sunset](kern-ridges.svg)

# The art of the retry

A failed request is a question. Do we try again, and if so, how long should we wait? The answer gets interesting when a thousand clients ask at once.

## Exponential backoff

The simplest strategy is to double the delay after each failed attempt. Each pause gives the service more time to recover.

```typescript retry.ts
function backoff(attempt: number): number {
  const base = 100
  const cap = 30_000

  return Math.min(cap, base * 2 ** attempt)
}
```

The first four delays are `100ms`, `200ms`, `400ms` and `800ms`. The cap keeps a long outage from turning into an hours-long wait.

## Adding jitter

There’s a catch. If a fleet of clients fails together, every client wakes up at exactly the same time. We’ve moved the spike, but the spike is still there.

```diff retry.ts
@@ -2,5 +2,6 @@
   const base = 100
   const cap = 30_000

-  return Math.min(cap, base * 2 ** attempt)
+  const ceiling = Math.min(cap, base * 2 ** attempt)
+  return Math.random() * ceiling
 }
```

This is called **full jitter**. Each client samples a delay from the entire interval. The effect is striking when you graph the arrival times on the server.

> A little randomness at the edge buys a surprising amount of calm at the center.

## Knowing when to stop

Set a deadline for the whole operation. Before sleeping, check the remaining budget. If there’s no time left for another useful attempt, return the original error.

A good retry policy answers three questions:

- Is the operation safe to repeat?
- Did the server tell us how long to wait?
- Does the caller still need the result?

## In practice

I start with one retry at the edge of the system. A second layer of retries can multiply the work of the first. Trace a single request through the stack before adding another.

When the next incident arrives, look for a smooth recovery curve. That’s the best evidence that the clients are helping.
